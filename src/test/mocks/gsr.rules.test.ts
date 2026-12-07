// Pins that the GSR mock refuses what the database refuses, so a page test cannot pass on a screen
// the database would turn away: who reads which reviews (0038), who starts a month (0020, 0038),
// who changes what on a review (0038's update policy, guard_review_employee_fields as 0049 left
// it), goal writes in a closed, locked or omitted month (guard_goal_frozen, 0055), what the person
// may change on a goal someone else set (guard_goal_owner, 0047), who reads and writes notes
// (0021, 0038, guard_goal_note_frozen 0055), the private steps of a yearly goal, its owner's
// alone (0021), and a cycle's cadence and dates once a review in it is signed off
// (guard_review_cycle_period, 0055). The wording is the database's, so an error line in a page
// test reads as it would live.
//
// Who is acting is set with setActingPerson, as mocks/gsrOnDemand.test.ts does.
import { afterEach, describe, expect, it } from "vitest";
import { NOT_CHANGED_MESSAGE } from "../../lib/errors.ts";
import type { Profile } from "../../types/database.ts";
import { setActingPerson } from "../actingPerson.ts";
import { ALL_PROFILES, KLASIK, RBA } from "../fixtures.ts";
import {
  addBackToCycle,
  createCycle,
  createGoal,
  createGoalNote,
  deleteGoal,
  deleteGoalNote,
  ensureReview,
  getCycle,
  getReview,
  listCompanyReviews,
  listCycleReviews,
  listEmployeeReviews,
  listGoalNotes,
  listGoalPrivate,
  listGoals,
  omitFromCycle,
  saveGoalSteps,
  updateGoal,
  updateCycle,
  updateGoalNote,
  updateReview,
} from "./gsr.ts";

const klasik = KLASIK.company.id;
const rba = RBA.company.id;
const person = (id: string): Profile => ALL_PROFILES.find((p) => p.id === id)!;
const actAs = (id: string) => setActingPerson(person(id));
const rococo = ALL_PROFILES.find((p) => p.is_rococo_admin)!;

// Klasik runs monthly GSRs. Jordan is its admin; Sam, Riley and Casey are employees. In September
// (open) Sam's month is in progress and Riley's is locked in; August is closed.
const jordan = "klasik-user-1";
const sam = "klasik-user-2";
const riley = "klasik-user-3";
const casey = "klasik-user-4";
const september = "klasik-cycle-current";
const august = "klasik-cycle-previous";
// RBA runs quarterly reviews with a September GSR month beside them. Harper manages Rowan, and
// through Rowan, Kai; Jamie and Noor are employees who lead nobody.
const alex = "rba-user-1";
const jamie = "rba-user-2";
const noor = "rba-user-3";
const harper = "rba-manager";
const kai = "rba-crew";
const rowan = "rba-crew-lead";
const rbaQuarter = "rba-cycle-current";
const rbaMonth = "rba-cycle-overlapping";

const RLS_GOALS = 'new row violates row-level security policy for table "goals"';
const RLS_REVIEWS = 'new row violates row-level security policy for table "reviews"';
const RLS_NOTES = 'new row violates row-level security policy for table "goal_notes"';
const RLS_PRIVATE = 'new row violates row-level security policy for table "goal_private"';
const ADMINS_ONLY = "Only admins can edit review scores, status, and feedback.";

afterEach(() => setActingPerson(null));

