-- 0056_report_components.test.sql
-- Proves the custom report tables (0056): only someone who manages a company creates, reads,
-- changes and removes its components; an employee and another company's admin see nothing; a
-- component's company is pinned and its connection must be its own company's and provider's; a
-- saved configuration comes back exactly as saved; a dashboard holds at most 24; the browser has
-- no way to read or write kept figures; kept figures take their company from their component and
-- are dropped when the component is pointed somewhere else, but not when it is only renamed or
-- moved; and removing a component or its connection removes what hangs off it.
--
-- Runs inside one transaction the harness opens and rolls back; never begin or commit here.

-- Setup, as system.
select tests.create_person('k_admin', tests.company('kingdom'), 'admin');
select tests.create_person('k_emp', tests.company('kingdom'));
select tests.create_person('l_admin', tests.company('klasik'), 'admin');
select tests.create_person('rococo', null, 'employee', true);

with c as (
  insert into public.company_connections (company_id, provider, status)
  values (tests.company('kingdom'), 'google_sheets', 'connected') returning id
)
insert into tests.fixture (name, id) select 'k_sheets', id from c;
with c as (
  insert into public.company_connections (company_id, provider, status)
  values (tests.company('kingdom'), 'quickbooks', 'connected') returning id
)
insert into tests.fixture (name, id) select 'k_qbo', id from c;
with c as (
  insert into public.company_connections (company_id, provider, status)
  values (tests.company('klasik'), 'google_sheets', 'connected') returning id
)
insert into tests.fixture (name, id) select 'l_sheets', id from c;

-- case: admin_creates_component_and_config_round_trips
select tests.act_as(tests.id('k_admin'));
insert into public.report_components (company_id, connection_id, provider, title, viz_type, source_ref, options, position)
values (
  tests.company('kingdom'), tests.id('k_sheets'), 'google_sheets', 'Sample open jobs', 'number',
  '{"spreadsheet_id":"sample-spreadsheet-id-0001","sheet_gid":42,"values_range":"C5","labels_range":null}',
  '{"format":"currency"}', 0
);
reset role;
select set_config('request.jwt.claims', '', true);
insert into tests.fixture (name, id)
select 'k_component', id from public.report_components where title = 'Sample open jobs';
do $$
begin
  perform tests.assert(
    (select created_by = tests.id('k_admin') and updated_by = tests.id('k_admin')
            and company_id = tests.company('kingdom') and viz_type = 'number' and provider = 'google_sheets'
            and connection_id = tests.id('k_sheets') and position = 0
            and source_ref = '{"spreadsheet_id":"sample-spreadsheet-id-0001","sheet_gid":42,"values_range":"C5","labels_range":null}'::jsonb
            and options = '{"format":"currency"}'::jsonb
       from public.report_components where id = tests.id('k_component')),
    'admin_creates_component_and_config_round_trips: the saved component is not what was sent'
  );
end $$;

-- case: employee_sees_and_writes_nothing
select tests.act_as(tests.id('k_emp'));
do $$
begin
  perform tests.assert((select count(*) from public.report_components) = 0,
    'employee_sees_and_writes_nothing: an employee reads components');
  perform tests.assert_raises(
    format(
      $q$insert into public.report_components (company_id, connection_id, provider, title, viz_type, source_ref)
         values (%L, %L, 'google_sheets', 'Sample', 'number', '{"values_range":"A1"}')$q$,
      tests.company('kingdom'), tests.id('k_sheets')
    ),
    '%row-level security%'
  );
end $$;
update public.report_components set title = 'Changed' where id = tests.id('k_component');
delete from public.report_components where id = tests.id('k_component');
reset role;
select set_config('request.jwt.claims', '', true);
do $$
begin
  perform tests.assert(
    (select title = 'Sample open jobs' from public.report_components where id = tests.id('k_component')),
    'employee_sees_and_writes_nothing: an employee changed or removed a component'
  );
