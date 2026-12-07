-- 0055_gsr_integrity.test.sql
-- Proves 0055: a locked month's goals and an omitted person's goals stay as they are whatever
-- employee_id a request sends; a review inserted already complete freezes ratings as one marked
-- complete does; ratings freeze only into a scored review, never into a GSR month or a GSR on
-- demand; an outsider writing into another company's locked or omitted month gets row level
-- security's words; a cycle stays in its company; an open review in a cycle keeps its person and
-- its cycle; a cycle holding a signed-off review keeps its cadence and dates; a line item names
-- only its own company's pillar and criterion; and the freeze's way past the sign-off guard works
-- only from inside the freeze.
--
-- Setup puts rba on demand as the SQL editor; klasik stays on periods.
--
-- Runs inside one transaction the harness opens and rolls back; never begin or commit here.

-- Setup, as system.
-- klasik: k_e and k_e2 report to k_mgr; k_admin sees every division.
-- rba: r_e reports to r_mgr; r_admin sees every division.
select tests.create_person('k_admin', tests.company('klasik'), 'admin');
select tests.create_person('k_mgr', tests.company('klasik'), 'manager');
select tests.create_person('k_e', tests.company('klasik'));
select tests.create_person('k_e2', tests.company('klasik'));
select tests.create_person('r_admin', tests.company('rba'), 'admin');
select tests.create_person('r_mgr', tests.company('rba'), 'manager');
select tests.create_person('r_e', tests.company('rba'));
select tests.create_person('i_rococo', null, 'employee', true);
update public.profiles set view_all_divisions = true where id in (tests.id('k_admin'), tests.id('r_admin'));
update public.profiles set reports_to = tests.id('k_mgr') where id in (tests.id('k_e'), tests.id('k_e2'));
update public.profiles set reports_to = tests.id('r_mgr') where id = tests.id('r_e');

select set_config('hub.gsr_on_demand_for', 'rba', true);
update public.companies set gsr_mode = 'on_demand' where id = tests.company('rba');
select set_config('hub.gsr_on_demand_for', '', true);

insert into public.review_cycles (company_id, name, cadence, period_start, period_end) values
  (tests.company('klasik'), 'Sample month A 55', 'monthly', '2032-03-01', '2032-03-31'),
  (tests.company('klasik'), 'Sample month B 55', 'monthly', '2032-04-01', '2032-04-30'),
  (tests.company('klasik'), 'Sample month C 55', 'monthly', '2032-05-01', '2032-05-31'),
  (tests.company('klasik'), 'Sample quarter 1 55', 'quarterly', '2032-01-01', '2032-03-31'),
  (tests.company('klasik'), 'Sample quarter 2 55', 'quarterly', '2032-04-01', '2032-06-30'),
  (tests.company('klasik'), 'Sample quarter 3 55', 'quarterly', '2032-07-01', '2032-09-30');
insert into tests.fixture (name, id)
select case name
         when 'Sample month A 55' then 'mA'
         when 'Sample month B 55' then 'mB'
         when 'Sample month C 55' then 'mC'
         when 'Sample quarter 1 55' then 'q1'
         when 'Sample quarter 2 55' then 'q2'
         else 'q3'
       end, id
  from public.review_cycles where name like 'Sample % 55';

-- Ratings on the person, set by an admin, before anything is locked or signed off.
select tests.act_as(tests.id('k_admin'));
insert into public.impact_scores (employee_id, criterion_id, rating)
select e.id, c.id, 4
  from (values (tests.id('k_e')), (tests.id('k_e2'))) e (id)
 cross join public.gsr_criteria c
  join public.gsr_pillars p on p.id = c.pillar_id
 where c.company_id = tests.company('klasik') and c.is_active and p.is_active and p.scoring_type = 'rating';
reset role; select set_config('request.jwt.claims', '', true);
select tests.act_as(tests.id('r_admin'));
insert into public.impact_scores (employee_id, criterion_id, rating)
select tests.id('r_e'), c.id, 3
  from public.gsr_criteria c
  join public.gsr_pillars p on p.id = c.pillar_id
 where c.company_id = tests.company('rba') and c.is_active and p.is_active and p.scoring_type = 'rating';
reset role; select set_config('request.jwt.claims', '', true);
select tests.assert(
  (select count(*) from public.impact_scores where employee_id = tests.id('k_e')) > 0
  and (select count(*) from public.impact_scores where employee_id = tests.id('r_e')) > 0,
  'setup: the ratings did not land'
);

