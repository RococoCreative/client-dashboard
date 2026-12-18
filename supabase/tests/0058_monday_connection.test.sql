-- 0058_monday_connection.test.sql
-- Proves monday.com is a provider a company can connect and a report component can read (0058),
-- under the rules the other sources already keep: a component's connection must be its own
-- company's and its own provider's, an employee and another company see nothing, a provider the
-- hub does not know is still refused, and monday.com is not a sync source.
--
-- Runs inside one transaction the harness opens and rolls back; never begin or commit here.

select tests.create_person('k_admin', tests.company('kingdom'), 'admin');
select tests.create_person('k_emp', tests.company('kingdom'));
select tests.create_person('l_admin', tests.company('klasik'), 'admin');

with c as (
  insert into public.company_connections (company_id, provider, status)
  values (tests.company('kingdom'), 'monday', 'connected') returning id
)
insert into tests.fixture (name, id) select 'k_monday', id from c;
with c as (
  insert into public.company_connections (company_id, provider, status)
  values (tests.company('kingdom'), 'google_sheets', 'connected') returning id
)
insert into tests.fixture (name, id) select 'k_sheets', id from c;
with c as (
  insert into public.company_connections (company_id, provider, status)
  values (tests.company('klasik'), 'monday', 'connected') returning id
)
insert into tests.fixture (name, id) select 'l_monday', id from c;

-- case: admin_saves_a_monday_component_and_it_round_trips
select tests.act_as(tests.id('k_admin'));
insert into public.report_components (company_id, connection_id, provider, title, viz_type, source_ref, options, position)
values (
  tests.company('kingdom'), tests.id('k_monday'), 'monday', 'Sample pipeline value', 'number',
  '{"board_id":"1234567890","combine":"sum","column_id":"numbers_sample","group_id":null,"split":"none","split_column_id":null}',
  '{"format":"currency"}', 0
);
reset role;
select set_config('request.jwt.claims', '', true);
do $$
begin
  perform tests.assert(
    (select provider = 'monday' and connection_id = tests.id('k_monday') and company_id = tests.company('kingdom')
            and source_ref = '{"board_id":"1234567890","combine":"sum","column_id":"numbers_sample","group_id":null,"split":"none","split_column_id":null}'::jsonb
       from public.report_components where title = 'Sample pipeline value'),
    'admin_saves_a_monday_component_and_it_round_trips: the saved component is not what was sent'
  );
end $$;

-- case: a_monday_component_needs_its_own_companys_monday_connection
select tests.act_as(tests.id('k_admin'));
do $$
declare
  bad uuid;
begin
  -- Another company's monday.com connection, then this company's connection to another tool.
  foreach bad in array array[tests.id('l_monday'), tests.id('k_sheets')] loop
    begin
      insert into public.report_components (company_id, connection_id, provider, title, viz_type, source_ref, options, position)
      values (tests.company('kingdom'), bad, 'monday', 'Sample refused', 'number',
              '{"board_id":"1234567890","combine":"count","column_id":null,"group_id":null,"split":"none","split_column_id":null}', '{}', 1);
      raise exception 'a_monday_component_needs_its_own_companys_monday_connection: connection % was accepted', bad;
    exception when raise_exception then
      if sqlerrm like 'a_monday_component_needs%' then raise; end if;
    end;
  end loop;
end $$;
reset role;
select set_config('request.jwt.claims', '', true);

-- case: employee_and_other_company_see_nothing
select tests.act_as(tests.id('k_emp'));
do $$
begin
  perform tests.assert((select count(*) = 0 from public.report_components), 'employee_and_other_company_see_nothing: an employee read a component');
end $$;
reset role;
select set_config('request.jwt.claims', '', true);
select tests.act_as(tests.id('l_admin'));
do $$
begin
  perform tests.assert((select count(*) = 0 from public.report_components), 'employee_and_other_company_see_nothing: another company read a component');
  perform tests.assert(
    (select count(*) = 1 from public.company_connections where provider = 'monday'),
    'employee_and_other_company_see_nothing: another company''s monday.com connection was visible'
  );
end $$;
reset role;
select set_config('request.jwt.claims', '', true);

-- case: unknown_providers_are_still_refused
do $$
begin
  begin
    insert into public.company_connections (company_id, provider, status) values (tests.company('rba'), 'sample_tool', 'not_connected');
    raise exception 'unknown_providers_are_still_refused: an unknown connection provider was saved';
  exception when check_violation then
    null;
  end;
  begin
    insert into public.report_components (company_id, connection_id, provider, title, viz_type, source_ref, options, position)
    values (tests.company('kingdom'), tests.id('k_monday'), 'gohighlevel', 'Sample refused', 'number', '{}', '{}', 2);
    raise exception 'unknown_providers_are_still_refused: a provider that is not a report source was saved' using errcode = 'TS001';
  exception
    -- Refused either by the provider check or, first, by the guard that matches it to the connection.
    when check_violation then null;
    when raise_exception then null;
  end;
end $$;

-- case: monday_is_not_a_sync_source
do $$
begin
  perform tests.assert(
    (select pg_get_constraintdef(oid) not like '%monday%' from pg_constraint where conname = 'sync_sources_provider_check'),
    'monday_is_not_a_sync_source: the sync source list names monday'
  );
end $$;
