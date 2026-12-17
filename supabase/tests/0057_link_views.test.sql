-- 0057_link_views.test.sql
-- Proves the view rules on links (0057): a link may belong to Airtable or Looker Studio, an embed
-- link on a trusted host is kept, and one anywhere else is refused, including a host that only
-- starts or ends like a trusted one.
--
-- Runs inside one transaction the harness opens and rolls back; never begin or commit here.

select tests.create_person('k_admin', tests.company('kingdom'), 'admin');

-- case: trusted_embed_hosts_are_kept
select tests.act_as(tests.id('k_admin'));
insert into public.external_links (company_id, nav_group, label, url, provider, embed_url, embed_is_public, audience, sort_order)
values
  (tests.company('kingdom'), 'sales_finance', 'Sample sheet', 'https://docs.google.com/spreadsheets/d/sample/edit', 'google_sheets', 'https://docs.google.com/spreadsheets/d/sample/preview', true, 'admins', 1),
  (tests.company('kingdom'), 'sales_finance', 'Sample base', 'https://airtable.com/appSample/shrSample', 'airtable', 'https://airtable.com/embed/appSample/shrSample', true, 'admins', 2),
  (tests.company('kingdom'), 'sales_finance', 'Sample board', 'https://view.monday.com/123-sample', 'monday', 'https://view.monday.com/embed/123-sample', true, 'admins', 3),
  (tests.company('kingdom'), 'sales_finance', 'Sample report', 'https://lookerstudio.google.com/reporting/sample', 'looker_studio', 'https://lookerstudio.google.com/embed/reporting/sample', true, 'admins', 4);
reset role;
select set_config('request.jwt.claims', '', true);
do $$
begin
  perform tests.assert(
    (select count(*) = 4 from public.external_links where company_id = tests.company('kingdom') and embed_is_public),
    'trusted_embed_hosts_are_kept: the four trusted views were not all saved'
  );
end $$;

-- case: other_embed_hosts_are_refused
select tests.act_as(tests.id('k_admin'));
do $$
declare
  bad text;
begin
  foreach bad in array array[
    'https://example.com/embed/sample',
    'https://docs.google.com.example.com/spreadsheets/d/sample/preview',
    'https://evil-airtable.com/embed/sample',
    'https://view.monday.com@example.com/embed/sample',
    'https://view.monday.com:8443/embed/sample'
  ] loop
    begin
      insert into public.external_links (company_id, nav_group, label, url, provider, embed_url, embed_is_public, audience, sort_order)
      values (tests.company('kingdom'), 'sales_finance', 'Sample refused', 'https://example.com/sample', 'other', bad, true, 'admins', 9);
      raise exception 'other_embed_hosts_are_refused: % was saved', bad;
    exception when check_violation then
      null;
    end;
  end loop;
end $$;
reset role;
select set_config('request.jwt.claims', '', true);