-- Month A goals: one the admin set for k_e (g_set), one k_e set (g_own), one for k_e2 (g_e2).
select tests.act_as(tests.id('k_admin'));
insert into public.goals (company_id, employee_id, cycle_id, scope, kind, title, progress) values
  (tests.company('klasik'), tests.id('k_e'),  tests.id('mA'), 'cycle', 'role', 'Sample set 55', 20),
  (tests.company('klasik'), tests.id('k_e2'), tests.id('mA'), 'cycle', 'role', 'Sample e2 55', 10);
reset role; select set_config('request.jwt.claims', '', true);
select tests.act_as(tests.id('k_e'));
insert into public.goals (company_id, employee_id, cycle_id, scope, kind, title, progress)
values (tests.company('klasik'), tests.id('k_e'), tests.id('mA'), 'cycle', 'professional', 'Sample own 55', 30);
reset role; select set_config('request.jwt.claims', '', true);
insert into tests.fixture (name, id)
select case title when 'Sample set 55' then 'g_set' when 'Sample own 55' then 'g_own' else 'g_e2' end, id
  from public.goals where title in ('Sample set 55', 'Sample own 55', 'Sample e2 55');

-- The admin locks k_e's month A, leaves k_e2 out of month A and k_e out of month C.
select tests.act_as(tests.id('k_admin'));
insert into public.reviews (cycle_id, company_id, employee_id) values (tests.id('mA'), tests.company('klasik'), tests.id('k_e'));
update public.reviews set status = 'complete', gsr_score = 25 where cycle_id = tests.id('mA') and employee_id = tests.id('k_e');
insert into public.cycle_omissions (cycle_id, employee_id, company_id) values
  (tests.id('mA'), tests.id('k_e2'), tests.company('klasik')),
  (tests.id('mC'), tests.id('k_e'), tests.company('klasik'));
reset role; select set_config('request.jwt.claims', '', true);
insert into tests.fixture (name, id)
select 'rev_mA', id from public.reviews where cycle_id = tests.id('mA') and employee_id = tests.id('k_e');

-- ---------------------------------------------------------------------------------------
-- A locked or omitted month's goals, whatever employee_id is sent
-- ---------------------------------------------------------------------------------------

-- case: forged_employee_id_cannot_move_locked_progress
select tests.act_as(tests.id('k_e'));
select tests.assert_raises(
  format('update public.goals set progress = 100, employee_id = gen_random_uuid() where id = %L', tests.id('g_set')),
  '%locked in%'
);
-- case: forged_employee_id_cannot_move_a_goal_out_of_a_locked_month
select tests.assert_raises(
  format('update public.goals set cycle_id = %L, employee_id = gen_random_uuid() where id = %L', tests.id('mB'), tests.id('g_own')),
  '%locked in%'
);
reset role; select set_config('request.jwt.claims', '', true);

-- case: forged_employee_id_cannot_edit_an_omitted_persons_goal
select tests.act_as(tests.id('k_mgr'));
select tests.assert_raises(
  format('update public.goals set progress = 90, employee_id = gen_random_uuid() where id = %L', tests.id('g_e2')),
  '%not part of%'
);
reset role; select set_config('request.jwt.claims', '', true);
select tests.act_as(tests.id('k_e2'));
select tests.assert_raises(
  format('update public.goals set progress = 90, employee_id = gen_random_uuid() where id = %L', tests.id('g_e2')),
  '%not part of%'
);
reset role; select set_config('request.jwt.claims', '', true);

-- case: rococo_forged_employee_id_cannot_move_locked_progress
-- A Rococo admin is the one writer guard_goal_owner lets change employee_id; the lock still holds.
select tests.act_as(tests.id('i_rococo'));
select tests.assert_raises(
  format('update public.goals set progress = 100, employee_id = %L where id = %L', tests.id('k_e2'), tests.id('g_set')),
  '%locked in%'
);
reset role; select set_config('request.jwt.claims', '', true);

select tests.assert(
  (select progress = 20 and employee_id = tests.id('k_e') and cycle_id = tests.id('mA') from public.goals where id = tests.id('g_set'))
  and (select cycle_id = tests.id('mA') from public.goals where id = tests.id('g_own'))
  and (select progress = 10 from public.goals where id = tests.id('g_e2')),
  'forged_employee_id: a locked or omitted month''s goal changed'
);

