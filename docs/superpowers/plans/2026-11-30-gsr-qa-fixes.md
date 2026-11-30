# GSR QA Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the 2026-11-27 GSR audit's bugs so every score is computed once, stored right, read the same everywhere, reaches the profile, and cannot change behind a lock.

**Architecture:** Bug fixes on the existing structure. One new migration (0055) for database rules, one shared rounding helper in the engine, re-reads before every write that freezes a figure, and screen fixes that read the frozen figure once a record is signed off.

**Tech Stack:** Vite, React 19, TypeScript, Tailwind v4, Supabase (Postgres 17 live; local harness PostgreSQL 16 via `npm run test:sql`), Vitest + Testing Library, Playwright for the demo.

**Spec:** `docs/superpowers/specs/2026-11-30-gsr-qa-fixes-design.md`

## Global Constraints

- CLAUDE.md hard rules bind every task: rule 7 (scoring math only in `src/lib/gsr/*`), rule 8 (never edit an applied migration; next is 0055; keep `src/types/database.ts` in step), rule 12 (no branch on a company), rule 3 (services throw, callers message), rule 10 (no em dashes, no AI model names), rule 11 (why-comment opening every file).
- No change to how a month adds up (`requiredAndStretch`, `monthTotal`, the cap) and no change to any stored score except the one approved repair.
- Every mock in `src/test/mocks/` keeps the service's exports (`parity.test.ts`).
- Gates before every commit: `npm run lint`, `npx vitest run`, `npm run build`; SQL changes also `npm run test:sql`.
- Never put client personal data (names, emails, goal text) in the repo, tests or commit messages.

## Review Focus

- A month locked at a score ending in .5 stores the rounded-up figure (Task 2 test).
- Two admins: one locks or reopens a month while the other's sign-off dialog is open; the sign-off writes the fresh figure (Task 3 test).
- An employee edits a goal while their manager's Mark done dialog is open; the stored score matches the frozen goals (Task 3 test).
- An RBA person with done GSRs and no scored review: their Overview shows the GSR score (Task 4 test).
- A goal write sent with a forged `employee_id` into a locked month is refused (Task 1 SQL test).

---

### Task 1: Database rules (0055) and the Klasik repair script

**Files:**
- Create: `supabase/migrations/0055_gsr_integrity.sql`, `supabase/tests/0055_gsr_integrity.test.sql`
- Modify: `src/types/database.ts` (`Review.cycle_id: string | null`; `Goal.progress_notes: string | null`, marked deprecated), README "What is applied live" (0055 pending, next free 0056)
- Create (NOT in the repo): `/tmp/claude-0/-home-user-client-dashboard/472f2921-13aa-5787-85d4-d35848ce7bf0/scratchpad/qa/klasik-q3-repair.sql`

**Interfaces:** Produces only database behavior; no TS signatures change beyond the two type fixes.

- [ ] **Step 1: Write failing SQL tests** in `0055_gsr_integrity.test.sql`, in the style of the existing tests under `supabase/tests/`:
  - forged `employee_id` on UPDATE cannot change a locked month's goal progress, cannot move a goal out of a locked month, cannot edit an omitted person's goal (as employee and as their leader);
  - an admin INSERT of a cycle review with `status='complete'` freezes the person's ratings (or is refused; pick one and test it);
  - marking a GSR month complete and marking a GSR on demand done freeze NO ratings (`review_scores` with a criterion stay empty for them); a scored review still freezes them;
  - an outsider's goal insert into another company's locked or omitted month gets the RLS refusal wording, not "locked in" / "not part of";
  - Rococo changing a cycle's `company_id` is refused (pinned);
  - a signed-in caller cannot change `employee_id` or `cycle_id` on an open cycle review;
  - an admin cannot change `cadence`, `period_start` or `period_end` on a cycle holding a complete review;
  - a `review_scores` row naming another company's pillar or criterion is refused;
  - the `hub.freezing_review` escape only works inside a trigger (`pg_trigger_depth() > 1`).
- [ ] **Step 2: Run** `npm run test:sql`; expect the new file to FAIL.
- [ ] **Step 3: Write 0055.** Idempotent; redefine each function from its LATEST body (guard_goal_frozen and guard_goal_note_frozen from 0049; guard_signed_off_scores and freeze_review_ratings from 0039; guard_single_line_item from 0039; reviews_freeze_ratings trigger from 0017; guard_review_cycle_period from 0049; review cycle and review guards per the spec). C1 fix: the lock and omission checks test `employee_id in (v_whose, v_was)`, as the on-demand branch already does. Header comment says what each part fixes and that it is pasted after 0054. Then run the harness, expect PASS, including every older test file and the re-apply pass.
- [ ] **Step 4: The Klasik repair script** (scratchpad only). Klasik's Q3 review signed off before the deliverables line item existed must be scored on the two rating pillars it was signed off with: remove the `deliverables_module` entry from that one review's `pillar_snapshot`. `reviews_snapshot_pillars` (0022) puts the old snapshot back on any update of a complete review, so the script disables that one trigger inside a transaction (`begin; alter table public.reviews disable trigger reviews_snapshot_pillars; update ...; alter table public.reviews enable trigger reviews_snapshot_pillars; commit;`), targets the review by id `055e2564-28aa-4c29-be1b-cbe10a52ab1e` AND a guard that its snapshot holds a `deliverables_module` entry and it is complete, and ends with a SELECT showing the new snapshot. Prove it on the harness against a review shaped the same way (complete, three-pillar snapshot, no module line item): `computeReviewScore` reads the two rating pillars afterwards. Do not run it live.
- [ ] **Step 5: Commit** "Close the month-lock bypass and harden GSR guards (0055)".

