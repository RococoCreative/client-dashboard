-- 0056_report_components.sql
-- Custom report components: the figures and charts a company's admins build for themselves on the
-- Reporting page from a connected Google Sheets or QuickBooks account. Paste after 0055; idempotent.
--
-- Why: until now a figure from a company's own spreadsheet or books reached the hub only when
-- someone pulled it by hand. A component is a saved description of one figure or chart: what to
-- draw, which connection to read, and what to read from it. The saved row is the source of truth;
-- nothing about a component lives in code.
--
--   1. report_components: one row per component. viz_type says what is drawn, provider and
--      connection_id say where from, source_ref says what (for Google Sheets a spreadsheet, a tab
--      id and ranges; for QuickBooks a figure, a period and a breakdown), options says how it is
--      formatted, position is its place on the dashboard. source_ref is checked by the one
--      checker the app and the connections function share (_shared/reports/config.ts), never
--      re-implemented here; the database holds only that it is an object.
--   2. Only someone who manages the company reads or changes its components (the same wall as
--      sync_sources, 0030). A component's company is pinned, and its connection must be its own
--      company's and of its own provider, so a component can never point at another company's
--      account. A company carries at most 24, which bounds what one visit can ask of a source.
--   3. report_component_data: the last good figures for a component and, when the latest read
--      failed, why and when. Written only by the connections function over the service role; the
--      browser has no grant on it at all and is handed figures by that function after it has
--      checked the caller. Its company comes from its component by trigger. When a component is
--      pointed somewhere else, the kept figures are dropped, so a figure from the old place is
--      never shown under the new one.
--
-- Read-only by construction: nothing here stores anything to send to a provider, and the function
-- that reads a component only ever issues GETs with the read-only grants 0030 and 0052 describe.

-- ---------------------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------------------

create table if not exists public.report_components (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references public.companies (id) on delete cascade,
  connection_id  uuid not null references public.company_connections (id) on delete cascade,
  provider       text not null,
  title          text not null,
  viz_type       text not null,
  source_ref     jsonb not null,
  options        jsonb not null default '{}'::jsonb,
  position       integer not null default 0,
  created_by     uuid references public.profiles (id) on delete set null,
  updated_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint report_components_provider_check check (provider in ('google_sheets', 'quickbooks')),
  constraint report_components_viz_type_check check (viz_type in ('number', 'bar', 'line', 'pie', 'table')),
  constraint report_components_title_check check (btrim(title) <> '' and char_length(title) <= 80),
  constraint report_components_source_ref_check
    check (jsonb_typeof(source_ref) = 'object' and pg_column_size(source_ref) <= 2048),
  constraint report_components_options_check
    check (jsonb_typeof(options) = 'object' and pg_column_size(options) <= 2048),
  constraint report_components_position_check check (position >= 0)
);

create table if not exists public.report_component_data (
  component_id  uuid primary key references public.report_components (id) on delete cascade,
  company_id    uuid not null references public.companies (id) on delete cascade,
  payload       jsonb,
  fetched_at    timestamptz,
  error_code    text,
  error_at      timestamptz,
  constraint report_component_data_payload_check check (payload is null or jsonb_typeof(payload) = 'object'),
  constraint report_component_data_fetched_check check ((payload is null) = (fetched_at is null)),
  constraint report_component_data_error_check check ((error_code is null) = (error_at is null))
);

create index if not exists report_components_company_position_idx on public.report_components (company_id, position);
create index if not exists report_components_connection_id_idx on public.report_components (connection_id);
create index if not exists report_components_created_by_idx on public.report_components (created_by);
create index if not exists report_components_updated_by_idx on public.report_components (updated_by);
create index if not exists report_component_data_company_id_idx on public.report_component_data (company_id);

-- ---------------------------------------------------------------------------------------
-- 2. Guards
-- ---------------------------------------------------------------------------------------

