-- 0058_monday_connection.sql
-- monday.com as a connection a company makes, and as a source a report component reads.
-- Paste after 0057; idempotent.
--
-- Why: a company keeps figures on its own monday.com boards (a sales board with a value column,
-- say) and wants them on its dashboard beside its spreadsheet and its books. The company's admin
-- signs in to monday.com from Settings, read-only, exactly as for the other tools: the tokens are
-- sealed in connection_tokens, which only the connections function reads, and a component is still
-- a report_components row whose connection must be its own company's and its own provider's (the
-- 0056 guard, unchanged). Two lists learn the new name and nothing else changes:
--
--   1. company_connections.provider may be 'monday'.
--   2. report_components.provider may be 'monday'.
--
-- sync_sources is left alone: monday.com is read for dashboard components, not synced into rows.
-- The lists must agree with PROVIDER_KEYS (supabase/functions/_shared/providers.ts) and
-- REPORT_PROVIDERS (supabase/functions/_shared/reports/types.ts); src/lib/sync/providers.test.ts
-- holds them together.

alter table public.company_connections drop constraint if exists company_connections_provider_check;
alter table public.company_connections add constraint company_connections_provider_check
  check (provider in ('gohighlevel', 'quickbooks', 'google_sheets', 'monday'));

alter table public.report_components drop constraint if exists report_components_provider_check;
alter table public.report_components add constraint report_components_provider_check
  check (provider in ('google_sheets', 'quickbooks', 'monday'));
