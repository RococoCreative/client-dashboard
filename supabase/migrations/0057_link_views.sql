-- 0057_link_views.sql
-- Views: a link to an outside tool (0031) shown as a card that opens the page inside the hub.
-- Paste after 0056; idempotent.
--
-- Why: the Sales & Finance page now carries a company's own dashboard and, under it, cards for the
-- outside pages the company keeps beside it: a spreadsheet, a board, a report. A card is an
-- external_links row and nothing new is stored. Two things change so that a framed page can only
-- ever come from a tool the hub trusts:
--
--   1. A link's tool may also be Airtable or Looker Studio.
--   2. An embed link must sit on one of the trusted hosts. The same list is the frame policy the
--      app is served with (vercel.json) and the list the app checks a pasted link against
--      (src/lib/links.ts, EMBED_HOSTS); links.test.ts holds the three together. No saved link
--      breaks this today.

alter table public.external_links drop constraint if exists external_links_provider_check;
alter table public.external_links add constraint external_links_provider_check
  check (provider in ('monday', 'quickbooks', 'google_sheets', 'airtable', 'looker_studio', 'other'));

alter table public.external_links drop constraint if exists external_links_embed_host_check;
alter table public.external_links add constraint external_links_embed_host_check
  check (embed_url is null or embed_url ~ '^https://(docs\.google\.com|airtable\.com|view\.monday\.com|lookerstudio\.google\.com)/');