### Task 2: Engine: exact rounding, one scoreOfRecord, zero weight, company time

**Files:**
- Modify: `src/lib/gsr/scoring.ts`, `goals.ts`, `deliverables.ts`, `cycles.ts`, and tests beside them
- Modify: `src/components/home/AdminHome.tsx:153`, `src/pages/gsr/CyclesPage.tsx:314`, `src/pages/rococo/PortfolioPage.tsx:115`; `src/pages/gsr/ReviewPage.tsx` (zero-weight wording ~903); the callers of the "today" functions listed below

**Interfaces:**
- Produces: `export function roundScore(x: number): number` in `scoring.ts` (exact on halves: `roundScore(56.49999999999999) === 57` for 113/200; implement as `Math.round(Number(x.toPrecision(12)))` or equivalent, and use it for `scoreMonth`, `lineItemPercent`, the overall, `averageScore`, `scoreDeliverable().percent`).
- Produces: `computeReviewScore(...).overall` is `null` when the applied weight total is 0.
- Produces: `cycleSettled`, `goalSettled`, `activeCycles`, `cyclesInPlay`, `gsrCycleInPlay`, `scoredCycleInPlay` take a `today: string` (company date, `YYYY-MM-DD`) the caller passes from `companyToday(company.time_zone)` (use the existing helper; find it with grep).

- [ ] **Step 1: Failing tests:** `scoreMonth([{progress:60},{progress:53}], 2) === 57`; required-2 totals 29, 57, 113, 115 give 15, 29, 57, 58; `lineItemPercent` 113/200 is 57; ratings [10,10,2,1] on scale 10 average to 58; `scoreDeliverable` 20 tasks summing 23 is 58; zero total weight gives `overall: null`; `cycleSettled` at company date `2026-11-30` for a cycle ending `2026-11-30` is false whatever the device clock; the three pages' team scores never count a locked month (feed one in and assert it is ignored).
- [ ] **Step 2: Run** `npx vitest run src/lib/gsr` and the page tests touched; expect FAIL.
- [ ] **Step 3: Implement** as in Interfaces; replace the three inline copies with `scoreOfRecord(r, cycleOf(r), pillars, own)?.overall ?? null`; reword the zero-weight line on ReviewPage to say no pillar carries weight, so there is no score.
- [ ] **Step 4: Run** all gates; expect PASS.
- [ ] **Step 5: Commit** "Round scores exactly and keep one score-of-record rule".

### Task 3: Fresh figures at sign-off, lock and mark done; signed-off reads frozen

**Files:**
- Modify: `src/pages/gsr/ReviewPage.tsx` (~364, ~607-623, ~637-672, ~742, ~887, ~911-914, ~144/382), `src/components/gsr/onDemand/MarkGsrDone.tsx` (~58-87), `src/lib/gsr/onDemand.ts` (~144), `src/components/people/person/PersonReviews.tsx` (~46-47, ~159-160), `src/components/home/EmployeeHome.tsx` (~123-125, ~278-282), `src/components/gsr/GsrQuarterLine.tsx`, `src/components/gsr/onDemand/GsrPeriodLine.tsx`, `src/pages/gsr/CyclePage.tsx` (~521)

**Interfaces:** Consumes Task 2's rounding. Produces no new shared signatures beyond what the fix needs; any new rule (e.g. "can this open GSR still count in this period") lives in `src/lib/gsr/onDemand.ts` with a test.

- [ ] **Step 1: Failing tests:**
  - periods sign-off: with the review page loaded, a month is locked elsewhere (mock store changed after render); Mark complete writes the line item from the fresh months and shows the confirm again if the figure moved;
  - lock a month and Mark GSR done: a goal's progress changes after the dialog opens; confirming re-reads, shows the new score in the dialog, and only the confirmed fresh score is written;
  - Reviews tab and employee Home: once the person's review in the in-play cycle is complete, the GSR line shows the signed-off line item's figure (not a live tally, not "-");
  - a scored review on demand lists an open GSR only if it can still count (today within the review period); a complete review lists none as "Not counted yet";
  - an open review's ring is titled "Score so far"; a month complete with no stored score does not read "Not locked in yet".
