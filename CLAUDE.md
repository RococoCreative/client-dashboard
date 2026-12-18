# CLAUDE.md, Company Hub

This file is the standing guardrails. Obey them on every turn.

## What this is

Company Hub is the operational hub Rococo Creative runs for its construction clients:
one web app, one Supabase project, three companies (Klasik, RBA, Kingdom) each with its
own branding, people, and review process, walled off from each other at the database
level. Admins (owners and managers) get the whole hub for their company: Goal Setting and
Review (GSR), People, the SOP library, the resource library, financial snapshots, the
marketing tracker. Employees get their own GSR data plus the two libraries. Rococo admins
(the people on the Rococo admin list, managed from Rococo Permissions, with a confirmed email;
0051) sign in to the portfolio,
Rococo-branded, with no company active, and step into a company for the session; nothing
about the chosen company is persisted. Vite + React 19 + TypeScript, Tailwind v4, Supabase (auth, db,
storage), deployed on Vercel.

Read order for context: this file, then README.md, then supabase/migrations/ (the schema
is the domain model), then src/lib/gsr/scoring.ts (the ported Klasik scoring engine), src/lib/gsr/goals.ts
(the Goal Setting Review rules: progress, the order goals are read in, hit or miss, carry forward), and src/lib/gsr/deliverables.ts
(the two-points-a-task rule behind the deliverables module).

## Hard rules

1. **Theme tokens only.** Every color, font, radius, and shadow comes from the semantic
   tokens in the `@theme inline` block in `src/index.css`, which resolve to the `--t-*`
   variables each tenant theme sets under `[data-theme="..."]`. Never hardcode a hex in a
   component; never reference a tenant palette directly. A new tenant is a new theme block
   plus a `theme_key`, nothing else.
2. **The app must render with no backend.** `src/services/supabase.ts` exports a nullable
   client plus `isSupabaseConfigured`; missing env vars mean a setup notice, not a crash.
   This is what keeps the test suite hermetic. Never add a test or feature that needs the
   network in CI.
3. **Services throw, callers message.** Modules in `src/services/` are plain async
   functions that throw on error; pages catch and render a friendly line (`lib/errors.ts`).
   No data libraries (react-query, SWR) and no global stores beyond `HubContext`.
4. **The company wall is RLS, never UI.** Every policy resolves through the helpers in the
   `private` schema (`auth_company_id()`, `is_company_member(cid)`, `can_manage_company(cid)`),
   which PostgREST never exposes; the only public functions are the two login lookups. Child rows
   inherit `company_id` from their parent by trigger; guard triggers stop self-elevation.
   An outside page is framed only from a host on the trusted list (`EMBED_HOSTS` in `src/lib/links.ts`,
   the `frame-src` policy in `vercel.json` and the check in 0057, held together by a test), and the hub
   stores the link, never what the page shows.
   Pages always pass `company_id` explicitly (a Rococo admin acts on a chosen company) and
   query by it rather than fetching widely and filtering in the UI.
   Any page that loads a record by an id from the URL calls `assertInCompany()` on what comes
   back: a Rococo admin can read all three companies and the sidebar switcher changes company
   without navigating, so a stale id otherwise keeps another tenant's record on screen, live.
   Never write a feature that assumes it can see across companies unless it is Rococo-gated.
   Private means private in the database, too: a yearly or BHAG goal's action steps live in
   `goal_private` and its notes in `goal_notes`, which only the owner reads (0021), and a trigger
   keeps them off the goals row admins read. Never put a person's private content on a row
   someone else can read and hide it in the UI.
5. **A profile is a person, not an account.** `profiles.id` is the person and is stable
   forever; `profiles.user_id` is null until they first sign in. Never assume a profile has an
   account, and find the signed-in person with `private.auth_profile_id()`, never by comparing
   a person to `auth.uid()`. Only `handle_new_user` ever sets `user_id`, and signing in claims
   the existing profile.
   **An account is never a precondition for being set up.** A company builds its whole roster,
   its review cycles, goals, KPIs and compensation before a single person has signed in, which
   is precisely the state every new company starts in. So no feature filters people by whether
   they have an account: `hasAccount()` marks a row ("not signed in yet"), it never removes one.
   Everything attaches to `profiles.id`, so it is all waiting for them the moment they arrive.
   Deleting a person who has signed in deletes their history and their sign-in, and their address
   can only return through a new invitation (0049).
