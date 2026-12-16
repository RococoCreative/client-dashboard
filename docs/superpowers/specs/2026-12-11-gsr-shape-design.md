# The GSR shape: last GSR, role goals, profile goals, and the period's goals

Design, approved by the owner 2026-12-16. One shape in code for all three companies (Klasik and
Kingdom run GSRs by month, RBA on demand); each company is switched onto it by a setting, rolled out
to RBA and Kingdom first and to Klasik later, once Klasik approves.

## Rollout (owner, 2026-12-16)

- A company setting chooses the GSR shape: today's ("classic", the default every company keeps until
  switched) or this one ("meeting"). It is data, never a branch on a company (rule 12), and like the
  GSR format (`gsr_mode`, 0047) it is changed only by hand in the database, never from a screen or by
  a signed-in account. The database stamps when a company was switched.
- Go-live: once the app and 0056 ship, RBA and Kingdom are switched by a one-line SQL update the owner
  pastes (given with the release). Klasik stays classic until the owner switches it after Klasik's
  approval, with the same one line.
- Switching a company applies the switch-over rule below from the moment it is switched: its GSRs
  started afterwards (on demand) and its months starting on or after that day (on periods) use the
  new shape; open ones finish as they began. Switching back is not offered (it is a hand edit only).

## Intent and why

A GSR is a Goal Setting Review: the meeting and its record, not a goal. The owner's picture of one:
it pulls in **the last GSR's goals and scores** (so the meeting has its discussion topics), the
person's **role goals** (from their job role) and their **profile goals** (their yearly goals), and
then **this period's goals are added during the meeting**: one, or ten, whatever the meeting needs.

Today the hub does something else: role goals are only offered one click at a time, yearly goals are
kept off the GSR on purpose, and a "required goals" number is a hidden cap that any goal (a personal
one included) can fill, which is why a month scored 100 with one of its two required goals never set.
The app also calls each goal a "GSR" ("1 of 2 mandatory GSRs set"), which the owner found confusing.

Success: a manager opens a GSR and sees, in order, how the last GSR landed, the role goals to score
for this period, the profile goals to talk through, and this period's goals as they add them; two
plain scores come out of it; quarterly and annual reviews read those scores the way the company
weighs them.

## The shape (decided by the owner)

```
GSR · Jamie Fox · Dec 11
  LAST GSR · Nov 20                    Role 68 · GSR 80
    Order long-lead windows ............ 100%  hit
    Close out punch list ...............  60%  missed   why: ...   [carry into this GSR]
    Weekly site safety walk (role) .....  70%
  ROLE GOALS (from Site Supervisor)                Role score 72
    Weekly site safety walk ............  80%
    Daily log submitted ................  60%
  PROFILE GOALS (yearly, for discussion)          not scored
    Get PM certification ...............  40%
  THIS PERIOD'S GOALS                              GSR score  75
    Close out punch list (carried) ..... 100%
    Book inspection ....................  50%
    [+ Add goal]
```

- **Last GSR.** The person's previous GSR (the last closed month on periods, the last GSR marked
  done on demand) is shown first: each of its goals with the completion it closed at and hit or
  missed, the "why" for a miss, and both of its scores. It is the meeting's discussion list. A missed
  period goal can be carried into this GSR in one click. It is read-only.
- **Role goals.** Every active goal on the person's job role (`job_role_goals`, whatever its kind) is
  pulled into each GSR automatically when the GSR starts, at 0%. They are scored fresh each GSR: the
  next GSR gets new copies at 0%, whatever the last one reached. They carry their own **role score**.
- **Profile goals.** The person's yearly goals for the year the GSR falls in (`goals.scope = 'year'`)
  show on the GSR for the conversation, live (their progress today, not a snapshot). They are never
  scored on the GSR. Their progress can be updated in place from the GSR page by the person, anyone who
  leads them, or an admin who manages them, and saves to the yearly goal itself. This widens the
  database rule for leaders to a yearly goal's progress only; its private steps and notes stay owner
  only (0021).
- **This period's goals.** Added during the meeting, as many as it needs: one, or ten. There is no
  required number, no empty slots and no stretch goals. They are work goals (professional); personal
  goals are not offered here and live on the profile as yearly goals. The month's focus topic shows
  for reference only: it no longer sets goal #1. These make the **GSR score**.
- **Two scores, never mixed on the GSR.** Role score = the average completion of the GSR's role
  goals. GSR score = the average completion of this period's goals, however many there are. A GSR with
  no period goals has no GSR score (not 0); one with no role goals has no role score. Both are locked
  in when the GSR is closed (a month locked by an admin on periods; a GSR marked done on demand), by
  the same people and rules as today.
- **Reviews.** A quarterly or annual review can carry a "Role goals" section and a "Monthly GSRs"
  section, each with a weight the company sets in Reviews setup (either may be left off). Each section
  is the aggregate (average) of that score across however many GSRs were closed inside the review's
  period, even if there was only one; a GSR with no score of that kind does not count toward it. As
  today, a section with nothing to average sits out of that review and the other sections carry its
  weight.
- **Switch-over: new ones only.** A GSR started after go-live (and every month that starts after go
  live) uses the new shape. GSRs already open finish under today's rules. Locked months and done GSRs
  keep the scores they were closed with, always.
