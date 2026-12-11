# The GSR shape: role goals, profile goals, and the period's blanks

Design, agreed with the owner 2026-12-07 to 2026-12-11. Global: all three companies (Klasik and
Kingdom run GSRs by month, RBA on demand) share the shape; what differs between them stays data.

## Intent and why

A GSR is a Goal Setting Review: the meeting and its record, not a goal. The owner's picture of one:
it pulls in the person's **role goals** (from their job role) and their **profile goals** (their
yearly goals), then has **blanks for that period's goals**. Today the hub does something else: role
goals are only offered one click at a time, yearly goals are kept off the GSR on purpose, there are
no blank slots, and a "required goals" number is a hidden cap that any goal (a personal one
included) can fill, which is why a month scored 100 with one of its two required goals never set.
The app also calls each goal a "GSR" ("1 of 2 mandatory GSRs set"), which the owner found confusing.

Success: a manager opens a GSR and sees, in order, the role goals to score for this period, the
profile goals to talk through, and a fixed number of blanks for this period's goals; two plain
scores come out of it; quarterly and annual reviews read those scores the way the company weighs them.

## The shape (decided by the owner)

```
GSR · Jamie Fox · Dec 11
  ROLE GOALS (from Site Supervisor)                Role score 72
    Weekly site safety walk ............ 80%
    Daily log submitted ................ 60%
  PROFILE GOALS (yearly, for discussion)          not scored
    Get PM certification ............... 40%
  THIS PERIOD'S GOALS                              GSR score  75
    [ goal 1 ] ......................... 100%
    [ goal 2 ] .........................  50%
```

- **Role goals.** Every active goal on the person's job role (`job_role_goals`, whatever its kind) is
  pulled into each GSR automatically when the GSR starts, at 0%. They are scored fresh each GSR: the
  next GSR gets new copies at 0%, whatever the last one reached. They carry their own **role score**.
- **Profile goals.** The person's yearly goals for the year the GSR falls in (`goals.scope = 'year'`)
  show on the GSR for the conversation, live (their progress today, not a snapshot). They are never
  scored on the GSR. Their progress can be updated in place from the GSR page by the person, anyone who
  leads them, or an admin who manages them, and saves to the yearly goal itself. This widens the
  database rule for leaders to a yearly goal's progress only; its private steps and notes stay owner
  only (0021).
- **The period's blanks.** Exactly as many blanks as the company's goals-per-GSR setting (1 to 5),
  fixed on each GSR when it starts. No extra or stretch goals. Blanks take work goals only
  (professional); personal goals are not offered in a blank and live on the profile as yearly goals.
  The month's focus topic shows for reference only: it no longer sets goal #1. An empty blank counts
  0%. These make the **GSR score**.
- **Two scores, never mixed on the GSR.** Role score = the average completion of the GSR's role
  goals. GSR score = the average completion over the blanks (sum of the filled blanks' completion,
  each 0 to 100, divided by the blank count). Both locked in when the GSR is closed (a month locked by
  an admin on periods; a GSR marked done on demand), by the same people and rules as today.
- **Reviews.** A quarterly or annual review can carry a "Role goals" section and a "Monthly GSRs"
  section, each with a weight the company sets in Reviews setup (either may be left off). Each section
  is the aggregate (average) of that score across however many GSRs were closed inside the review's
  period, even if there was only one. As today, a section with no closed GSR in the period sits out of
  that review and the other sections carry its weight.
- **Switch-over: new ones only.** A GSR started after go-live (and every month that starts after go
  live) uses the new shape. GSRs already open finish under today's rules. Locked months and done GSRs
  keep the scores they were closed with, always.
- **Wording.** The app stops calling a goal a "GSR". A GSR is the review; what is in it are goals.

## Goals

- The GSR page (month on periods, GSR on demand) shows the three sections above, with the two scores.
- Role goals are filed into the GSR when it starts, by the database or by the start flow, so nobody
  has to click them in; scored fresh each GSR.
- Blanks: the UI shows exactly `required_goals` slots; adding beyond that is not offered and the
  database refuses it for a new-shape GSR.
- One shared rule for each score in `src/lib/gsr/` (rule 7), used by every screen, the lock, Mark
  done, and the review sections. The old rules stay for old GSRs.
- Reviews: a new pillar scoring type for the role score, mirroring `gsr_goals`; both read only closed
  GSRs inside the period, and both write one line item at sign-off as `gsr_goals` does today.
- The person's profile and Home show both scores wherever a GSR score shows today.
- The copy sweep: every "mandatory GSR" / "GSRs" meaning goals is reworded.

