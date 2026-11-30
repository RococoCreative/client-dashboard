-- 0055_gsr_integrity.sql
-- Closes the month-lock bypass and hardens the GSR guards the 2026-11-27 database audit found.
-- Paste after 0054; idempotent; go forwards only.
--
--   1. A locked month's goals and an omitted person's goals hold whatever employee_id a request
--      sends. guard_goal_frozen judged the lock and the omission against the employee_id the
--      request sent; guard_goal_owner, which fires after it, then put the real one back, so sending
--      any other id slipped past both. Both checks now read the goal's person before and after,
--      as the GSR on demand check already did. guard_goal_note_frozen and guard_task read the
--      goal's person from the goals row, never from the request, so they had no such gap
--      (guard_task's outsider wording is section 10).
--   2. An outsider learns nothing from a freeze guard. Someone signed in who is not a member of
--      the month's company (writing a goal) or the goal's company (writing a note) gets row level
--      security's words before any "closed", "locked in" or "not part of" message, as a done GSR
--      on demand already did.
--   3. Ratings freeze into scored reviews only. freeze_review_ratings copied the person's ratings
--      into every review marked complete, GSR months and GSRs on demand included; it now copies
--      them only into a review in a cycle whose kind is 'review'. Existing data is left alone:
--      the rating rows already frozen into locked GSR months stay where they are, and no screen
--      reads them.
--   4. A review inserted already complete freezes ratings as one marked complete does: the
--      reviews_freeze_ratings trigger now fires after insert too, not only after a status update.
--   5. The freeze's way past the sign-off guard (hub.freezing_review) works only from inside a
--      trigger (pg_trigger_depth() > 1), so setting it by hand opens nothing.
--   6. A cycle stays in the company it was made in: review_cycles.company_id is pinned the way
--      0026's pin_company_id pins every other company-owned row, so its reviews and goals, whose
--      company comes from it, never sit in a cycle of another company.
--   7. An open review in a cycle keeps its person and its cycle: a signed-in writer cannot
--      re-point either (guard_review_cycle). A signed-off one was already held by
--      guard_signed_off_review.
--   8. A cycle holding a signed-off review keeps its cadence and dates (guard_review_cycle_period),
--      so the period and the kind a review was signed off in cannot move under it.
--   9. A line item names only its own company's pillar and criterion (guard_single_line_item);
--      someone signed in outside the review's company gets row level security's refusal instead.
--  10. guard_task answers an outsider linking a task to another company's goal in a closed,
--      locked or omitted month with row level security's words, not "That month is closed".

-- ---------------------------------------------------------------------------------------
-- 1 and 2. Goals in a locked or omitted month, and outsiders
-- ---------------------------------------------------------------------------------------
-- The 0049 body with two changes. The lock and the omission are judged against the goal's person
-- before and after the write (v_was and v_whose), not only the employee_id the request sent. And
-- a signed-in writer outside the goal's company gets row level security's words first.
create or replace function public.guard_goal_frozen()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from     uuid := case when tg_op = 'INSERT' then null else old.cycle_id end;
  v_to       uuid := case when tg_op = 'DELETE' then null else new.cycle_id end;
  v_whose    uuid := case when tg_op = 'DELETE' then old.employee_id else new.employee_id end;
  v_was      uuid := case when tg_op = 'INSERT' then null else old.employee_id end;
  v_gsr_from uuid := case when tg_op = 'INSERT' then null else old.review_id end;
  v_gsr_to   uuid := case when tg_op = 'DELETE' then null else new.review_id end;
  v_probe    public.goals%rowtype;
  v_done     boolean;
  v_outside  boolean;
begin
  if (coalesce(current_setting('hub.gsr_conversion', true), '') = '1' and (select auth.uid()) is null) then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if tg_op = 'DELETE'
     and old.cycle_id is not null
     and not exists (select 1 from public.review_cycles c where c.id = old.cycle_id) then
    return old;
  end if;
  if tg_op = 'DELETE'
     and old.review_id is not null
     and not exists (select 1 from public.reviews r where r.id = old.review_id) then
    return old;
  end if;
  -- 0049: the person is being deleted, so their goals go with them.
  if tg_op = 'DELETE'
     and not exists (select 1 from public.profiles p where p.id = old.employee_id) then
    return old;
  end if;
  if tg_op = 'UPDATE' then
    v_probe := new;
    v_probe.outcome_note := old.outcome_note;
    v_probe.updated_at := old.updated_at;
    if new.carried_from_goal_id is null
       and old.carried_from_goal_id is not null
       and not exists (select 1 from public.goals g where g.id = old.carried_from_goal_id) then
      v_probe.carried_from_goal_id := old.carried_from_goal_id;
    end if;
    -- 0049: whoever set the goal is being deleted.
    if new.created_by is null
       and old.created_by is not null
       and not exists (select 1 from public.profiles p where p.id = old.created_by) then
      v_probe.created_by := old.created_by;
    end if;
    if v_probe is not distinct from old then
      return new;
    end if;
  end if;
  -- 0055: someone signed in outside the month's company learns nothing about it.
  if (select auth.uid()) is not null
     and exists (
       select 1 from public.review_cycles c
        where c.id in (v_from, v_to)
          and not private.is_company_member(c.company_id)
     ) then
    raise exception 'new row violates row-level security policy for table "goals"'
      using errcode = 'insufficient_privilege';
  end if;
  if exists (
    select 1 from public.review_cycles c
    where c.id in (v_from, v_to) and c.status = 'closed'
  ) then
    raise exception 'This review cycle is closed. Reopen it to change its goals.'
      using errcode = 'check_violation';
  end if;
  -- 0055: the person before and after the write, so a forged employee_id passes nothing. The
  -- months (v_from, v_to) and the people (v_whose, v_was) are crossed on purpose: a rare Rococo
  -- move of a goal between people and months may be refused when only one pairing is locked,
  -- which is the safe side.
  if exists (
    select 1
      from public.reviews r
      join public.review_cycles c on c.id = r.cycle_id
    where r.cycle_id in (v_from, v_to)
      and r.employee_id in (v_whose, v_was)
      and r.status = 'complete'
      and (r.gsr_score is not null or c.kind = 'gsr')
  ) then
    raise exception 'This month''s GSR is locked in. Reopen the review to change its goals.'
      using errcode = 'check_violation';
  end if;
  if exists (
    select 1 from public.cycle_omissions o
    where o.cycle_id in (v_from, v_to)
      and o.employee_id in (v_whose, v_was)
      and exists (select 1 from public.profiles p where p.id = o.employee_id)
      and exists (select 1 from public.companies co where co.id = o.company_id)
  ) then
    raise exception 'This person is not part of this month''s GSRs. Add them back to change its goals.'
      using errcode = 'check_violation';
  end if;
  select bool_or(true), bool_or(not private.is_company_member(r.company_id))
    into v_done, v_outside
    from public.reviews r
   where r.id in (v_gsr_from, v_gsr_to)
     and r.cycle_id is null
     and r.employee_id in (v_whose, v_was)
     and r.status = 'complete';
  if v_done then
    if (select auth.uid()) is not null and v_outside then
      raise exception 'new row violates row-level security policy for table "goals"'
        using errcode = 'insufficient_privilege';
    end if;
    raise exception 'This GSR is done. Reopen it to change its goals.'
      using errcode = 'check_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_goal_frozen() from public, anon, authenticated;

-- The 0049 body with one addition: a signed-in writer outside the goal's company gets row level
-- security's words before any message about the goal's month.
create or replace function public.guard_goal_note_frozen()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from    uuid := case when tg_op = 'INSERT' then null else old.goal_id end;
  v_to      uuid := case when tg_op = 'DELETE' then null else new.goal_id end;
  v_done    boolean;
  v_outside boolean;
  v_probe   public.goal_notes%rowtype;
begin
  if (coalesce(current_setting('hub.gsr_conversion', true), '') = '1' and (select auth.uid()) is null) then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  -- 0049: the note goes with its person, or its goal.
  if tg_op = 'DELETE'
     and (not exists (select 1 from public.profiles p where p.id = old.employee_id)
          or not exists (select 1 from public.goals g where g.id = old.goal_id)) then
    return old;
  end if;
  -- 0049: its author is being deleted.
  if tg_op = 'UPDATE'
     and new.author_id is null
     and old.author_id is not null
     and not exists (select 1 from public.profiles p where p.id = old.author_id) then
    v_probe := new;
    v_probe.author_id := old.author_id;
    v_probe.updated_at := old.updated_at;
    if v_probe is not distinct from old then
      return new;
    end if;
  end if;
  -- 0055: someone signed in outside the goal's company learns nothing about it.
  if (select auth.uid()) is not null
     and exists (
       select 1 from public.goals g
        where g.id in (v_from, v_to)
          and not private.is_company_member(g.company_id)
     ) then
    raise exception 'new row violates row-level security policy for table "goal_notes"'
      using errcode = 'insufficient_privilege';
  end if;
  if exists (
    select 1
      from public.goals g
      join public.review_cycles c on c.id = g.cycle_id
     where g.id in (v_from, v_to)
       and c.status = 'closed'
  ) then
    raise exception 'This review cycle is closed. Reopen it to change its notes.'
      using errcode = 'check_violation';
  end if;
  if exists (
    select 1
      from public.goals g
      join public.reviews r on r.cycle_id = g.cycle_id and r.employee_id = g.employee_id
      join public.review_cycles c on c.id = r.cycle_id
     where g.id in (v_from, v_to)
       and r.status = 'complete'
       and (r.gsr_score is not null or c.kind = 'gsr')
  ) then
    raise exception 'This month''s GSR is locked in. Reopen the review to change its notes.'
      using errcode = 'check_violation';
  end if;
  if exists (
    select 1
      from public.goals g
      join public.cycle_omissions o on o.cycle_id = g.cycle_id and o.employee_id = g.employee_id
      join public.profiles p on p.id = o.employee_id
      join public.companies co on co.id = o.company_id
     where g.id in (v_from, v_to)
  ) then
    raise exception 'This person is not part of this month''s GSRs. Add them back to change its notes.'
      using errcode = 'check_violation';
  end if;
  select bool_or(true), bool_or(not private.is_company_member(r.company_id))
    into v_done, v_outside
    from public.goals g
    join public.reviews r on r.id = g.review_id
   where g.id in (v_from, v_to)
     and r.cycle_id is null
     and r.status = 'complete';
  if v_done then
    if (select auth.uid()) is not null and v_outside then
      raise exception 'new row violates row-level security policy for table "goal_notes"'
        using errcode = 'insufficient_privilege';
    end if;
    raise exception 'This GSR is done. Reopen it to change its notes.'
      using errcode = 'check_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_goal_note_frozen() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------
-- 3 and 4. Ratings freeze into scored reviews only, however the review became complete
-- ---------------------------------------------------------------------------------------
-- The 0039 body with two changes. It runs when a review becomes complete by an insert as well
-- as by an update, and only for a review in a cycle whose kind is 'review': a GSR month and a GSR
-- on demand are scored from their goals, never from ratings. Rating rows already frozen into a
-- GSR month are left where they are.
create or replace function public.freeze_review_ratings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'complete'
     and (tg_op = 'INSERT' or old.status is distinct from 'complete')
     and exists (
       select 1 from public.review_cycles rc
        where rc.id = new.cycle_id
          and rc.kind = 'review'
     ) then
    perform set_config('hub.freezing_review', new.id::text, true);
    delete from public.review_scores s
     where s.review_id = new.id
       and s.criterion_id is not null
       and not exists (
         select 1
           from public.impact_scores i
           join public.gsr_criteria c on c.id = i.criterion_id and c.is_active
           join public.gsr_pillars p  on p.id = i.pillar_id and p.is_active and p.scoring_type = 'rating'
          where i.employee_id = new.employee_id
            and i.company_id = new.company_id
            and i.criterion_id = s.criterion_id
       );
    insert into public.review_scores (review_id, company_id, pillar_id, criterion_id, rating)
    select new.id, new.company_id, i.pillar_id, i.criterion_id, i.rating
      from public.impact_scores i
      join public.gsr_criteria c on c.id = i.criterion_id and c.is_active
      join public.gsr_pillars p  on p.id = i.pillar_id and p.is_active and p.scoring_type = 'rating'
     where i.employee_id = new.employee_id
       and i.company_id = new.company_id
    on conflict (review_id, criterion_id) where criterion_id is not null
    do update set rating = excluded.rating;
    perform set_config('hub.freezing_review', '', true);
  end if;
  return new;
end;
$$;
revoke execute on function public.freeze_review_ratings() from public, anon, authenticated;

drop trigger if exists reviews_freeze_ratings on public.reviews;
create trigger reviews_freeze_ratings
  after insert or update of status on public.reviews
  for each row execute function public.freeze_review_ratings();

-- ---------------------------------------------------------------------------------------
-- 5. The freeze's way past the sign-off guard
-- ---------------------------------------------------------------------------------------
-- The 0039 body with one change: hub.freezing_review lets a rating row through only when the
-- write comes from a trigger (the freeze runs as an after trigger on reviews, so its writes here
-- run at depth 2). A statement that sets the setting itself and writes directly runs at depth 1.
create or replace function public.guard_signed_off_scores()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from uuid := case when tg_op = 'INSERT' then null else old.review_id end;
  v_to   uuid := case when tg_op = 'DELETE' then null else new.review_id end;
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.reviews r where r.id = old.review_id)
       or not exists (select 1 from public.companies c where c.id = old.company_id) then
      return old;
    end if;
    if old.criterion_id is not null
       and pg_trigger_depth() > 1
       and old.review_id::text = current_setting('hub.freezing_review', true) then
      return old;
    end if;
  elsif new.criterion_id is not null
        and pg_trigger_depth() > 1
        and v_to::text = current_setting('hub.freezing_review', true)
        and (tg_op = 'INSERT' or v_from = v_to) then
    return new;
  end if;
  if exists (
    select 1 from public.reviews r
     where r.id in (v_from, v_to)
       and r.status = 'complete'
  ) then
    raise exception 'This review is signed off. Reopen it to change it.'
      using errcode = 'check_violation';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_signed_off_scores() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------