describe("GSR mock: reading reviews (0038)", () => {
  it("shows an employee their own reviews and nobody else's", async () => {
    actAs(sam);
    const company = await listCompanyReviews(klasik);
    expect(company.length).toBeGreaterThan(0);
    expect(company.every((r) => r.employee_id === sam)).toBe(true);
    expect((await listCycleReviews(september)).map((r) => r.employee_id)).toEqual([sam]);
    expect(await listEmployeeReviews(klasik, riley)).toEqual([]);
    await expect(getReview("klasik-review-current-2")).rejects.toThrow("Review not found.");
    expect((await getReview("klasik-review-current-1")).employee_id).toBe(sam);
  });

  it("shows an admin and Rococo everyone, and another company's admin nobody", async () => {
    actAs(jordan);
    expect(new Set((await listCycleReviews(september)).map((r) => r.employee_id))).toEqual(new Set([sam, riley, casey]));
    setActingPerson(rococo);
    expect(new Set((await listCycleReviews(september)).map((r) => r.employee_id))).toEqual(new Set([sam, riley, casey]));
    actAs(alex);
    expect(await listCompanyReviews(klasik)).toEqual([]);
  });

  it("shows a manager the people in their chain", async () => {
    actAs(harper);
    const seen = new Set((await listCompanyReviews(rba)).map((r) => r.employee_id));
    expect(seen.has(jamie)).toBe(false);
    expect(seen.has(noor)).toBe(false);
  });
});

describe("GSR mock: an admin who sees only some divisions (0038)", () => {
  // Harper's seat with an admin's role and view access to RBA North alone: her chain is Rowan (in
  // both divisions) and, under him, Kai. Jamie works in RBA South and reports to Alex, outside it;
  // Noor works in RBA North.
  const northAdmin = (): Profile => ({ ...person(harper), role: "admin", view_all_divisions: false, view_division_ids: ["rba-division-north"] });

  it("neither reads nor writes a South employee outside their chain", async () => {
    setActingPerson(northAdmin());
    expect(await listEmployeeReviews(rba, jamie)).toEqual([]);
    await expect(getReview("rba-review-current-1")).rejects.toThrow("Review not found.");
    await expect(updateReview("rba-review-current-1", { manager_feedback: "From afar" })).rejects.toThrow(NOT_CHANGED_MESSAGE);
    await expect(createGoal({ company_id: rba, employee_id: jamie, title: "Not mine to set", kind: "role", cycle_id: rbaMonth })).rejects.toThrow(RLS_GOALS);
    expect(await listGoals(rba, jamie)).toEqual([]);
  });

  it("reads and writes someone in their chain, and someone in a division they see", async () => {
    setActingPerson(northAdmin());
    const rowans = await ensureReview(rbaQuarter, rba, rowan);
    expect((await updateReview(rowans.id, { manager_feedback: "Steady quarter." })).manager_feedback).toBe("Steady quarter.");
    expect((await createGoal({ company_id: rba, employee_id: rowan, title: "Walk the North sites", kind: "role", cycle_id: rbaMonth })).created_by).toBe(harper);
    expect((await listEmployeeReviews(rba, noor)).length).toBeGreaterThan(0);
  });
});

describe("GSR mock: someone no longer active (0013, 0038)", () => {
  it("reads nothing and writes nothing, their own included", async () => {
    setActingPerson({ ...person(jordan), is_active: false });
    expect(await listCompanyReviews(klasik)).toEqual([]);
    await expect(createGoal({ company_id: klasik, employee_id: jordan, title: "Still here", kind: "personal", scope: "year", year: 2026 })).rejects.toThrow(RLS_GOALS);
    setActingPerson({ ...person(sam), is_active: false });
    expect(await listGoalPrivate(klasik, sam)).toEqual([]);
  });
});

describe("GSR mock: starting a month (0020, 0038)", () => {
  it("lets an employee start their own month but not a colleague's", async () => {
    actAs(jordan);
    const october = await createCycle({ company_id: klasik, name: "October 2026", cadence: "monthly", period_start: "2026-10-01", period_end: "2026-10-31" });
    actAs(sam);
    await expect(ensureReview(october.id, klasik, riley)).rejects.toThrow(RLS_REVIEWS);
    expect((await ensureReview(october.id, klasik, sam)).employee_id).toBe(sam);
    actAs(jordan);
    expect((await ensureReview(october.id, klasik, riley)).employee_id).toBe(riley);
  });

  it("lets a leader start the month of someone they lead, never a scored review", async () => {
    actAs(harper);
    expect((await ensureReview(rbaMonth, rba, kai)).employee_id).toBe(kai);
    await expect(ensureReview(rbaQuarter, rba, kai)).rejects.toThrow(RLS_REVIEWS);
    await expect(ensureReview(rbaMonth, rba, noor)).rejects.toThrow(RLS_REVIEWS);
  });

  it("refuses an employee starting their own scored review", async () => {
    actAs(sam);
    await expect(ensureReview("klasik-cycle-overlapping", klasik, sam)).rejects.toThrow(RLS_REVIEWS);
  });
});

