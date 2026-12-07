# GSR QA fixes

Short design, from the 2026-11-27 GSR audit (four read-only checks: scoring engine, screens and
module links, database rules, live data). Owner direction 2026-11-30: "start with the bugs, scores
not linking to profiles, etc. then we'll re-assess". The GSR shape question (role goals pulled in,
profile goals as context, blanks for the period, how the score adds up) is a separate design and is
NOT part of this work.

## Intent

All three companies run reviews on the hub now (Klasik and Kingdom by month, RBA on demand). Every
score must be computed once, stored right, read the same on every screen, show on the person's
profile, and be impossible to change behind a lock. Fix the audit's bugs without changing how a GSR
is built or how a month adds up.

## Goals

- **Database (0055):** a locked month's goals and an omitted person's goals cannot be changed by any
  request, including one that sends a different `employee_id`; a review inserted already complete
  freezes ratings like one marked complete; ratings are frozen only into scored reviews (`kind =
  'review'` cycles), never into GSR months or GSRs on demand; plus the hardening items (freeze guards
  answer outsiders with the RLS wording; a cycle's `company_id` is pinned and its reviews' derived
  company follows; an open cycle review's person and cycle cannot be re-pointed by a signed-in caller;
  a cycle's cadence and dates cannot change once it holds a complete review; a line item names only its
  own company's pillar and criterion; the freeze escape hatch is tied to trigger depth).
  `src/types/database.ts`: `Review.cycle_id` is `string | null`; `Goal.progress_notes` added.
- **Rounding:** every score rounds through one shared helper that is exact on halves (56.5 is 57).
- **One rule, once:** the three pages that copy `scoreOfRecord` inline call it.
- **Fresh numbers at the moment of truth:** signing off a scored review (periods), locking a month,
  and marking a GSR on demand done each read the person's goals and months again just before writing,
  and show the dialog again if the figure moved.
- **Signed-off stays signed off:** once a person's review in a cycle is complete, their Reviews tab and
  Home show the figure it was signed off with, not a live tally; a scored review on demand lists only
  open GSRs that can still count (today inside its period), and a signed-off one lists none live.
- **Scores reach the profile:** the person's Overview shows their latest GSR score of record (a locked
  month, or a GSR on demand marked done) beside the latest review score, each linking to its record,
  and the average counts only scored reviews.
- **Company time:** "settled", the month in play and the cycle in play follow the company's time zone,
  not the viewer's device clock.
- **Honest screens:** Scorecards shows a failed read as an error line, never "0/N"; a review whose
  pillar weights total 0 shows no score and no "normalized" claim; an open review's ring reads "Score so
  far"; a month complete without a stored score reads as signed off, not "not locked in yet"; the cycle
  hint counts not-started the same way as the table; a GSR Rococo marked done is credited to Rococo
  everywhere (one shared helper); "New GSR" is not offered on an inactive person; the owner with nobody
  above them is not told "your manager marks this GSR done"; the Last GSR panel's Mark done shares the
  page's busy state.
- **Tests that mean it:** the mocks refuse what the database refuses for GSRs (locked or closed or
  omitted month goal writes, private steps and notes to anyone but the owner, writer checks on review
  status and score), and the demo's stored GSR scores match their goals.
- **Data repair (Klasik, owner decision):** the Q3 review signed off before the deliverables line item
  existed is scored on the two rating pillars it was actually signed off with (reads 84). A one-off
  script for the owner to paste, never a migration (a company's data is not code).

## Non-goals

- How a GSR is built or scored (role goals, profile goals, blank slots, the stretch rule): separate design.
- Self-scoring on periods: the owner chose to keep it as is.
- The Klasik Q4 review that looks like a Q3 filed under Q4: held until Klasik confirms.
- A review crossing a year end reading only its start year's deliverables: parked (no live cycle does).

## Anti-goals

- Any change to a stored score other than the one approved repair.
- A second copy of any scoring rule (CLAUDE.md rule 7), or a branch on a company (rule 12).
- Editing an applied migration (rule 8); the next number is 0055.

## Approach

Bug fixes on the existing structure, in five reviewed steps: database, engine, sign-off and lock,
profile and screens, mocks. Rulings are the audit's suggested fixes unless noted here.