create or replace function public.guard_report_component()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  conn record;
begin
  if tg_op = 'UPDATE' then
    new.company_id := old.company_id;
  end if;
  select c.company_id, c.provider into conn from public.company_connections c where c.id = new.connection_id;
  if not found or conn.company_id is distinct from new.company_id or conn.provider is distinct from new.provider then
    raise exception 'That connection belongs to another company or provider.';
  end if;
  if tg_op = 'INSERT' then
    -- One company's inserts wait on each other here, so two at once cannot both pass the count.
    perform 1 from public.companies c where c.id = new.company_id for update;
    if (select count(*) from public.report_components r where r.company_id = new.company_id) >= 24 then
      raise exception 'A dashboard holds up to 24 components. Remove one to add another.';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_report_component() from public, anon, authenticated;

drop trigger if exists report_components_guard on public.report_components;
create trigger report_components_guard
  before insert or update on public.report_components
  for each row execute function public.guard_report_component();

drop trigger if exists report_components_stamp_actor on public.report_components;
create trigger report_components_stamp_actor
  before insert or update on public.report_components
  for each row execute function public.stamp_actor();

drop trigger if exists report_components_set_updated_at on public.report_components;
create trigger report_components_set_updated_at
  before update on public.report_components
  for each row execute function public.set_updated_at();

drop trigger if exists report_components_audit on public.report_components;
create trigger report_components_audit
  after insert or update or delete on public.report_components
  for each row execute function private.audit_change(
    'provider', 'connection_id', 'title', 'viz_type', 'source_ref', 'options'
  );

-- A component pointed somewhere else starts with nothing kept.
create or replace function public.clear_report_component_data()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.connection_id is distinct from old.connection_id or new.provider is distinct from old.provider
     or new.viz_type is distinct from old.viz_type or new.source_ref is distinct from old.source_ref then
    delete from public.report_component_data d where d.component_id = new.id;
  end if;
  return null;
end;
$$;
revoke execute on function public.clear_report_component_data() from public, anon, authenticated;

drop trigger if exists report_components_clear_data on public.report_components;
create trigger report_components_clear_data
  after update on public.report_components
  for each row execute function public.clear_report_component_data();

-- Kept figures take their company from their component, whatever the writer sends.
create or replace function public.inherit_from_report_component()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  cid uuid;
begin
  select r.company_id into cid from public.report_components r where r.id = new.component_id;
  if not found then
    raise exception 'That component does not exist.';
  end if;
  new.company_id := cid;
  return new;
end;
$$;
revoke execute on function public.inherit_from_report_component() from public, anon, authenticated;

drop trigger if exists report_component_data_inherit on public.report_component_data;
create trigger report_component_data_inherit
  before insert or update on public.report_component_data
  for each row execute function public.inherit_from_report_component();

-- ---------------------------------------------------------------------------------------
-- 3. Who reads and writes
-- ---------------------------------------------------------------------------------------

alter table public.report_components enable row level security;
alter table public.report_component_data enable row level security;

revoke all on public.report_components, public.report_component_data from anon, authenticated;
grant select, insert, update, delete on public.report_components to authenticated;
grant select, insert, update, delete on public.report_components, public.report_component_data to service_role;

drop policy if exists "Admins read report components" on public.report_components;
create policy "Admins read report components"
  on public.report_components for select to authenticated
  using (private.can_manage_company(company_id));

drop policy if exists "Admins create report components" on public.report_components;
create policy "Admins create report components"
  on public.report_components for insert to authenticated
  with check (private.can_manage_company(company_id));

drop policy if exists "Admins change report components" on public.report_components;
create policy "Admins change report components"
  on public.report_components for update to authenticated
  using (private.can_manage_company(company_id))
  with check (private.can_manage_company(company_id));

drop policy if exists "Admins remove report components" on public.report_components;
create policy "Admins remove report components"
  on public.report_components for delete to authenticated
  using (private.can_manage_company(company_id));