describe("GSR mock: changing a review (0038, guard_review_employee_fields)", () => {
  it("lets the person write their reflection and nothing an admin writes", async () => {
    actAs(sam);
    const own = "klasik-review-current-1";
    expect((await updateReview(own, { employee_reflection: "Moved the huddle earlier." })).employee_reflection).toBe("Moved the huddle earlier.");
    expect((await updateReview(own, { support_discussion: "A second truck." })).support_discussion).toBe("A second truck.");
    await expect(updateReview(own, { status: "complete" })).rejects.toThrow(ADMINS_ONLY);
    await expect(updateReview(own, { gsr_score: 100 })).rejects.toThrow(ADMINS_ONLY);
    await expect(updateReview(own, { manager_feedback: "Great month." })).rejects.toThrow(ADMINS_ONLY);
    // Sending back what is already there changes nothing, so it passes.
    expect((await updateReview(own, { status: "in_progress" })).status).toBe("in_progress");
  });

  it("reaches no row of a colleague's review, nor of a led person's month for a leader", async () => {
    actAs(sam);
    await expect(updateReview("klasik-review-current-3", { employee_reflection: "Hi" })).rejects.toThrow(NOT_CHANGED_MESSAGE);
    actAs(harper);
    const kais = await ensureReview(rbaMonth, rba, kai);
    await expect(updateReview(kais.id, { status: "complete", gsr_score: 80 })).rejects.toThrow(NOT_CHANGED_MESSAGE);
  });

  it("lets an admin lock a month in", async () => {
    actAs(jordan);
    const locked = await updateReview("klasik-review-current-3", { status: "complete", gsr_score: 50 });
    expect(locked.gsr_score).toBe(50);
    expect((await updateReview(locked.id, { status: "in_progress" })).status).toBe("in_progress");
  });
});

describe("GSR mock: goals in a closed, locked or omitted month (guard_goal_frozen, 0055)", () => {
  it("refuses a goal written into a closed month", async () => {
    actAs(jordan);
    const closed = "This review cycle is closed. Reopen it to change its goals.";
    await expect(createGoal({ company_id: klasik, employee_id: sam, title: "Late", kind: "role", cycle_id: august })).rejects.toThrow(closed);
    await expect(updateGoal("klasik-goal-5", { progress: 90 })).rejects.toThrow(closed);
    await expect(deleteGoal("klasik-goal-6")).rejects.toThrow(closed);
    // The outcome note is the one thing a closed month's goal still takes.
    expect((await updateGoal("klasik-goal-6", { outcome_note: "Carried." })).outcome_note).toBe("Carried.");
  });

  it("refuses a goal written into a locked month", async () => {
    actAs(jordan);
    await expect(createGoal({ company_id: klasik, employee_id: riley, title: "More", kind: "role", cycle_id: september })).rejects.toThrow(
      "This month's GSR is locked in. Reopen the review to change its goals.",
    );
  });

  it("refuses a goal for someone left out of the month", async () => {
    actAs(jordan);
    const omittedOne = await createGoal({ company_id: klasik, employee_id: casey, title: "Before", kind: "role", cycle_id: september });
    await omitFromCycle({ cycle_id: september, employee_id: casey, company_id: klasik, reason: null });
    const notPart = "This person is not part of this month's GSRs. Add them back to change its goals.";
    await expect(createGoal({ company_id: klasik, employee_id: casey, title: "After", kind: "role", cycle_id: september })).rejects.toThrow(notPart);
    await expect(updateGoal(omittedOne.id, { progress: 10 })).rejects.toThrow(notPart);
    await addBackToCycle(september, casey);
    expect((await updateGoal(omittedOne.id, { progress: 10 })).progress).toBe(10);
  });

  it("answers someone from another company with row level security's words", async () => {
    actAs(alex);
    await expect(createGoal({ company_id: klasik, employee_id: sam, title: "Mine now", kind: "role", cycle_id: september })).rejects.toThrow(RLS_GOALS);
  });
});