-- 6. A cycle stays in its company
-- ---------------------------------------------------------------------------------------
drop trigger if exists review_cycles_pin_company on public.review_cycles;
create trigger review_cycles_pin_company
  before update on public.review_cycles
  for each row execute function public.pin_company_id();

-- ---------------------------------------------------------------------------------------
-- 7. An open review in a cycle keeps its person and its cycle
-- ---------------------------------------------------------------------------------------
-- The 0047 body with one check after the other-company check (so a move to another company's
-- person still reads that way): a signed-in writer never changes the person or the cycle of a
-- review in a cycle. A move from the SQL editor, with nobody signed in, is judged as before.
create or replace function public.guard_review_cycle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cycle_company uuid;
  v_cycle_status  text;
  v_old_status    text;
begin
  if new.cycle_id is null and (tg_op = 'INSERT' or old.cycle_id is null) then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.cycle_id is null
     and (coalesce(current_setting('hub.gsr_conversion', true), '') = '1' and (select auth.uid()) is null) then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and (new.cycle_id is null) <> (old.cycle_id is null)
     and (select auth.uid()) is not null then
    raise exception 'A review in a cycle stays in a cycle, and a GSR on its own stays on its own.'
      using errcode = 'check_violation';
  end if;

  if tg_op = 'UPDATE' then
    select c.status into v_old_status from public.review_cycles c where c.id = old.cycle_id;
    if v_old_status = 'closed' then
      if new.cycle_id is distinct from old.cycle_id then
        raise exception 'This review cycle is closed. Reopen the cycle first.'
          using errcode = 'check_violation';
      end if;
      if old.status = 'complete' and new.status is distinct from 'complete' then
        raise exception 'This review cycle is closed. Reopen the cycle first.'
          using errcode = 'check_violation';
      end if;
    end if;
  end if;

  select c.company_id, c.status into v_cycle_company, v_cycle_status
    from public.review_cycles c
   where c.id = new.cycle_id;
  if not found then
    return new;
  end if;

  if (tg_op = 'INSERT'
      or new.employee_id is distinct from old.employee_id
      or new.cycle_id is distinct from old.cycle_id)
     and (select p.company_id from public.profiles p where p.id = new.employee_id)
         is distinct from v_cycle_company then
    raise exception 'That person belongs to another company.'
      using errcode = 'check_violation';
  end if;

  -- 0055: a review in a cycle stays with its person and its cycle.
  if tg_op = 'UPDATE'
     and (select auth.uid()) is not null
     and (new.employee_id is distinct from old.employee_id
          or new.cycle_id is distinct from old.cycle_id) then
    raise exception 'A review stays with the person and the cycle it was opened for. Open a new one instead.'
      using errcode = 'check_violation';
  end if;

  if v_cycle_status = 'closed' then
    -- Opening a GSR is an insert that ignores a duplicate, then a read. When the review is
    -- already there the insert changes nothing, so a closed month still opens for reading; the
    -- unique key refuses a plain insert of the same pair on its own.
    if tg_op = 'INSERT'
       and exists (select 1 from public.reviews r
                    where r.cycle_id = new.cycle_id and r.employee_id = new.employee_id) then
      return new;
    end if;
    -- Leaving complete was judged above, against the cycle the review was signed off in.
    if tg_op = 'INSERT' or new.cycle_id is distinct from old.cycle_id then
      raise exception 'This review cycle is closed. Reopen the cycle first.'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_review_cycle() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------