end $$;

-- case: other_company_admin_sees_and_writes_nothing
select tests.act_as(tests.id('l_admin'));
do $$
begin
  perform tests.assert((select count(*) from public.report_components) = 0,
    'other_company_admin_sees_and_writes_nothing: a Klasik admin reads Kingdom components');
  perform tests.assert_raises(
    format(
      $q$insert into public.report_components (company_id, connection_id, provider, title, viz_type, source_ref)
         values (%L, %L, 'google_sheets', 'Sample', 'number', '{"values_range":"A1"}')$q$,
      tests.company('kingdom'), tests.id('k_sheets')
    ),
    '%row-level security%'
  );
  -- Their own company, but Kingdom's connection: the guard refuses it.
  perform tests.assert_raises(
    format(
      $q$insert into public.report_components (company_id, connection_id, provider, title, viz_type, source_ref)
         values (%L, %L, 'google_sheets', 'Sample', 'number', '{"values_range":"A1"}')$q$,
      tests.company('klasik'), tests.id('k_sheets')
    ),
    '%another company or provider%'
  );
end $$;
delete from public.report_components where id = tests.id('k_component');
reset role;
select set_config('request.jwt.claims', '', true);
do $$
begin
  perform tests.assert((select count(*) from public.report_components where id = tests.id('k_component')) = 1,
    'other_company_admin_sees_and_writes_nothing: a Klasik admin removed a Kingdom component');
end $$;

-- case: rococo_admin_reads_a_company
select tests.act_as(tests.id('rococo'));
do $$
begin
  perform tests.assert(
    (select count(*) from public.report_components where company_id = tests.company('kingdom')) = 1,
    'rococo_admin_reads_a_company: a Rococo admin cannot read Kingdom components');
end $$;
reset role;
select set_config('request.jwt.claims', '', true);

-- case: connection_must_match_provider_and_company_is_pinned
select tests.act_as(tests.id('k_admin'));
do $$
begin
  perform tests.assert_raises(
    format(
      $q$insert into public.report_components (company_id, connection_id, provider, title, viz_type, source_ref)
         values (%L, %L, 'quickbooks', 'Sample', 'number', '{"metric":"revenue"}')$q$,
      tests.company('kingdom'), tests.id('k_sheets')
    ),
    '%another company or provider%'
  );
  perform tests.assert_raises(
    format($q$update public.report_components set connection_id = %L where id = %L$q$, tests.id('l_sheets'), tests.id('k_component')),
    '%another company or provider%'
  );
  perform tests.assert_raises(
    format($q$update public.report_components set viz_type = 'gauge' where id = %L$q$, tests.id('k_component')),
    '%report_components_viz_type_check%'
  );
  perform tests.assert_raises(
    format($q$update public.report_components set title = '  ' where id = %L$q$, tests.id('k_component')),
    '%report_components_title_check%'
  );
  perform tests.assert_raises(
    format($q$update public.report_components set source_ref = '"C5"' where id = %L$q$, tests.id('k_component')),
    '%report_components_source_ref_check%'
  );
end $$;
reset role;
select set_config('request.jwt.claims', '', true);
update public.report_components set company_id = tests.company('klasik'), title = 'Sample open jobs' where id = tests.id('k_component');
do $$
begin
  perform tests.assert(
    (select company_id = tests.company('kingdom') from public.report_components where id = tests.id('k_component')),
    'connection_must_match_provider_and_company_is_pinned: a component moved company'
  );
end $$;

-- case: browser_cannot_touch_kept_figures
insert into public.report_component_data (component_id, company_id, payload, fetched_at)
values (tests.id('k_component'), tests.company('klasik'), '{"kind":"number","value":12}', now());
do $$
begin
  perform tests.assert(
    (select company_id = tests.company('kingdom') from public.report_component_data where component_id = tests.id('k_component')),
    'browser_cannot_touch_kept_figures: kept figures did not take their component''s company'
  );