-- ---------------------------------------------------------------------------------------
-- An outsider learns nothing from a freeze guard
-- ---------------------------------------------------------------------------------------

-- case: outsider_goal_into_locked_month_gets_rls_wording
select tests.act_as(tests.id('r_admin'));
select tests.assert_raises(
  format($q$insert into public.goals (company_id, employee_id, cycle_id, scope, kind, title) values (%L, %L, %L, 'cycle', 'role', 'x')$q$,
         tests.company('rba'), tests.id('k_e'), tests.id('mA')),
  '%row-level security%'
);
-- case: outsider_goal_into_omitted_month_gets_rls_wording
select tests.assert_raises(
  format($q$insert into public.goals (company_id, employee_id, cycle_id, scope, kind, title) values (%L, %L, %L, 'cycle', 'role', 'x')$q$,
         tests.company('rba'), tests.id('k_e'), tests.id('mC')),
  '%row-level security%'
);
-- case: outsider_note_on_locked_goal_gets_rls_wording
select tests.assert_raises(
  format($q$insert into public.goal_notes (goal_id, body) values (%L, 'x')$q$, tests.id('g_set')),
  '%row-level security%'
);
reset role; select set_config('request.jwt.claims', '', true);

-- case: insider_still_gets_the_lock_words
select tests.act_as(tests.id('k_admin'));
select tests.assert_raises(
  format($q$insert into public.goals (company_id, employee_id, cycle_id, scope, kind, title) values (%L, %L, %L, 'cycle', 'role', 'x')$q$,
         tests.company('klasik'), tests.id('k_e'), tests.id('mA')),
  '%locked in%'
);
select tests.assert_raises(
  format($q$insert into public.goals (company_id, employee_id, cycle_id, scope, kind, title) values (%L, %L, %L, 'cycle', 'role', 'x')$q$,
         tests.company('klasik'), tests.id('k_e'), tests.id('mC')),
  '%not part of%'
);
reset role; select set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------------------------------
-- Ratings freeze into scored reviews only, however the review became complete
-- ---------------------------------------------------------------------------------------

-- case: locking_a_gsr_month_freezes_no_ratings
select tests.assert(
  (select count(*) from public.review_scores where review_id = tests.id('rev_mA') and criterion_id is not null) = 0,
  'locking_a_gsr_month: ratings were frozen into a GSR month'
);

-- case: marking_a_gsr_on_demand_done_freezes_no_ratings
select tests.act_as(tests.id('r_e'));
insert into public.reviews (company_id, employee_id) values (tests.company('rba'), tests.id('r_e'));
reset role; select set_config('request.jwt.claims', '', true);
insert into tests.fixture (name, id)
select 'gsr_r_e', id from public.reviews where employee_id = tests.id('r_e') and cycle_id is null;
select tests.act_as(tests.id('r_mgr'));
update public.reviews set status = 'complete', gsr_score = 70 where id = tests.id('gsr_r_e');
reset role; select set_config('request.jwt.claims', '', true);
select tests.assert(
  (select status = 'complete' from public.reviews where id = tests.id('gsr_r_e')),
  'marking_a_gsr_on_demand_done: the GSR was not marked done'
);
select tests.assert(
  (select count(*) from public.review_scores where review_id = tests.id('gsr_r_e') and criterion_id is not null) = 0,
  'marking_a_gsr_on_demand_done: ratings were frozen into a GSR on demand'
);

-- case: signing_off_a_scored_review_still_freezes
select tests.act_as(tests.id('k_admin'));
insert into public.reviews (cycle_id, company_id, employee_id) values (tests.id('q1'), tests.company('klasik'), tests.id('k_e'));
update public.reviews set status = 'complete' where cycle_id = tests.id('q1') and employee_id = tests.id('k_e');
reset role; select set_config('request.jwt.claims', '', true);
insert into tests.fixture (name, id)
select 'rev_q1', id from public.reviews where cycle_id = tests.id('q1') and employee_id = tests.id('k_e');
select tests.assert(
  (select count(*) from public.review_scores where review_id = tests.id('rev_q1') and criterion_id is not null)
  = (select count(*) from public.impact_scores where employee_id = tests.id('k_e')),
  'signing_off_a_scored_review: the person''s ratings were not frozen'
);