describe("GSR mock: who writes a goal (0038, guard_goal_owner)", () => {
  it("lets the person move a goal someone else set, never change what it is or remove it", async () => {
    actAs(sam);
    expect((await updateGoal("klasik-goal-7", { progress: 40 })).progress).toBe(40);
    await expect(updateGoal("klasik-goal-7", { title: "Something easier" })).rejects.toThrow(
      "This goal was set for you, so only an admin can change what it is. You can still move its completion, tick its steps and add notes.",
    );
    await expect(deleteGoal("klasik-goal-7")).rejects.toThrow("This goal was set for you, so only an admin can remove it.");
  });

  it("stamps who set a goal, so the person's own stays theirs to change", async () => {
    actAs(sam);
    const own = await createGoal({ company_id: klasik, employee_id: sam, title: "Mine", kind: "personal", cycle_id: september });
    expect(own.created_by).toBe(sam);
    expect((await updateGoal(own.id, { title: "Still mine" })).title).toBe("Still mine");
    await deleteGoal(own.id);
  });

  it("refuses an employee writing a colleague's goals", async () => {
    actAs(jordan);
    const caseys = await createGoal({ company_id: klasik, employee_id: casey, title: "Casey's", kind: "role", cycle_id: september });
    expect(caseys.created_by).toBe(jordan);
    actAs(sam);
    await expect(createGoal({ company_id: klasik, employee_id: casey, title: "For Casey", kind: "role", cycle_id: september })).rejects.toThrow(RLS_GOALS);
    await expect(updateGoal(caseys.id, { progress: 100 })).rejects.toThrow(NOT_CHANGED_MESSAGE);
    await expect(deleteGoal(caseys.id)).rejects.toThrow(NOT_CHANGED_MESSAGE);
    expect(await listGoals(klasik, casey)).toEqual([]);
  });
});

describe("GSR mock: goal notes (0021, 0038, guard_goal_note_frozen)", () => {
  it("shows the owner every note, those who see them only the monthly ones, and a colleague none", async () => {
    actAs(sam);
    expect((await listGoalNotes(klasik, sam)).map((n) => n.id).sort()).toEqual([1, 2, 3, 4, 5].map((n) => `klasik-goal-note-${n}`));
    expect((await listGoalNotes(klasik, sam)).some((n) => n.goal_id === "klasik-goal-2")).toBe(true);
    actAs(jordan);
    const adminSees = await listGoalNotes(klasik, sam);
    expect(adminSees.length).toBeGreaterThan(0);
    expect(adminSees.some((n) => n.goal_id === "klasik-goal-2")).toBe(false);
    setActingPerson(rococo);
    expect((await listGoalNotes(klasik, sam)).some((n) => n.goal_id === "klasik-goal-2")).toBe(false);
    actAs(riley);
    expect(await listGoalNotes(klasik, sam)).toEqual([]);
  });

  it("refuses a note in a closed month and a note by someone who does not lead the person", async () => {
    actAs(jordan);
    await expect(createGoalNote({ goal_id: "klasik-goal-4", company_id: klasik, employee_id: sam, author_id: jordan, body: "Late" })).rejects.toThrow(
      "This review cycle is closed. Reopen it to change its notes.",
    );
    actAs(riley);
    await expect(createGoalNote({ goal_id: "klasik-goal-1", company_id: klasik, employee_id: sam, author_id: riley, body: "Nosy" })).rejects.toThrow(RLS_NOTES);
  });

  it("stamps the author from the session and leaves editing to the author", async () => {
    actAs(jordan);
    const note = await createGoalNote({ goal_id: "klasik-goal-1", company_id: klasik, employee_id: sam, author_id: sam, body: "From the meeting" });
    expect(note.author_id).toBe(jordan);
    actAs(sam);
    await expect(updateGoalNote(note.id, "Changed")).rejects.toThrow(NOT_CHANGED_MESSAGE);
    await expect(deleteGoalNote(note.id)).rejects.toThrow(NOT_CHANGED_MESSAGE);
    actAs(jordan);
    await deleteGoalNote(note.id);
  });

  it("keeps a yearly goal's notes from everyone but the owner, even an admin writing one", async () => {
    actAs(jordan);
    await expect(createGoalNote({ goal_id: "klasik-goal-2", company_id: klasik, employee_id: sam, author_id: jordan, body: "Admin note" })).rejects.toThrow(RLS_NOTES);
  });
});