-- 8. A cycle holding a signed-off review keeps its cadence and dates
-- ---------------------------------------------------------------------------------------
-- The 0049 body with two changes. A cycle with a complete review keeps its cadence and its dates
-- (its name, theme and status still change); a company moving over (hub.gsr_conversion, from the
-- SQL editor) is not held, as everywhere else. And the on-demand check reads the company the cycle
-- keeps, since review_cycles_pin_company (which fires after this one) puts it back.
create or replace function public.guard_review_cycle_period()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid := case when tg_op = 'UPDATE' then old.company_id else new.company_id end;
begin
  new.kind := case when new.cadence = 'monthly' then 'gsr' else 'review' end;
  -- 0049: the account that created it is being deleted.
  if tg_op = 'UPDATE'
     and new.created_by is null
     and old.created_by is not null
     and not exists (select 1 from auth.users u where u.id = old.created_by)
     and (to_jsonb(new) - '{created_by,updated_at}'::text[])
         = (to_jsonb(old) - '{created_by,updated_at}'::text[]) then
    return new;
  end if;
  -- 0055: what a review was signed off in stays as it was.
  if tg_op = 'UPDATE'
     and (new.cadence, new.period_start, new.period_end)
         is distinct from (old.cadence, old.period_start, old.period_end)
     and exists (select 1 from public.reviews r where r.cycle_id = old.id and r.status = 'complete')
     and not (coalesce(current_setting('hub.gsr_conversion', true), '') = '1' and (select auth.uid()) is null) then
    raise exception 'This cycle has a review that is signed off, so its cadence and dates stay as they are. Reopen that review first.'
      using errcode = 'check_violation';
  end if;
  if new.kind = 'gsr'
     and private.gsr_on_demand(v_company)
     and not (coalesce(current_setting('hub.gsr_conversion', true), '') = '1' and (select auth.uid()) is null) then
    raise exception 'This company has GSRs on demand, so it opens no GSR months.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_review_cycle_period() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------