6. **Sign-in is magic link, gated server-side.** The login screen may create users
   (`shouldCreateUser: true`) only because the "Before User Created" hook in
   `0002_signup_gate.sql` admits company domains, pending invitations, and addresses on the
   Rococo admin list (0051) and rejects everyone else. Rococo admin is never granted by email
   domain alone. The app-side domain lookup is UX, not security. No service-role
   key anywhere in the app or in Vercel; an invitation is a row, and its email goes out through
   the `notify` function, with the link kept as a fallback the admin can copy.
   The same posture covers outside systems: a company connects its own GoHighLevel or
   QuickBooks account through the app's own OAuth flow in the `connections` Edge Function
   (`supabase/functions/connections`), never through anything of Rococo's. Provider tokens
   and account ids live in `connection_tokens`, which only that function reads, sealed with
   `TOKEN_ENCRYPTION_KEY` (AES-256-GCM, `_shared/tokenCrypto.ts`); the browser sees status rows
   and never calls a provider. A connection finishes only when the admin who started it
   confirms it in the hub (0052, `connection_pending`). Where a provider asks for a proof key
   (monday.com), it is worked out from the sign-in's own nonce and the state secret
   (`_shared/pkce.ts`) and never stored. A custom report component (0056,
   `report_components`) is read the same way: the function only ever reads its figures, never writes (GET, or for monday.com one of the
   fixed queries in `_shared/reports/monday.ts`, with read scopes alone), for the
   components the caller's own JWT can read, through one `ReportAdapter` per source
   (`_shared/reports`); a failed read is a code from a fixed list, never a provider's words, and
   kept figures (`report_component_data`) have no grant to the browser. The `notify` Edge Function (`supabase/functions/notify`) sends the
   task assignment email and the invitation email through Resend and is the only place the Resend
   key lives; its secrets are `RESEND_API_KEY`, `TASKS_FROM_EMAIL` and `APP_URL`, and every link it
   sends starts from `APP_URL` alone, never from anything the caller sends.