- **Wording.** The app stops calling a goal a "GSR". A GSR is the review; what is in it are goals.

## Goals

- The GSR page (month on periods, GSR on demand) shows the four sections above, with the two scores.
- Role goals are filed into the GSR when it starts, by the database or by the start flow, so nobody
  has to click them in; scored fresh each GSR.
- This period's goals: added freely during the meeting, any number from none up.
- The last GSR's goals, outcomes and scores are on the new GSR, read-only, with carry forward for a
  missed period goal.
- One shared rule for each score in `src/lib/gsr/` (rule 7), used by every screen, the lock, Mark
  done, and the review sections. The old rules stay for old GSRs.
- Reviews: a new pillar scoring type for the role score, mirroring `gsr_goals`; both read only closed
  GSRs inside the period, and both write one line item at sign-off as `gsr_goals` does today.
- The role score shows everywhere a GSR score shows today, beside it.
- The copy sweep: every "mandatory GSR" / "GSRs" meaning goals is reworded.

## Non-goals

- Changing who may lock, mark done, reopen or delete a GSR, or the self-scoring rule (owner kept it).
- Changing ratings, deliverables, KPIs or compensation.
- Rescoring any closed GSR or signed-off review.
- A screen to switch a company's shape (it is a hand edit in the database, like the GSR format).

## Anti-goals

- A second copy of a scoring rule in a component or in SQL (rule 7).
- A branch on a company (rule 12): weights and job-role goals are data.
- Any private content moving onto a row others can read: a yearly goal's steps and notes stay owner
  only (0021); the GSR shows the yearly goal's progress, and "private to {name}" for its notes.
- Reshuffling goals someone is mid-way through (the switch-over is new ones only).
- Calling a goal a "GSR" anywhere in client copy, and naming Rococo anywhere on a client screen.

## Constraints

- CLAUDE.md hard rules, especially 3, 4 (company wall, `assertInCompany`, private stays private),
  5 (a profile is a person; everything attaches to `profiles.id`, accounts optional), 7, 8 (next
  migration is 0056; never edit an applied one), 10, 12, 13.
- The database holds the rules, not only the screen: a new-shape GSR's role goals are filed from the
  job role, not typed, and a period goal on a new-shape GSR is a work goal.
- Rule 7 and rule 12 text in CLAUDE.md change in the same work to describe the new shape.
- The 0055 guards (locks, omissions, outsider refusals) keep working for the new rows.

## Approaches

- **A. Build on today's goals (picked).** Role goals become ordinary goal rows filed into the GSR
  at start (marked as coming from the role, e.g. a `role_goal_id` link), this period's goals are
  ordinary goals, and a per-GSR marker says which shape it uses so old GSRs keep old rules. Two new
  pure scoring functions; a stored role score beside `gsr_score`; a new pillar type. Notes, steps,
  tasks, locks and every guard we just hardened keep working.
- **B. A separate per-GSR table for role-goal scores.** Cleaner separation, but role goals would need
  their own editor, notes, lock and privacy rules: twice the surface to keep safe. Declined.

## Decided after the builder check (owner, 2026-12-11 and 2026-12-14)

- Leaders may update a led person's yearly goal progress from the GSR (progress only).
- This period's goals are work goals only; personal goals are not offered there.
- This period's goals have no fixed number: they are added during the meeting, one or ten. The
  last GSR's goals and scores are pulled in as the meeting's discussion topics.

## Calls made in the conversation (the owner can correct)

- A person with no job role, or a role with no active goals: no role section on that GSR; its role
  score is null, and that GSR sits out of a review's Role goals section.
- "Aggregate" in reviews means the plain average of the closed GSRs' scores in the period; a period
  with no scored GSR sits out of that review rather than counting as 0.
- The company's "goals each GSR requires" setting no longer applies to new-shape GSRs; it stays only
  for old GSRs until they close, then can be retired from GSRs Setup.
- **Role goals on a new-shape GSR are fixed**: nobody retitles or deletes one from the GSR; their
  completion, steps and notes are worked as usual. To change them, change the job role. A role goal
  added to the job role while a GSR is open is offered on that GSR as "add the new role goal"; one
  removed from the job role stays on the GSR it was filed into.
- **Switch-over marker**: on periods, the month decides: a month whose `period_start` is on or after
  the day the company was switched (including months already created in advance) uses the new shape;
  the month in progress finishes under today's rules for everyone in it. On demand, each GSR decides:
  one started after the company was switched uses the new shape. A company never switched (Klasik for
  now) is untouched.
- **Carry forward**: a missed period goal from the last GSR can be carried in as a new period goal at
  0%. Role goals are never carried; each GSR gets them fresh.
- **The last GSR** for an old-shape previous GSR shows its goals and its one stored score as they
  were (no role score), so the first new-shape GSR still has its discussion list.
- **Where the role score shows**: everywhere a GSR score shows today (profile, Home, the GSR log, the
  cycle page, the team figures and Scorecards), beside the GSR score, never merged with it.

## Left to the builder

- Storage details: the marker for the shape, the link from a filed role goal to its job-role goal,
  where the role score is stored, and how the database files role goals at start (trigger on the GSR's
  review row, or the start flow with a database check), all in 0056.
- Exact copy for the four section headings and the two score labels, within rule 10.
- How the demo data and test mocks show the new shape for all three companies.