-- case: inserting_a_review_already_complete_freezes
select tests.act_as(tests.id('k_admin'));
insert into public.reviews (cycle_id, company_id, employee_id, status)
values (tests.id('q1'), tests.company('klasik'), tests.id('k_e2'), 'complete');
reset role; select set_config('request.jwt.claims', '', true);
select tests.assert(
  (select count(*) from public.review_scores s join public.reviews r on r.id = s.review_id
    where r.cycle_id = tests.id('q1') and r.employee_id = tests.id('k_e2') and s.criterion_id is not null)
  = (select count(*) from public.impact_scores where employee_id = tests.id('k_e2')),
  'inserting_a_review_already_complete: the person''s ratings were not frozen'
);

-- ---------------------------------------------------------------------------------------
-- A cycle stays in its company
-- ---------------------------------------------------------------------------------------

-- case: rococo_cannot_move_a_cycle_to_another_company
select tests.act_as(tests.id('i_rococo'));
update public.review_cycles set company_id = tests.company('kingdom') where id = tests.id('mA');
reset role; select set_config('request.jwt.claims', '', true);
select tests.assert(
  (select company_id = tests.company('klasik') from public.review_cycles where id = tests.id('mA')),
  'cycle_company_pinned: a Rococo admin moved a cycle to another company'
);
select tests.assert(
  not exists (select 1 from public.reviews r join public.review_cycles c on c.id = r.cycle_id
               where r.company_id is distinct from c.company_id),
  'cycle_company_pinned: a review sits in a cycle of another company'
);

-- ---------------------------------------------------------------------------------------
-- An open review in a cycle keeps its person and its cycle
-- ---------------------------------------------------------------------------------------

-- case: signed_in_cannot_repoint_an_open_cycle_review
select tests.act_as(tests.id('k_admin'));
insert into public.reviews (cycle_id, company_id, employee_id) values (tests.id('q2'), tests.company('klasik'), tests.id('k_e'));
select tests.assert_raises(
  format('update public.reviews set employee_id = %L where cycle_id = %L and employee_id = %L', tests.id('k_e2'), tests.id('q2'), tests.id('k_e')),
  '%stays with%'
);
select tests.assert_raises(
  format('update public.reviews set cycle_id = %L where cycle_id = %L and employee_id = %L', tests.id('q3'), tests.id('q2'), tests.id('k_e')),
  '%stays with%'
);
-- Sending the same person and cycle back is no change.
update public.reviews set employee_id = tests.id('k_e'), cycle_id = tests.id('q2'), manager_feedback = 'Sample 55'
 where cycle_id = tests.id('q2') and employee_id = tests.id('k_e');
reset role; select set_config('request.jwt.claims', '', true);
insert into tests.fixture (name, id)
select 'rev_q2', id from public.reviews where cycle_id = tests.id('q2') and employee_id = tests.id('k_e');
select tests.assert(
  (select manager_feedback = 'Sample 55' from public.reviews where id = tests.id('rev_q2')),
  'repoint_review: a write that keeps the person and cycle was refused'
);

-- ---------------------------------------------------------------------------------------
-- A cycle holding a signed-off review keeps its cadence and dates
-- ---------------------------------------------------------------------------------------

-- case: cycle_with_a_complete_review_keeps_cadence_and_dates
select tests.act_as(tests.id('k_admin'));
select tests.assert_raises(
  format($q$update public.review_cycles set period_start = '2031-12-01' where id = %L$q$, tests.id('q1')),
  '%signed off%'
);
select tests.assert_raises(
  format($q$update public.review_cycles set period_end = '2032-04-30' where id = %L$q$, tests.id('q1')),
  '%signed off%'
);
select tests.assert_raises(
  format($q$update public.review_cycles set cadence = 'quarterly' where id = %L$q$, tests.id('mA')),
  '%signed off%'
);
-- Its name still changes, and a cycle with nothing signed off still moves its dates.
update public.review_cycles set name = 'Sample quarter 1 55 renamed', period_start = '2032-01-01' where id = tests.id('q1');
update public.review_cycles set period_end = '2032-09-29' where id = tests.id('q3');
reset role; select set_config('request.jwt.claims', '', true);
select tests.assert(
  (select name = 'Sample quarter 1 55 renamed' from public.review_cycles where id = tests.id('q1'))
  and (select period_end = '2032-09-29' from public.review_cycles where id = tests.id('q3')),
  'cycle_dates: an allowed cycle edit did not land'
);