7. **Scoring math lives in one place.** `src/lib/gsr/scoring.ts` is pure, tested, and the
   only implementation of review scoring: pillar weights, rating and deliverable line items, the
   unscored-is-zero rule and its one exception, a Monthly GSRs pillar with no locked month, which
   sits out of that review while the other pillars carry its weight (`pillarLeftOut`).
   `src/lib/gsr/deliverables.ts` is the same deal for the deliverables
   module: two points a task, so a Hit on every task lands exactly on target. `src/lib/gsr/goals.ts`
   is the same deal for a Monthly GSRs pillar (`gsr_goals`): a month adds up the completion of all
   its goals, up to 100 for each mandatory GSR (the focus topic's GSR first, then role and
   professional, never personal), so stretch goals only ever add. Never duplicate any of them in
   SQL or in a component.
   A completed review is scored with the pillars it was signed off with (`pillarsForReview`;
   `reviews.pillar_snapshot`, 0022). Every screen that puts a number on a review goes through it.
   Careful with the word "deliverable": it names a `gsr_pillars.scoring_type`, where a review
   line item carries a target and an actual, and it names the standing module a person is
   measured on for the year (category, heading, tasks). They are different things.
   A person is measured on two modules that stay separate: **personal KPIs**, which are numeric
   (target, current, hit), and **deliverables**, which are a heading rated by the tasks under it.
   A pillar with `scoring_type = 'deliverables_module'` is scored from the deliverables module,
   but only at sign-off: the app writes the module's target and actual as one review line item
   on Mark complete, so re-rating a task mid-review never moves the review.
   **Ratings live on the person, not in the review.** `impact_scores` is the working copy, one
   row per person per criterion, set and trued up on the profile by an admin. An open review reads
   it live (`scoreInputsForReview`); Mark complete freezes it into that review's `review_scores`
   rows in the database (`freeze_review_ratings`, 0017), and a completed review scores from its
   frozen rows only. A review has no score of record until it is complete: `reviewHistory` and
   every list read "-" for an open review. Never write a rating from the review page.
   A month's GSR score is locked in by an admin marking the month complete: the app writes
   `reviews.gsr_score` from `scoreMonth`, only an admin can write it, and a locked month's goals and
   notes are frozen until the review is reopened (0023). Only locked months reach a scored review;
   an open month is shown, never applied. That is a company on periods.
   A company whose `gsr_mode` is `'on_demand'` (0047) has no GSR months. A GSR on demand is a
   `reviews` row with no cycle, and its goals point at it through `goals.review_id`. Anyone who leads
   the person, or an admin who manages them, marks it done, writing `gsr_score` from `scoreMonth`
   over its own goals, and reopens it; nobody marks their own GSR done or reopens it, whatever their
   role, and the database holds that, not only the screen. An admin who manages the person, or anyone
   who leads them, deletes it, open or done; nobody deletes their own once it is done. Who marked it done is stamped by the database as the
   signed-in writer, never taken from what the app sends. It counts on the day it was marked done
   (`done_on`, the company's date, stamped by the database); an open one is shown, never counted. A
   scored review's Monthly GSRs pillar reads those done inside its period (`scoreGsrsInPeriod`) and
   signs off the same one line item. `src/lib/gsr/onDemand.ts` is the only place its window figures,
   its due rule and that period score live.
8. **Migrations are append-only once applied.** Numbered idempotent SQL in
   `supabase/migrations/`, applied by pasting into the Supabase SQL editor. Never edit an
   applied migration; write the next number. Keep `src/types/database.ts` in step.
9. **SOP history is immutable.** Saving an edit appends a `sop_versions` row; versions are
   never edited or renumbered, and the database refuses a signed-in change to one (0053).
   Restoring an old version saves its text again as the newest. A version's text, its author and
   an SOP's "last updated by" are stamped by the database, never sent by the app. Every SOP body
   goes through the one editor schema (`src/lib/sops/schema.ts`), whether typed, pasted or
   imported. Pictures and video are links, never stored in the hub. A sign-off is the person's own,
   a record on them read by the 0038 rule (0054: the person, their managers up the chain, the admins
   over them), and closes their open tasks on that SOP in the database; an import is read in the browser and never sent anywhere to be read. Files live in
   the private `hub-files` bucket under `{company_id}/...` and are read through signed URLs only.
10. **Copy voice.** Calm, plain, confident. No em dashes anywhere in copy. No AI model
   identifiers in code, comments, or client-facing text (standard tooling attribution
   trailers in commit messages are fine). Client-facing copy is industry neutral unless a
   company's own configuration says otherwise.
   Client screens never name Rococo. Anything a company's own people can see inside their hub
   reads as their own tool: a Rococo admin on the roster appears as an admin by name, a line that
   points them for help says "your hub administrator", and only a line gated to a Rococo admin
   viewer may say Rococo. The sign-in screen's "Company Hub by Rococo Creative" credit is the one
   exception.
11. **File style.** Every file opens with a comment saying why it exists. Components are
    PascalCase files with `export default function Name()`; private sub-components sit
    above the default export; no barrel files. Shared primitives (`components/ui/*`) are the
    only way to style controls; `BlurInput` is the pattern for save-on-blur fields.
12. **A company's shape is its data, never a branch in code.** The three companies share one
    codebase and one schema; what differs between them is rows. Never branch on a company name,
    slug, or theme key to change behavior, and never let one company's setup reach another's
    screen. When a company needs a different shape, the difference becomes a column, a row, or a
    setting every company carries, with the behavior the others have today as its default.
    Configured per company already: theme, time zone, pillars, criteria and weights, cycles and
    cadence, who is in each cycle (`cycle_omissions`, 0034: everyone active unless an admin omits them),
    deliverable categories, people and roles, job roles (with the dashboard modules and the
    role goals each one carries), KPIs, a person's own financial figures, compensation, goals,
    how many goals a month requires (on a Monthly GSRs pillar, if the company scores its GSRs at
    all), SOPs and their categories and tags, resources, financial snapshots, marketing, email domains, connections to outside
    systems, and the GSR format (`gsr_mode`, 0047: by month or on demand, changed only by hand in
    the database, never from a screen or by a signed-in account).
    Shared in code, so a change to any of it changes all three: the deliverable rule (two points a
    task) and its four-step scale, the pillar weighting math, who a cycle covers (`cycleRoster`,
    the one roster every count and score of a cycle reads), what a monthly cycle shows, which
    section a cadence belongs to (`sectionOf`), the order a month's goals are read in (`rankGoals`:
    the focus topic's GSR, role, professional, personal), how a scored month adds up
    (`requiredAndStretch`, `monthTotal`, `scoreMonth`), the window figures a GSR on demand is
    counted by (`windowFigures`, `figuresByPerson`), the due rule (`dueFor`), the module set on a
    person page and a review, and
    `SUGGESTED_CATEGORIES`. Changing one of those
    for one company means making it configurable first, not editing the shared value.
13. **Design execution is quiet.** Hairline borders, dense rhythm, skeleton loading, 150ms
    motion, the tenant's accent as punctuation. It should feel like a command center, not a
    marketing site.

## Verification gates

Every substantive change: `npm run lint`, `npx vitest run`, and `npm run build`
(type-checked) must pass before commit. CI runs the same three gates with no network. Page tests render against the
mocked data layer in `src/test/mocks/` (one module per service, same exports); when a
service gains a function, the mock gains it too. `npm run demo` runs the app on the same
mocks for a visual check of any screen without a Supabase project.

## Deploy

Vercel (framework: vite), SPA fallback in `vercel.json`. Supabase Auth needs the production
domain as Site URL plus localhost and preview-domain redirect URLs for magic links, and the
signup hook enabled before sign-ups are turned on (see README).