end $$;
select tests.act_as(tests.id('k_admin'));
do $$
begin
  perform tests.assert_raises($q$select count(*) from public.report_component_data$q$, '%permission denied%');
  perform tests.assert_raises(
    format($q$insert into public.report_component_data (component_id, company_id) values (%L, %L)$q$, tests.id('k_component'), tests.company('kingdom')),
    '%permission denied%'
  );
  perform tests.assert_raises($q$delete from public.report_component_data$q$, '%permission denied%');
end $$;

-- case: rename_and_move_keep_figures_repoint_drops_them
update public.report_components set title = 'Sample open jobs, renamed', position = 3, options = '{"format":"number"}'
 where id = tests.id('k_component');
reset role;
select set_config('request.jwt.claims', '', true);
do $$
begin
  perform tests.assert(
    (select count(*) from public.report_component_data where component_id = tests.id('k_component')) = 1,
    'rename_and_move_keep_figures_repoint_drops_them: a rename dropped the kept figures'
  );
  perform tests.assert(
    (select title = 'Sample open jobs, renamed' and position = 3 and updated_by = tests.id('k_admin')
       from public.report_components where id = tests.id('k_component')),
    'rename_and_move_keep_figures_repoint_drops_them: the rename was not saved and stamped'
  );
end $$;
select tests.act_as(tests.id('k_admin'));
update public.report_components
   set source_ref = '{"spreadsheet_id":"sample-spreadsheet-id-0001","sheet_gid":42,"values_range":"D9","labels_range":null}'
 where id = tests.id('k_component');
reset role;
select set_config('request.jwt.claims', '', true);
do $$
begin
  perform tests.assert(
    (select count(*) from public.report_component_data where component_id = tests.id('k_component')) = 0,
    'rename_and_move_keep_figures_repoint_drops_them: figures from the old cell were kept'
  );
end $$;

-- case: configuration_changes_are_audited
do $$
begin
  perform tests.assert(
    (select count(*) from public.audit_events where table_name = 'report_components') >= 2,
    'configuration_changes_are_audited: creating and changing a component left no trail'
  );
end $$;

-- case: a_dashboard_holds_24
insert into public.report_components (company_id, connection_id, provider, title, viz_type, source_ref, position)
select tests.company('kingdom'), tests.id('k_qbo'), 'quickbooks', 'Sample figure ' || n, 'number',
       '{"metric":"revenue","period":"this_year","breakdown":"total"}', n
  from generate_series(1, 23) n;
do $$
begin
  perform tests.assert_raises(
    format(
      $q$insert into public.report_components (company_id, connection_id, provider, title, viz_type, source_ref)
         values (%L, %L, 'quickbooks', 'One too many', 'number', '{"metric":"revenue"}')$q$,
      tests.company('kingdom'), tests.id('k_qbo')
    ),
    '%up to 24 components%'
  );
end $$;

-- case: admin_removes_component_and_connection_removal_cascades
insert into public.report_component_data (component_id, company_id, error_code, error_at)
values (tests.id('k_component'), tests.company('kingdom'), 'rate_limited', now());
select tests.act_as(tests.id('k_admin'));
delete from public.report_components where id = tests.id('k_component');
reset role;
select set_config('request.jwt.claims', '', true);
do $$
begin
  perform tests.assert((select count(*) from public.report_components where id = tests.id('k_component')) = 0,
    'admin_removes_component_and_connection_removal_cascades: an admin could not remove a component');
  perform tests.assert((select count(*) from public.report_component_data) = 0,
    'admin_removes_component_and_connection_removal_cascades: kept figures outlived their component');
end $$;
delete from public.company_connections where id = tests.id('k_qbo');
do $$
begin
  perform tests.assert((select count(*) from public.report_components where company_id = tests.company('kingdom')) = 0,
    'admin_removes_component_and_connection_removal_cascades: components outlived their connection');
end $$;