- [ ] **Step 2: Run** the touched tests; expect FAIL.
- [ ] **Step 3: Implement.** Re-reads use the same services the page loads with (`listEmployeeReviews`, `listGoals`, `listCycleOmissions`, and the on-demand GSR reads already used at ReviewPage ~637-648) and the shared functions (`scoreGsrMonths`, `scoreGsrsInPeriod`, `scoreMonth`); a failed re-read shows the friendly error and writes nothing.
- [ ] **Step 4: Run** all gates; expect PASS.
- [ ] **Step 5: Commit** "Freeze the figure that is on screen and read signed-off reviews from their record".

### Task 4: Scores on the profile, attribution, counts and honest screens

**Files:**
- Modify: `src/components/people/person/PersonOverview.tsx` (~48-50, ~97-98), `src/pages/gsr/GsrPage.tsx` (~177, ~258), `src/components/gsr/onDemand/GsrList.tsx` (~18), `src/pages/gsr/ReviewPage.tsx` (~96-99 reviewerFallback: move to one shared helper), `src/pages/gsr/ScorecardsPage.tsx` (~172, ~175, ~237), `src/pages/gsr/CyclePage.tsx` (~431), `src/components/gsr/onDemand/PersonGsrs.tsx` (~42), `src/components/gsr/onDemand/LastGsrPanel.tsx` (~217)

**Interfaces:**
- Produces: one shared helper for "who marked this done / signed this off" (name, or "Rococo" for a Rococo admin, or the reviewer fallback), in `src/lib/` (not a component file), used by GsrPage, GsrList and ReviewPage.
- Produces: a pure function in `src/lib/gsr/history.ts` returning a person's latest GSR score of record `{ score: number; reviewId: string; label: string; on: string } | null` from their reviews and cycles (a locked month: complete month review with `gsr_score`; a GSR on demand: `cycle_id` null, complete, with `gsr_score`), newest by `done_on` or the month's period end.

- [ ] **Step 1: Investigate first** (superpowers:systematic-debugging): run the demo (`npm run demo`, port 4173, `?persona=admin&company=rba&gsr=on_demand&load=dense` and `company=klasik`) and list, per persona, where a person's scores appear on their profile (Overview, GSR and goals, Reviews, Scorecard) and where a score of record exists but does not show. Write the findings into the report before coding; anything beyond this task's list goes in the report as a concern, not into the code.
- [ ] **Step 2: Failing tests:** Overview shows "Latest GSR" with the score and a link to that GSR or month for an RBA person with done GSRs and no scored review, and for a Klasik person with a locked month; the Overview average's count is the scored reviews only; a GSR marked done by a Rococo admin reads "Marked done by Rococo" on the GSR page and in the GSR list, to an owner and an admin; Scorecards shows an error line when either read fails, and "-" (never "0/N") while loading; the cycle hint's not-started count equals the table's Not started badges; no "New GSR" on an inactive person's tab; an owner with nobody above them is told Rococo closes their GSRs; while the Last GSR panel marks done, the header's Mark done, Reopen and Delete are disabled, and the reverse.
- [ ] **Step 3: Run** the touched tests; expect FAIL.
- [ ] **Step 4: Implement**, then visual check on the demo at 1440 and 390 (Overview of an RBA and a Klasik person, a Rococo-marked GSR, Scorecards); screenshots to the SDD workspace.
- [ ] **Step 5: Run** all gates; expect PASS.
- [ ] **Step 6: Commit** "Put every score of record on the profile and credit it rightly".

### Task 5: Mocks that refuse what the database refuses; demo scores that add up

**Files:**
- Modify: `src/test/mocks/gsr.ts` (~182-191, ~196, ~206, ~277-290, ~296, ~353), `src/test/onDemandDemo.ts`, and any test that relied on the laxer mocks

**Interfaces:** Mock exports unchanged (`parity.test.ts`). Behavior: goal writes into a locked or complete month, a closed cycle, or for an omitted person are refused with the database's wording; `listGoalNotes` and `listGoalPrivate` return rows only to the goal's owner; `updateReview` refuses status/score/feedback writes the database would refuse for the acting persona (use `src/test/actingPerson.ts`); `ensureReview` refuses starting someone else's month unless an admin or their leader. Demo GSR stored scores equal `scoreMonth` of their goals.

- [ ] **Step 1: Failing tests** in a new `src/test/mocks/gsr.rules.test.ts`, one per refusal and per privacy read.
- [ ] **Step 2: Run**; expect FAIL.
- [ ] **Step 3: Implement**; then run the full suite and fix every test that only passed on the laxer mocks by making the TEST act as the right persona, never by loosening the mock. Report each such test and what it now asserts.
- [ ] **Step 4: Run** all gates; expect PASS.
- [ ] **Step 5: Commit** "Make the GSR mocks hold the database's rules".