## Non-goals

- Changing who may lock, mark done, reopen or delete a GSR, or the self-scoring rule (owner kept it).
- Changing ratings, deliverables, KPIs or compensation.
- Rescoring any closed GSR or signed-off review.
- Letting a company opt out of the shape (it is the shape for all three).

## Anti-goals

- A second copy of a scoring rule in a component or in SQL (rule 7).
- A branch on a company (rule 12): the blank count, weights and job-role goals are data.
- Any private content moving onto a row others can read: a yearly goal's steps and notes stay owner
  only (0021); the GSR shows the yearly goal's progress, and "private to {name}" for its notes.
- Reshuffling goals someone is mid-way through (the switch-over is new ones only).
- Calling a goal a "GSR" anywhere in client copy, and naming Rococo anywhere on a client screen.

## Constraints

- CLAUDE.md hard rules, especially 3, 4 (company wall, `assertInCompany`, private stays private),
  5 (a profile is a person; everything attaches to `profiles.id`, accounts optional), 7, 8 (next
  migration is 0056; never edit an applied one), 10, 12, 13.
- The database must hold the rules, not only the screen: a new-shape GSR refuses a period goal beyond
  the blank count, and its role goals are filed from the job role, not typed.
- Rule 7 and rule 12 text in CLAUDE.md change in the same work to describe the new shape.
- The 0055 guards (locks, omissions, outsider refusals) keep working for the new rows.

## Approaches

- **A. Build on today's goals (picked).** Role goals become ordinary goal rows filed into the GSR
  at start (marked as coming from the role, e.g. a `role_goal_id` link), the blanks are ordinary goals
  capped at `required_goals`, and a per-GSR marker says which shape it uses so old GSRs keep old rules.
  Two new pure scoring functions; a stored role score beside `gsr_score`; a new pillar type. Notes,
  steps, tasks, locks and every guard we just hardened keep working.
- **B. A separate per-GSR table for role-goal scores.** Cleaner separation, but role goals would need
  their own editor, notes, lock and privacy rules: twice the surface to keep safe. Declined.

## Decided after the builder check (owner, 2026-12-11)

- Leaders may update a led person's yearly goal progress from the GSR (progress only).
- Blanks take work goals only; personal goals are not offered in a blank.

## Calls made in the conversation (the owner can correct)

- A person with no job role, or a role with no active goals: no role section on that GSR; its role
  score is null, and that GSR sits out of a review's Role goals section.
- Period goals are professional; "role" is never chosen by hand for a period goal.
- "Aggregate" in reviews means the plain average of the closed GSRs' scores in the period; a period
  with no closed GSR sits out of that review rather than counting as 0.
- **The blank count is a company setting**, not the Monthly GSRs pillar's: a company sets how many
  goals each GSR has (1 to 5, default 2) on GSRs Setup, whether or not its reviews score GSRs (Kingdom
  has no Monthly GSRs pillar today and still gets blanks). 0056 seeds it from each company's active
  pillar's `required_goals`. The count is stamped on each GSR when it starts, so changing the setting
  affects new GSRs only and never moves an open GSR's score. Both scores are locked whether or not a
  review section reads them.
- **Role goals on a new-shape GSR are fixed**: nobody retitles or deletes one from the GSR; their
  completion, steps and notes are worked as usual. To change them, change the job role. A role goal
  added to the job role while a GSR is open is offered on that GSR as "add the new role goal"; one
  removed from the job role stays on the GSR it was filed into.
- **Switch-over marker**: on periods, the month decides: a month whose `period_start` is on or after
  the day 0056 is applied (including months already created in advance) uses the new shape, the
  month in progress finishes under today's rules for everyone in it. On demand, each GSR decides: one
  started after 0056 is applied uses the new shape.
- **Carry forward** stays: a carried goal fills an empty blank and is refused when the blanks are
  full. Role goals are never carried; each GSR gets them fresh.
- **Where the role score shows**: everywhere a GSR score shows today (profile, Home, the GSR log, the
  cycle page, the team figures and Scorecards), beside the GSR score, never merged with it.

## Left to the builder

- Storage details: the marker for the shape, the link from a filed role goal to its job-role goal,
  where the role score is stored, and how the database files role goals at start (trigger on the GSR's
  review row, or the start flow with a database check), all in 0056.
- What happens to a role goal added to or removed from the job role while a GSR is open (proposal:
  open GSRs offer "add the new role goal"; removed ones stay on the GSR they were filed into).
- Exact copy for the three section headings and the two score labels, within rule 10.
- How the demo data and test mocks show the new shape for all three companies.