-- ---------------------------------------------------------------------------------------
-- A line item names only its own company's pillar and criterion
-- ---------------------------------------------------------------------------------------

-- case: line_item_with_another_companys_pillar_is_refused
insert into tests.fixture (name, id)
select 'rba_pillar', id from public.gsr_pillars where company_id = tests.company('rba') and scoring_type = 'deliverables' limit 1;
insert into tests.fixture (name, id)
select 'rba_criterion', c.id from public.gsr_criteria c where c.company_id = tests.company('rba') limit 1;
insert into tests.fixture (name, id)
select 'klasik_rating_pillar', id from public.gsr_pillars where company_id = tests.company('klasik') and scoring_type = 'rating' limit 1;
select tests.act_as(tests.id('k_admin'));
select tests.assert_raises(
  format($q$insert into public.review_scores (review_id, pillar_id, label, target, actual) values (%L, %L, 'x', 1, 1)$q$,
         tests.id('rev_q2'), tests.id('rba_pillar')),
  '%another company%'
);
-- case: line_item_with_another_companys_criterion_is_refused
select tests.assert_raises(
  format($q$insert into public.review_scores (review_id, pillar_id, criterion_id, rating) values (%L, %L, %L, 3)$q$,
         tests.id('rev_q2'), tests.id('klasik_rating_pillar'), tests.id('rba_criterion')),
  '%another company%'
);
reset role; select set_config('request.jwt.claims', '', true);
select tests.assert(
  not exists (select 1 from public.review_scores where review_id = tests.id('rev_q2')),
  'line_item_company: a line item naming another company landed'
);

-- ---------------------------------------------------------------------------------------
-- The freeze's way past the sign-off guard works only inside the freeze
-- ---------------------------------------------------------------------------------------

-- case: freezing_review_setting_outside_a_trigger_does_not_open_a_signed_off_review
select tests.act_as(tests.id('k_admin'));
select set_config('hub.freezing_review', tests.id('rev_q1')::text, true);
select tests.assert_raises(
  format('update public.review_scores set rating = 1 where review_id = %L and criterion_id is not null', tests.id('rev_q1')),
  '%signed off%'
);
select tests.assert_raises(
  format('delete from public.review_scores where review_id = %L and criterion_id is not null', tests.id('rev_q1')),
  '%signed off%'
);
select set_config('hub.freezing_review', '', true);
reset role; select set_config('request.jwt.claims', '', true);
select tests.assert(
  (select count(*) from public.review_scores where review_id = tests.id('rev_q1') and criterion_id is not null and rating = 4)
  = (select count(*) from public.impact_scores where employee_id = tests.id('k_e')),
  'freezing_review_escape: a signed-off review''s frozen ratings changed'
);

-- ---------------------------------------------------------------------------------------
-- Fix round 1: the line item and task guards are quiet to outsiders too
-- ---------------------------------------------------------------------------------------

-- case: outsider_line_item_on_another_companys_review_gets_rls_wording
-- An rba admin naming a klasik review learns nothing about it from the pillar check.
select tests.act_as(tests.id('r_admin'));
select tests.assert_raises(
  format($q$insert into public.review_scores (review_id, pillar_id, label, target, actual) values (%L, %L, 'x', 1, 1)$q$,
         tests.id('rev_q2'), tests.id('rba_pillar')),
  '%row-level security%'
);
reset role; select set_config('request.jwt.claims', '', true);

-- case: outsider_task_on_a_locked_months_goal_gets_rls_wording
-- g_set sits in k_e's locked month A. An rba admin linking a task to it hears row level
-- security's words; a klasik admin still hears that the month is closed.
select tests.act_as(tests.id('r_admin'));
select tests.assert_raises(
  format($q$insert into public.tasks (company_id, title, assignee_id, goal_id) values (%L, 'Sample task 55', %L, %L)$q$,
         tests.company('klasik'), tests.id('k_e'), tests.id('g_set')),
  '%row-level security%'
);
reset role; select set_config('request.jwt.claims', '', true);
select tests.act_as(tests.id('k_admin'));
select tests.assert_raises(
  format($q$insert into public.tasks (company_id, title, assignee_id, goal_id) values (%L, 'Sample task 55', %L, %L)$q$,
         tests.company('klasik'), tests.id('k_e'), tests.id('g_set')),
  'That month is closed, so its goals take no new tasks.'
);
reset role; select set_config('request.jwt.claims', '', true);