-- 9. A line item names only its own company's pillar and criterion
-- ---------------------------------------------------------------------------------------
-- The 0039 body with one check put first, for every row it sees (rating rows included): the
-- pillar, and the criterion when there is one, belong to the review's company.
create or replace function public.guard_single_line_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company uuid;
begin
  select r.company_id into v_company from public.reviews r where r.id = new.review_id;
  -- Only the SQL editor or a member of the review's company hears about its pillars; anyone else
  -- is left to row level security's refusal, so another company's review id is never confirmed.
  if v_company is not null
     and ((select auth.uid()) is null or private.is_company_member(v_company)) then
    if exists (select 1 from public.gsr_pillars p
                where p.id = new.pillar_id and p.company_id is distinct from v_company) then
      raise exception 'That pillar belongs to another company.'
        using errcode = 'check_violation';
    end if;
    if new.criterion_id is not null
       and exists (select 1 from public.gsr_criteria c
                    where c.id = new.criterion_id and c.company_id is distinct from v_company) then
      raise exception 'That criterion belongs to another company.'
        using errcode = 'check_violation';
    end if;
  end if;
  if new.criterion_id is not null then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.review_id = old.review_id
     and new.pillar_id = old.pillar_id
     and old.criterion_id is null then
    return new;
  end if;
  if not exists (
    select 1 from public.gsr_pillars p
     where p.id = new.pillar_id
       and p.scoring_type in ('deliverables_module', 'gsr_goals')
  ) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('review_scores_line:' || new.review_id::text, 0));
  if exists (
    select 1 from public.review_scores s
     where s.review_id = new.review_id
       and s.pillar_id = new.pillar_id
       and s.criterion_id is null
       and s.id <> new.id
  ) then
    raise exception 'This review already has its figure for that pillar. Reload the page and try again.'
      using errcode = 'unique_violation';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_single_line_item() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------