describe("GSR mock: a yearly goal's private steps (0021)", () => {
  it("shows them to the owner alone", async () => {
    actAs(sam);
    expect(await listGoalPrivate(klasik, sam)).toHaveLength(1);
    actAs(jordan);
    expect(await listGoalPrivate(klasik, sam)).toEqual([]);
    setActingPerson(rococo);
    expect(await listGoalPrivate(klasik, sam)).toEqual([]);
  });

  it("lets the owner alone write them, and only on a yearly or BHAG goal", async () => {
    actAs(jordan);
    await expect(saveGoalSteps({ goal_id: "klasik-goal-2", company_id: klasik, employee_id: sam, action_steps: [] })).rejects.toThrow(RLS_PRIVATE);
    actAs(sam);
    await expect(saveGoalSteps({ goal_id: "klasik-goal-1", company_id: klasik, employee_id: sam, action_steps: [] })).rejects.toThrow(
      "A monthly goal keeps its action steps on the goal, where the review reads them.",
    );
    const saved = await saveGoalSteps({ goal_id: "klasik-goal-9", company_id: klasik, employee_id: sam, action_steps: [{ text: "Pick the job", done: false }] });
    expect(saved.action_steps).toEqual([{ text: "Pick the job", done: false }]);
  });
});

describe("GSR mock: a cycle holding a signed-off review (guard_review_cycle_period, 0055)", () => {
  const FIXED = "This cycle has a review that is signed off, so its cadence and dates stay as they are. Reopen that review first.";
  // Riley's September month is locked in, so September holds a signed-off review.
  const quarter = "klasik-cycle-overlapping";

  it("refuses a change to its cadence or dates and leaves the cycle as it was", async () => {
    const before = await getCycle(september);
    await expect(updateCycle(september, { period_end: "2026-09-29" })).rejects.toThrow(FIXED);
    await expect(updateCycle(september, { period_start: "2026-09-02" })).rejects.toThrow(FIXED);
    await expect(updateCycle(september, { cadence: "quarterly" })).rejects.toThrow(FIXED);
    expect(await getCycle(september)).toMatchObject({ cadence: before.cadence, period_start: before.period_start, period_end: before.period_end });
  });

  it("still takes its name and theme, and the dates it already has", async () => {
    const before = await getCycle(september);
    try {
      const saved = await updateCycle(september, { name: "September GSR", theme: "Courage", period_start: before.period_start, period_end: before.period_end });
      expect(saved).toMatchObject({ name: "September GSR", theme: "Courage" });
    } finally {
      await updateCycle(september, { name: before.name, theme: before.theme });
    }
  });

  it("moves the dates of a cycle with no signed-off review", async () => {
    const before = await getCycle(quarter);
    try {
      expect((await updateCycle(quarter, { period_end: "2026-09-29" })).period_end).toBe("2026-09-29");
    } finally {
      await updateCycle(quarter, { period_end: before.period_end });
    }
  });
});