-- 10. A task's goal link, and outsiders
-- ---------------------------------------------------------------------------------------
-- The 0047 body (the latest; 0053 added guard_task_sop beside it and left this one alone) with
-- one addition: a new link to a goal in a closed, locked or omitted month answers someone signed
-- in outside the goal's company with row level security's words, as its done-GSR branch already
-- did, before "That month is closed".
create or replace function public.guard_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_internal  boolean := coalesce(current_setting('hub.task_internal', true), '') = '1';
  v_checks    boolean := not v_internal and auth.uid() is not null;
  v_me        uuid := private.auth_profile_id();
  v_leads_old boolean;
  v_leads_new boolean;
  v_goal      record;
begin
  if not v_internal then
    if tg_op = 'INSERT' then
      new.created_by := coalesce(v_me, new.created_by);
    else
      new.company_id := old.company_id;
      new.created_by := case
        when exists (select 1 from public.profiles where id = old.created_by) then old.created_by
      end;
    end if;

    -- Who completed it follows completed_at: the person who set it, and nobody once it clears.
    if new.completed_at is null then
      new.completed_by := null;
    elsif tg_op = 'INSERT' or old.completed_at is null then
      new.completed_by := coalesce(v_me, new.completed_by);
    elsif v_checks then
      new.completed_by := case
        when exists (select 1 from public.profiles where id = old.completed_by) then old.completed_by
      end;
    end if;
  end if;

  if tg_op = 'UPDATE' and old.next_task_id is not null
     and old.completed_at is not null and new.completed_at is null then
    raise exception 'The next one is already open.';
  end if;

  if new.assignee_id is not null
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id)
     and (select company_id from public.profiles where id = new.assignee_id)
         is distinct from new.company_id then
    raise exception 'That person belongs to another company.';
  end if;

  if new.campaign_id is not null
     and (tg_op = 'INSERT' or new.campaign_id is distinct from old.campaign_id)
     and (select company_id from public.marketing_campaigns where id = new.campaign_id)
         is distinct from new.company_id then
    raise exception 'That campaign belongs to another company.';
  end if;

  if v_checks then
    if tg_op = 'INSERT' then
      new.next_task_id := null;
      new.notified_assignee_id := null;
    else
      new.next_task_id := old.next_task_id;
      new.notified_assignee_id := case
        when exists (select 1 from public.profiles where id = old.notified_assignee_id)
          then old.notified_assignee_id
      end;

      if not private.can_manage_company(old.company_id) then
        v_leads_old := old.assignee_id is not null
          and exists (select 1 from private.led_person_ids() l (id) where l.id = old.assignee_id);
        v_leads_new := new.assignee_id is not null
          and (new.assignee_id = v_me
               or exists (select 1 from private.led_person_ids() l (id) where l.id = new.assignee_id));
        if v_leads_old and v_leads_new then
          if new.campaign_id is distinct from old.campaign_id then
            raise exception 'Only an admin can change a task''s campaign.';
          end if;
        elsif old.created_by = v_me and old.assignee_id = v_me then
          if new.campaign_id is distinct from old.campaign_id
             or (new.assignee_id is distinct from old.assignee_id
                 and not (new.assignee_id is not null
                          and exists (select 1 from private.led_person_ids() l (id)
                                       where l.id = new.assignee_id))) then
            raise exception 'Only the person who assigned this task can change it.';
          end if;
        elsif (new.id, new.title, new.description, new.assignee_id, new.due_date, new.priority,
               new.recurrence, new.campaign_id, new.created_at)
              is distinct from
              (old.id, old.title, old.description, old.assignee_id, old.due_date, old.priority,
               old.recurrence, old.campaign_id, old.created_at) then
          raise exception 'Only the person who assigned this task can change it.';
        end if;
      end if;
    end if;
  end if;

  -- The goal link.
  if not v_internal then
    if tg_op = 'UPDATE' and old.goal_id is not null
       and new.goal_id is not distinct from old.goal_id
       and (not exists (select 1 from public.goals g where g.id = old.goal_id)
            or (old.assignee_id is not null
                and not exists (select 1 from public.profiles p where p.id = old.assignee_id))) then
      new.goal_id := null;
    end if;

    if new.goal_id is not null
       and (tg_op = 'INSERT'
            or new.goal_id is distinct from old.goal_id
            or new.assignee_id is distinct from old.assignee_id) then
      select g.company_id, g.employee_id, g.scope, g.cycle_id, c.kind, g.review_id into v_goal
        from public.goals g
        left join public.review_cycles c on c.id = g.cycle_id
       where g.id = new.goal_id;
      if not found then
        raise exception 'That goal is not here any more.'
          using errcode = 'check_violation';
      end if;
      if v_goal.company_id is distinct from new.company_id then
        raise exception 'That goal belongs to another company.'
          using errcode = 'check_violation';
      end if;
      if v_goal.scope <> 'cycle'
         or ((v_goal.cycle_id is null or v_goal.kind is distinct from 'gsr') and v_goal.review_id is null) then
        raise exception 'Only a monthly GSR goal can have tasks.'
          using errcode = 'check_violation';
      end if;
      if v_goal.employee_id is distinct from new.assignee_id then
        raise exception 'A task on a goal belongs to that goal''s person. Unlink it before assigning it to someone else.'
          using errcode = 'check_violation';
      end if;
      if (tg_op = 'INSERT' or new.goal_id is distinct from old.goal_id)
         and (exists (select 1 from public.review_cycles c
                       where c.id = v_goal.cycle_id and c.status = 'closed')
              or exists (select 1 from public.reviews r
                          where r.cycle_id = v_goal.cycle_id
                            and r.employee_id = v_goal.employee_id
                            and r.status = 'complete')
              or exists (select 1 from public.cycle_omissions o
                          where o.cycle_id = v_goal.cycle_id
                            and o.employee_id = v_goal.employee_id)) then
        -- 0055: someone signed in outside the goal's company learns nothing about its month.
        if (select auth.uid()) is not null
           and not private.is_company_member(v_goal.company_id) then
          raise exception 'new row violates row-level security policy for table "tasks"'
            using errcode = 'insufficient_privilege';
        end if;
        raise exception 'That month is closed, so its goals take no new tasks.'
          using errcode = 'check_violation';
      end if;
      if (tg_op = 'INSERT' or new.goal_id is distinct from old.goal_id)
         and exists (select 1 from public.reviews r
                      where r.id = v_goal.review_id
                        and r.cycle_id is null
                        and r.status = 'complete') then
        if (select auth.uid()) is not null
           and not private.is_company_member(v_goal.company_id) then
          raise exception 'new row violates row-level security policy for table "tasks"'
            using errcode = 'insufficient_privilege';
        end if;
        raise exception 'That GSR is done, so its goals take no new tasks.'
          using errcode = 'check_violation';
      end if;
    end if;
  end if;

  -- The next copy of this series is gone: the series ends here.
  if tg_op = 'UPDATE' and old.next_task_id is not null
     and not exists (select 1 from public.tasks where id = old.next_task_id) then
    new.next_task_id := null;
    new.recurrence := null;
  end if;

  return new;
end;
$$;
revoke execute on function public.guard_task() from public, anon, authenticated;
