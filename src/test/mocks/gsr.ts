// In-memory stand-in for services/gsr.ts, same exports, so page tests and `npm run demo`
// run against seeded cycles, reviews, pillars, criteria, scores and goals and never touch the network.
//
// Reviews, goals, notes and private steps refuse what the database refuses, in its words, so a page
// test cannot pass on a screen the database would turn away. The acting person is personaIn in
// fixtures.ts, as in mocks/gsrOnDemand.ts: the hub a page test rendered, or one a unit test set with
// setActingPerson, else the demo persona of the address. Who reads and writes is 0038's policies
// (0020 for an employee opening their own month, 0021 for notes and private steps); what a write may
// change is guard_review_employee_fields (0049), guard_goal_owner (0047), guard_goal_frozen,
// guard_goal_note_frozen and guard_review_cycle_period (0055). A read hands back only the rows a policy lets through; an update or
// delete no policy reaches is the service's "not changed"; an insert no policy admits is row level
// security's refusal.
import type {
  ActionStep,
  CompanyGoal,
  CycleOmission,
  Goal,
  GoalKind,
  GoalNote,
  GoalPrivate,
  GoalScope,
  GoalStatus,
  GsrCriterion,
  GsrPillar,
  ImpactScore,
  Profile,
  Review,
  ReviewCycle,
  ReviewScore,
} from "../../types/database.ts";
import { NOT_CHANGED_MESSAGE } from "../../lib/errors.ts";
import { fromAll, personaFromLocation, personaIn } from "../fixtures.ts";
import { ROLE_RANK, hasFullScope, isCompanyAdminRole, isLeadRole } from "../../lib/people.ts";
import { cycleDatesFixed } from "../../lib/gsr/cycles.ts";
import { mockGsrStatus, patchMockGsrDiscussion } from "./gsrOnDemand.ts";
import { gsrModeOf } from "./companies.ts";
import { onPersonDeleted, peopleOf } from "./profiles.ts";

const pillars = fromAll((b) => b.pillars).map((x) => ({ ...x }));
const criteria = fromAll((b) => b.criteria).map((x) => ({ ...x }));
const cycles = fromAll((b) => b.cycles).map((x) => ({ ...x }));
const reviews = fromAll((b) => b.reviews).map((x) => ({ ...x }));
const scores = fromAll((b) => b.scores).map((x) => ({ ...x }));
const impactScores = fromAll((b) => b.impactScores).map((x) => ({ ...x }));
const goals = fromAll((b) => b.goals).map((x) => ({ ...x, action_steps: x.action_steps.map((s) => ({ ...s })) }));
const goalNotes = fromAll((b) => b.goalNotes).map((x) => ({ ...x }));
const goalPrivate = fromAll((b) => b.goalPrivate).map((x) => ({ ...x, action_steps: x.action_steps.map((s) => ({ ...s })) }));
const companyGoals = fromAll((b) => b.companyGoals).map((x) => ({ ...x }));
const cycleOmissions = fromAll((b) => b.cycleOmissions).map((x) => ({ ...x }));

// Keeps only the rows that pass, in place, so every reader of the store sees the change.
function keepWhere<T>(rows: T[], keep: (row: T) => boolean): void {
  rows.splice(0, rows.length, ...rows.filter(keep));
}

// A deleted person's reviews (and their scores), ratings, goals (and their notes and private rows)
// and omissions go; their name goes from the reviews they signed off, the goals they set and the
// notes they wrote for others (0049).
onPersonDeleted((profileId) => {
  const gone = new Set(reviews.filter((r) => r.employee_id === profileId).map((r) => r.id));
  keepWhere(reviews, (r) => r.employee_id !== profileId);
  keepWhere(scores, (s) => !gone.has(s.review_id));
  keepWhere(impactScores, (i) => i.employee_id !== profileId);
  const goneGoals = new Set(goals.filter((g) => g.employee_id === profileId).map((g) => g.id));
  keepWhere(goals, (g) => g.employee_id !== profileId);
  keepWhere(goalNotes, (n) => n.employee_id !== profileId && !goneGoals.has(n.goal_id));
  keepWhere(goalPrivate, (x) => x.employee_id !== profileId);
  keepWhere(cycleOmissions, (o) => o.employee_id !== profileId);
  for (const r of reviews) if (r.reviewer_id === profileId) r.reviewer_id = null;
  for (const g of goals) if (g.created_by === profileId) g.created_by = null;
  for (const n of goalNotes) if (n.author_id === profileId) n.author_id = null;
});

let counter = 0;
const nextId = (prefix: string) => `${prefix}-new-${++counter}`;

// What the client says for an insert no policy admits, table by table.
const rlsRefusal = (table: string) => `new row violates row-level security policy for table "${table}"`;

// private.chain_reach_ids (chain_ids_up_to, 0038): everyone below the person through reports_to in
// their company, at their rank or under, never walking past someone ranked above them, who is left
// out with everyone below them. Only someone who leads at all (a manager, admin or owner) has one.
function reachOf(me: Profile, people: readonly Profile[]): Set<string> {
  const found = new Set<string>();
  if (!isLeadRole(me.role)) return found;
  let level = [me.id];
  for (let depth = 0; depth < 50 && level.length > 0; depth += 1) {
    const next: string[] = [];
    for (const p of people) {
      if (p.reports_to === null || !level.includes(p.reports_to) || p.id === me.id || found.has(p.id)) continue;
      if (ROLE_RANK[p.role] > ROLE_RANK[me.role]) continue;
      found.add(p.id);
      next.push(p.id);
    }
    level = next;
  }
  return found;
}

// Where the acting person stands toward one person of one company, as 0038's helpers read it over
// the whole roster (never the client's ledBy, which assumes a list the database already narrowed).
// Every helper reads only an active profile, so someone made inactive stands nowhere.
//   member   private.is_company_member
//   admin    private.can_manage_company: an owner or admin of the company, or Rococo
//   full     private.has_full_scope: an owner, or an admin who sees every division
//   sees     the person themself, or private.viewable_person_ids: full scope sees the company; an
//            admin or manager their reach (reachOf), and the people ranked below them in a division
//            they see, an admin also those ranked below them with no division
//   manages  private.manageable_person_ids: full scope the company; any other admin, of the people
//            they see, themself and those ranked below them
//   leads    private.led_person_ids: who they manage, and their team (their reach, minus anyone at
//            their rank or above unless they are an owner)
// Rococo is all of these everywhere.
function standing(companyId: string, employeeId: string) {
  const me = personaIn(companyId);
  const nowhere = { me, own: false, rococo: false, member: false, admin: false, full: false, sees: false, manages: false, leads: false };
  if (!me.is_active) return nowhere;
  const own = me.id === employeeId;
  if (me.is_rococo_admin) return { me, own, rococo: true, member: true, admin: true, full: true, sees: true, manages: true, leads: true };
  if (me.company_id !== companyId) return { ...nowhere, own };
  const people = peopleOf(companyId);
  const target = people.find((p) => p.id === employeeId);
  const full = me.role === "owner" || (me.role === "admin" && me.view_all_divisions);
  const reach = reachOf(me, people);
  const ranked = (p: Profile) => ROLE_RANK[p.role] < ROLE_RANK[me.role];
  const inDivision = (p: Profile) =>
    me.view_all_divisions || p.division_ids.some((d) => me.view_division_ids.includes(d)) || (me.role === "admin" && p.division_ids.length === 0);
  const sees =
    own ||
    full ||
    (target !== undefined && (me.role === "admin" || me.role === "manager") && (reach.has(target.id) || (ranked(target) && inDivision(target))));
  const manages = full || (me.role === "admin" && sees && (own || (target !== undefined && ranked(target))));
  const team = target !== undefined && reach.has(target.id) && (me.role === "owner" || ranked(target));
  return { me, own, rococo: false, member: true, admin: isCompanyAdminRole(me.role), full, sees, manages, leads: manages || team };
}

// The keys of a patch whose values differ from the row's: the database compares the row before
// and after, so sending back what is already there changes nothing.
function changedKeys<T extends object>(row: T, patch: Partial<T>): Array<keyof T> {
  return (Object.keys(patch) as Array<keyof T>).filter((key) => JSON.stringify(patch[key]) !== JSON.stringify(row[key]));
}
const now = () => new Date().toISOString();

function patchIn<T extends { id: string }>(list: T[], id: string, patch: Partial<T>): T {
  const index = list.findIndex((x) => x.id === id);
  if (index === -1) throw new Error("Not found.");
  list[index] = { ...list[index], ...patch };
  return list[index];
}

// A delete that matched nothing is a refusal, the way the service reads an empty .select("id").
function removeFrom<T extends { id: string }>(list: T[], id: string): void {
  const index = list.findIndex((x) => x.id === id);
  if (index === -1) throw new Error(NOT_CHANGED_MESSAGE);
  list.splice(index, 1);
}

// The refusal 0039 makes on a review in a closed cycle (guard_review_cycle), word for word: no new
// review starts in one, and a signed-off review stays signed off while it is closed.
export const CLOSED_CYCLE_MESSAGE = "This review cycle is closed. Reopen the cycle first.";

// A goal of a GSR that stands on its own (0047) goes when its GSR is deleted. The GSRs live in
// mocks/gsrOnDemand.ts, so the goals here let go of any whose GSR is gone before they are read.
function dropGoalsOfDeletedGsrs(): void {
  for (let i = goals.length - 1; i >= 0; i--) {
    const reviewId = goals[i].review_id;
    if (reviewId != null && mockGsrStatus(reviewId) === null) goals.splice(i, 1);
  }
}

// A done GSR's goals and notes are frozen until it is reopened (0047), with these words.
const GSR_DONE_GOALS = "This GSR is done. Reopen it to change its goals.";
const GSR_DONE_NOTES = "This GSR is done. Reopen it to change its notes.";
const inDoneGsr = (reviewId: string | null | undefined) => reviewId != null && mockGsrStatus(reviewId) === "complete";

// The task link rule of 0039, for the tasks mock: a task may be linked only to a monthly goal of
// its own assignee in its own company, and only while that month is open, not complete and the
// person is not omitted. A goal of a GSR on its own takes a task only while that GSR is open
// (0047). Returns the refusal, or null when the link is fine. Unlinking never reaches here.
export function goalLinkProblem(task: { company_id: string; assignee_id: string | null; goal_id: string | null }): string | null {
  if (task.goal_id === null) return null;
  dropGoalsOfDeletedGsrs();
  const goal = goals.find((g) => g.id === task.goal_id);
  if (!goal || goal.company_id !== task.company_id) return "That goal is not here any more.";
  if (goal.scope !== "cycle" || (goal.cycle_id === null && goal.review_id === null)) return "Only a monthly GSR goal can have tasks.";
  if (goal.employee_id !== task.assignee_id) return "A task on a goal belongs to that goal's person. Unlink it before assigning it to someone else.";
  if (goal.review_id !== null) return inDoneGsr(goal.review_id) ? "That GSR is done, so its goals take no new tasks." : null;
  const cycle = cycles.find((c) => c.id === goal.cycle_id);
  const review = reviews.find((r) => r.cycle_id === goal.cycle_id && r.employee_id === goal.employee_id);
  const omitted = cycleOmissions.some((o) => o.cycle_id === goal.cycle_id && o.employee_id === goal.employee_id);
  if (!cycle || cycle.status !== "open" || review?.status === "complete" || omitted) return "That month is closed, so its goals take no new tasks.";
  return null;
}

export async function listPillars(companyId: string, includeInactive = false): Promise<GsrPillar[]> {
  return pillars.filter((p) => p.company_id === companyId && (includeInactive || p.is_active)).sort((a, b) => a.sort_order - b.sort_order);
}
export type PillarInput = Pick<GsrPillar, "company_id" | "name" | "weight" | "scoring_type"> & Partial<Pick<GsrPillar, "description" | "rating_scale_max" | "required_goals" | "sort_order" | "is_active">>;
export async function createPillar(input: PillarInput): Promise<GsrPillar> {
  const created: GsrPillar = { id: nextId("pillar"), description: null, rating_scale_max: 5, required_goals: 2, sort_order: 0, is_active: true, created_at: now(), updated_at: now(), ...input };
  pillars.push(created);
  return created;
}
export async function updatePillar(id: string, patch: Partial<PillarInput>): Promise<GsrPillar> {
  return patchIn(pillars, id, { ...patch, updated_at: now() } as Partial<GsrPillar>);
}
export async function deletePillar(id: string): Promise<void> {
  removeFrom(pillars, id);
}

export async function listCriteria(companyId: string, includeInactive = false): Promise<GsrCriterion[]> {
  return criteria.filter((c) => c.company_id === companyId && (includeInactive || c.is_active)).sort((a, b) => a.sort_order - b.sort_order);
}
export async function createCriterion(input: { pillar_id: string; company_id: string; name: string; description?: string | null; sort_order?: number }): Promise<GsrCriterion> {
  const created: GsrCriterion = { id: nextId("criterion"), description: null, sort_order: 0, is_active: true, created_at: now(), updated_at: now(), ...input };
  criteria.push(created);
  return created;
}
export async function updateCriterion(id: string, patch: Partial<Pick<GsrCriterion, "name" | "description" | "sort_order" | "is_active">>): Promise<GsrCriterion> {
  return patchIn(criteria, id, { ...patch, updated_at: now() });
}
export async function deleteCriterion(id: string): Promise<void> {
  removeFrom(criteria, id);
}

export async function listCycles(companyId: string): Promise<ReviewCycle[]> {
  return cycles.filter((c) => c.company_id === companyId).sort((a, b) => (a.period_start < b.period_start ? 1 : -1));
}
export async function getCycle(id: string): Promise<ReviewCycle> {
  const found = cycles.find((c) => c.id === id);
  if (!found) throw new Error("Cycle not found.");
  return found;
}
export type CycleInput = Pick<ReviewCycle, "company_id" | "name" | "cadence" | "period_start" | "period_end"> & Partial<Pick<ReviewCycle, "theme" | "theme_description" | "status">>;
// guard_review_cycle_period (0047): a company on demand opens no GSR month, by insert or by turning
// a review cycle into one (updateCycle). A company on periods is never reached. Since 0055 it also
// keeps the cadence and dates of a cycle holding a signed-off review.
const NO_GSR_MONTH = "This company has GSRs on demand, so it opens no GSR months.";
const CYCLE_DATES_FIXED = "This cycle has a review that is signed off, so its cadence and dates stay as they are. Reopen that review first.";

export async function createCycle(input: CycleInput): Promise<ReviewCycle> {
  if (input.cadence === "monthly" && gsrModeOf(input.company_id) === "on_demand") throw new Error(NO_GSR_MONTH);
  const created: ReviewCycle = { id: nextId("cycle"), theme: null, theme_description: null, status: "open", created_by: null, created_at: now(), updated_at: now(), kind: input.cadence === "monthly" ? "gsr" : "review", ...input };
  cycles.push(created);
  return created;
}
export async function updateCycle(id: string, patch: Partial<Omit<CycleInput, "company_id">>): Promise<ReviewCycle> {
  // Only a full-scope admin changes a cycle (0038, "Full-scope admins change cycles"); anyone else's
  // update matches no row, and the service's .single() reports it as not changed.
  if (!hasFullScope(personaFromLocation().profile)) throw new Error(NOT_CHANGED_MESSAGE);
  const cycle = cycles.find((c) => c.id === id);
  // Only the turn into a month is refused here. The database refuses any write to a GSR month in a
  // company on demand, but a moved company has none left; the fixtures keep RBA's months for the
  // tests that switch RBA's format, and those still open and close them.
  if (cycle && patch.cadence === "monthly" && cycle.cadence !== "monthly" && gsrModeOf(cycle.company_id) === "on_demand") throw new Error(NO_GSR_MONTH);
  // guard_review_cycle_period (0055): a cycle holding a signed-off review keeps its cadence and
  // dates. Every review counts, whoever is asking, as the trigger reads them all; sending the values
  // the cycle already has is no change.
  const moves = (["cadence", "period_start", "period_end"] as const).some((key) => patch[key] !== undefined && patch[key] !== cycle?.[key]);
  if (cycle && moves && cycleDatesFixed(reviews, cycle.id)) throw new Error(CYCLE_DATES_FIXED);
  return patchIn(cycles, id, { ...patch, updated_at: now() } as Partial<ReviewCycle>);
}
export async function deleteCycle(id: string): Promise<void> {
  removeFrom(cycles, id);
}

// "The person and those who see them read" (0038).
const canReadReview = (r: Pick<Review, "company_id" | "employee_id">) => standing(r.company_id, r.employee_id).sees;

export async function listCycleReviews(cycleId: string): Promise<Review[]> {
  return reviews.filter((r) => r.cycle_id === cycleId && canReadReview(r));
}
export async function listEmployeeReviews(companyId: string, employeeId: string): Promise<Review[]> {
  return reviews.filter((r) => r.company_id === companyId && r.employee_id === employeeId && canReadReview(r)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}
export async function listCompanyReviews(companyId: string): Promise<Review[]> {
  return reviews.filter((r) => r.company_id === companyId && canReadReview(r));
}
export async function getReview(id: string): Promise<Review> {
  const found = reviews.find((r) => r.id === id);
  if (!found || !canReadReview(found)) throw new Error("Review not found.");
  return found;
}
// Who opens a review (0038, 0020): an admin for the people they manage, and Rococo, any review; the
// person, or someone who leads them, only a month (a monthly cycle of their company that is open),
// opened blank. A scored review is an admin's to open.
function mayOpenReview(cycleId: string, companyId: string, employeeId: string): boolean {
  const s = standing(companyId, employeeId);
  if (s.rococo || (s.member && s.manages)) return true;
  const cycle = cycles.find((c) => c.id === cycleId);
  const openMonth = cycle !== undefined && cycle.company_id === s.me.company_id && cycle.cadence === "monthly" && cycle.status === "open";
  return s.member && openMonth && (s.own || s.leads);
}
export async function ensureReview(cycleId: string, companyId: string, employeeId: string): Promise<Review> {
  const existing = reviews.find((r) => r.cycle_id === cycleId && r.employee_id === employeeId);
  if (existing && canReadReview(existing)) return existing;
  if (!existing && cycles.find((c) => c.id === cycleId)?.status === "closed") throw new Error(CLOSED_CYCLE_MESSAGE);
  if (omitted(cycleId, employeeId)) throw new Error("This person is not part of this cycle. Add them back on the cycle page first.");
  if (!mayOpenReview(cycleId, companyId, employeeId)) throw new Error(rlsRefusal("reviews"));
  // The insert ignored the duplicate and the read that follows finds nothing the reader may see.
  if (existing) throw new Error("That review could not be opened. Reload the page and try again.");
  const created: Review = { id: nextId("review"), cycle_id: cycleId, company_id: companyId, employee_id: employeeId, status: "not_started", previous_status: null, manager_feedback: null, peer_feedback: null, client_feedback: null, employee_reflection: null, reviewer_id: null, completed_at: null, pillar_snapshot: null, gsr_score: null, support_discussion: null, started_on: null, done_on: null, created_at: now(), updated_at: now() };
  reviews.push(created);
  return created;
}
export type ReviewPatch = Partial<Pick<Review, "status" | "previous_status" | "manager_feedback" | "peer_feedback" | "client_feedback" | "employee_reflection" | "reviewer_id" | "completed_at" | "gsr_score" | "support_discussion">>;
// What the person writes on their own review in a cycle; everything else is an admin's
// (guard_review_employee_fields, 0049).
const PERSON_WRITES: ReadonlyArray<keyof ReviewPatch> = ["employee_reflection", "support_discussion"];
export async function updateReview(id: string, patch: ReviewPatch): Promise<Review> {
  const before = reviews.find((r) => r.id === id);
  // A GSR on demand (0047) is a reviews row too, held by mocks/gsrOnDemand.ts; its page writes only
  // its opening discussion here.
  if (!before && mockGsrStatus(id) !== null && Object.keys(patch).every((key) => key === "support_discussion")) {
    return patchMockGsrDiscussion(id, patch.support_discussion ?? null) as unknown as Review;
  }
  if (before) {
    // "The person reflects, admins change for the people they manage" (0038): anyone else's update
    // reaches no row. A leader who is not an admin reaches a GSR on demand only (0047), never a
    // review in a cycle.
    const s = standing(before.company_id, before.employee_id);
    if (!s.rococo && !s.own && !(s.member && s.manages)) throw new Error(NOT_CHANGED_MESSAGE);
    // Below an admin of the company, the person changes their reflection and opening discussion
    // and nothing else (0049).
    if (!s.admin && changedKeys(before, patch).some((key) => !PERSON_WRITES.includes(key))) {
      throw new Error("Only admins can edit review scores, status, and feedback.");
    }
  }
  // A signed-off review stays signed off while its cycle is closed (0039).
  if (before?.status === "complete" && patch.status !== undefined && patch.status !== "complete" && cycles.find((c) => c.id === before.cycle_id)?.status === "closed") {
    throw new Error(CLOSED_CYCLE_MESSAGE);
  }
  // Nobody signs off a review for someone left out of its cycle (0034).
  if (before && before.status !== "complete" && patch.status === "complete" && before.cycle_id !== null && omitted(before.cycle_id, before.employee_id)) {
    throw new Error("This person is not part of this cycle. Add them back on the cycle page first.");
  }
  // A signed-off review keeps its opening discussion until it is reopened (0029 and 0035).
  if (before?.status === "complete" && (patch.status === undefined || patch.status === "complete") && patch.support_discussion !== undefined && patch.support_discussion !== before.support_discussion) {
    throw new Error("This review is signed off. Reopen it to change it.");
  }
  const next = patchIn(reviews, id, { ...patch, updated_at: now() });
  // The database keeps the pillars a review was signed off with, and lets them go on reopen
  // (0022); the mock does the same.
  if (before && before.status !== "complete" && next.status === "complete") {
    next.pillar_snapshot = pillars
      .filter((p) => p.company_id === next.company_id && p.is_active)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map(({ id: pillarId, name, weight, scoring_type, rating_scale_max, required_goals }) => ({ id: pillarId, name, weight, scoring_type, rating_scale_max, required_goals }));
  } else if (next.status !== "complete") {
    next.pillar_snapshot = null;
  }
  // Only a completed review carries a locked month score; reopening lets it go (0023).
  if (next.status !== "complete") next.gsr_score = null;
  // The database freezes the person's current impact ratings into the review's rows on the
  // transition to complete (0017); the mock does the same so the page tests see it.
  if (before && before.status !== "complete" && next.status === "complete") {
    for (const impact of impactScores.filter((x) => x.employee_id === next.employee_id && x.company_id === next.company_id)) {
      const criterion = criteria.find((c) => c.id === impact.criterion_id);
      const pillar = pillars.find((p) => p.id === impact.pillar_id);
      if (!criterion?.is_active || !pillar?.is_active || pillar.scoring_type !== "rating") continue;
      const row = scores.find((x) => x.review_id === id && x.criterion_id === impact.criterion_id);
      if (row) patchIn(scores, row.id, { rating: impact.rating, updated_at: now() });
      else scores.push({ id: nextId("score"), review_id: id, company_id: next.company_id, pillar_id: impact.pillar_id, criterion_id: impact.criterion_id, label: null, rating: impact.rating, target: null, actual: null, notes: null, sort_order: 0, created_at: now(), updated_at: now() });
    }
  }
  return next;
}

export async function listReviewScores(reviewId: string): Promise<ReviewScore[]> {
  return scores.filter((s) => s.review_id === reviewId);
}
export async function listScoresForReviews(reviewIds: string[]): Promise<ReviewScore[]> {
  return scores.filter((s) => reviewIds.includes(s.review_id));
}
export type ScoreInput = { review_id: string; company_id: string; pillar_id: string; criterion_id?: string | null; label?: string | null; rating?: number | null; target?: number | null; actual?: number | null; notes?: string | null; sort_order?: number };
export async function createScore(input: ScoreInput): Promise<ReviewScore> {
  const created: ReviewScore = { id: nextId("score"), criterion_id: null, label: null, rating: null, target: null, actual: null, notes: null, sort_order: 0, created_at: now(), updated_at: now(), ...input };
  scores.push(created);
  return created;
}
export async function updateScore(id: string, patch: Partial<Pick<ReviewScore, "label" | "rating" | "target" | "actual" | "notes" | "sort_order">>): Promise<ReviewScore> {
  return patchIn(scores, id, { ...patch, updated_at: now() });
}
export async function deleteScore(id: string): Promise<void> {
  removeFrom(scores, id);
}

// "The person and those who see them read" (0038), as for reviews.
export async function listGoals(companyId: string, employeeId?: string): Promise<Goal[]> {
  dropGoalsOfDeletedGsrs();
  return goals.filter((g) => g.company_id === companyId && (!employeeId || g.employee_id === employeeId) && standing(g.company_id, g.employee_id).sees);
}

// Who adds a goal, and what a changed goal must still be (0038): Rococo; the person, in their own
// company; an admin for the people they manage; someone who leads the person, a monthly goal only.
function mayHoldGoal(goal: Pick<Goal, "company_id" | "employee_id" | "scope">): boolean {
  const s = standing(goal.company_id, goal.employee_id);
  return s.rococo || (s.member && (s.own || s.manages || (goal.scope === "cycle" && s.leads)));
}
// Who reaches a goal to change or remove it (0038); anyone else's write reaches no row.
function reachesGoal(goal: Goal): boolean {
  const s = standing(goal.company_id, goal.employee_id);
  return s.rococo || s.own || (s.member && (s.manages || (goal.scope === "cycle" && s.leads)));
}

// guard_goal_frozen as 0055 left it, word for word: someone outside the month's company hears row
// level security; a closed month, a locked one (its review complete, a GSR month or a scored one)
// and a person left out of it keep their goals; a done GSR on demand keeps its goals. The months and
// the people are those before and after the write. An update that changes only the outcome note
// passes, since carrying a goal forward writes it on a closed month's goal.
function refuseFrozenGoal(companyId: string, before: Goal | null, after: Pick<Goal, "cycle_id" | "review_id" | "employee_id"> | null): void {
  const months = [before?.cycle_id, after?.cycle_id].filter((id): id is string => !!id);
  const people = [before?.employee_id, after?.employee_id].filter((id): id is string => !!id);
  const me = personaIn(companyId);
  const monthRows = cycles.filter((c) => months.includes(c.id));
  if (!me.is_rococo_admin && monthRows.some((c) => c.company_id !== me.company_id)) throw new Error(rlsRefusal("goals"));
  if (monthRows.some((c) => c.status === "closed")) throw new Error("This review cycle is closed. Reopen it to change its goals.");
  const locked = reviews.some(
    (r) => r.cycle_id !== null && months.includes(r.cycle_id) && people.includes(r.employee_id) && r.status === "complete" && (r.gsr_score !== null || cycles.find((c) => c.id === r.cycle_id)?.kind === "gsr"),
  );
  if (locked) throw new Error("This month's GSR is locked in. Reopen the review to change its goals.");
  if (cycleOmissions.some((o) => months.includes(o.cycle_id) && people.includes(o.employee_id))) {
    throw new Error("This person is not part of this month's GSRs. Add them back to change its goals.");
  }
  if (inDoneGsr(before?.review_id) || inDoneGsr(after?.review_id)) throw new Error(GSR_DONE_GOALS);
}

// guard_goal_owner (0047): below an admin of the company, the person does not remove a goal
// someone else set for them, nor change what it is.
const GOAL_IDENTITY: ReadonlyArray<keyof Goal> = ["title", "description", "kind", "is_focus", "cycle_id", "scope", "year", "review_id"];
function setForThem(goal: Goal): boolean {
  const s = standing(goal.company_id, goal.employee_id);
  return s.own && !s.admin && goal.created_by !== null && goal.created_by !== goal.employee_id;
}
export type GoalInput = { company_id: string; employee_id: string; title: string; kind: GoalKind; is_focus?: boolean; cycle_id?: string | null; review_id?: string | null; description?: string | null; status?: GoalStatus; action_steps?: ActionStep[]; progress?: number; scope?: GoalScope; year?: number | null; carried_from_goal_id?: string | null; outcome_note?: string | null; sort_order?: number };
// Who set the goal is stamped as the database stamps it (guard_goal_owner): the person signed in,
// or, for a goal carried forward, whoever set the one it came from.
export async function createGoal(input: GoalInput): Promise<Goal> {
  const draft: Goal = { id: nextId("goal"), is_focus: false, cycle_id: null, review_id: null, description: null, status: "not_started", action_steps: [], progress: 0, scope: "cycle", year: null, carried_from_goal_id: null, outcome_note: null, sort_order: 0, created_by: null, created_at: now(), updated_at: now(), ...input };
  refuseFrozenGoal(draft.company_id, null, draft);
  if (!mayHoldGoal(draft)) throw new Error(rlsRefusal("goals"));
  const source = goals.find((g) => g.id === draft.carried_from_goal_id && g.employee_id === draft.employee_id);
  const created: Goal = { ...draft, created_by: source ? source.created_by : personaIn(draft.company_id).id };
  goals.push(created);
  return created;
}
export async function updateGoal(id: string, patch: Partial<Omit<GoalInput, "company_id" | "employee_id">>): Promise<Goal> {
  const before = goals.find((g) => g.id === id);
  if (!before || !reachesGoal(before)) throw new Error(NOT_CHANGED_MESSAGE);
  const changed = changedKeys(before, patch as Partial<Goal>);
  if (changed.some((key) => key !== "outcome_note")) refuseFrozenGoal(before.company_id, before, { ...before, ...patch } as Goal);
  if (setForThem(before) && changed.some((key) => GOAL_IDENTITY.includes(key))) {
    throw new Error("This goal was set for you, so only an admin can change what it is. You can still move its completion, tick its steps and add notes.");
  }
  if (!mayHoldGoal({ ...before, ...patch } as Goal)) throw new Error(rlsRefusal("goals"));
  return patchIn(goals, id, { ...patch, updated_at: now() } as Partial<Goal>);
}
export async function deleteGoal(id: string): Promise<void> {
  const before = goals.find((g) => g.id === id);
  if (!before || !reachesGoal(before)) throw new Error(NOT_CHANGED_MESSAGE);
  refuseFrozenGoal(before.company_id, before, null);
  if (setForThem(before)) throw new Error("This goal was set for you, so only an admin can remove it.");
  removeFrom(goals, id);
}

// guard_goal_note_frozen as 0055 left it, word for word: someone outside the goal's company hears
// row level security; a closed month, a locked one and a person left out of it keep the notes on
// its goals, and so does a done GSR on demand.
function refuseFrozenNote(goal: Goal): void {
  const me = personaIn(goal.company_id);
  if (!me.is_rococo_admin && me.company_id !== goal.company_id) throw new Error(rlsRefusal("goal_notes"));
  const month = cycles.find((c) => c.id === goal.cycle_id);
  if (month?.status === "closed") throw new Error("This review cycle is closed. Reopen it to change its notes.");
  const review = month ? reviews.find((r) => r.cycle_id === month.id && r.employee_id === goal.employee_id) : undefined;
  if (month && review?.status === "complete" && (review.gsr_score !== null || month.kind === "gsr")) {
    throw new Error("This month's GSR is locked in. Reopen the review to change its notes.");
  }
  if (month && omitted(month.id, goal.employee_id)) throw new Error("This person is not part of this month's GSRs. Add them back to change its notes.");
  if (inDoneGsr(goal.review_id)) throw new Error(GSR_DONE_NOTES);
}
// "Authors edit their goal notes" and "Authors delete their goal notes" (0021): the author, or the
// person for a note carried over with no author. Anyone else's write reaches no row.
function authoredNote(noteId: string): { note: GoalNote; goal: Goal | undefined } {
  const note = goalNotes.find((n) => n.id === noteId);
  if (!note) throw new Error(NOT_CHANGED_MESSAGE);
  const me = personaIn(note.company_id);
  if (!me.is_active || (note.author_id !== me.id && !(note.author_id === null && note.employee_id === me.id))) throw new Error(NOT_CHANGED_MESSAGE);
  return { note, goal: goals.find((g) => g.id === note.goal_id) };
}
const monthlyGoal = (goalId: string) => goals.find((g) => g.id === goalId)?.scope === "cycle";

// "The owner reads, those who see them read monthly notes" (0038): a yearly or BHAG goal's notes are
// the person's alone, Rococo and the company's owner included.
export async function listGoalNotes(companyId: string, employeeId: string): Promise<GoalNote[]> {
  return goalNotes
    .filter((n) => n.company_id === companyId && n.employee_id === employeeId)
    .filter((n) => {
      const s = standing(n.company_id, n.employee_id);
      return s.own || (monthlyGoal(n.goal_id) && s.sees);
    })
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}
export type GoalNoteInput = { goal_id: string; company_id: string; employee_id: string; author_id: string; body: string };
// Stamped the way the database stamps it: the goal decides the company and the person, the session
// decides the author, the clock decides the date. "The owner and their leaders add notes" (0038):
// the person on any goal of theirs; Rococo, a full-scope admin or someone who leads them on a
// monthly goal only.
export async function createGoalNote(input: GoalNoteInput): Promise<GoalNote> {
  const goal = goals.find((g) => g.id === input.goal_id);
  if (!goal) throw new Error("That goal does not exist.");
  refuseFrozenNote(goal);
  const s = standing(goal.company_id, goal.employee_id);
  if (!((s.own && s.member) || (goal.scope === "cycle" && (s.full || s.leads)))) throw new Error(rlsRefusal("goal_notes"));
  const stamp = now();
  const created: GoalNote = { id: nextId("goal-note"), ...input, company_id: goal.company_id, employee_id: goal.employee_id, author_id: s.me.id, created_at: stamp, updated_at: stamp };
  goalNotes.push(created);
  return created;
}
// The suite's clock stands still, so an edit is stamped a second on to read as later than the
// note it changes, the way it always is in the database.
export async function updateGoalNote(id: string, body: string): Promise<GoalNote> {
  const { goal } = authoredNote(id);
  if (goal) refuseFrozenNote(goal);
  return patchIn(goalNotes, id, { body, updated_at: new Date(Date.now() + 1000).toISOString() });
}
export async function deleteGoalNote(id: string): Promise<void> {
  const { goal } = authoredNote(id);
  if (goal) refuseFrozenNote(goal);
  removeFrom(goalNotes, id);
}

function omitted(cycleId: string, employeeId: string): boolean {
  return cycleOmissions.some((o) => o.cycle_id === cycleId && o.employee_id === employeeId);
}
export async function listCycleOmissions(companyId: string): Promise<CycleOmission[]> {
  return cycleOmissions.filter((o) => o.company_id === companyId);
}
export type OmissionInput = { cycle_id: string; employee_id: string; company_id: string; reason: string | null };
// Stamped and refused the way the database does it (0034): the cycle decides the company, a
// closed cycle keeps its roster, and a signed-off review has to be reopened first.
export async function omitFromCycle(input: OmissionInput): Promise<CycleOmission> {
  const cycle = cycles.find((c) => c.id === input.cycle_id);
  if (!cycle) throw new Error("That review cycle does not exist.");
  if (cycle.status === "closed") throw new Error("This review cycle is closed. Reopen it to change who is in it.");
  if (reviews.some((r) => r.cycle_id === input.cycle_id && r.employee_id === input.employee_id && r.status === "complete")) {
    throw new Error("Their review in this cycle is signed off. Reopen it before leaving them out.");
  }
  if (omitted(input.cycle_id, input.employee_id)) throw new Error("They are already left out of this cycle.");
  const created: CycleOmission = { cycle_id: input.cycle_id, employee_id: input.employee_id, company_id: cycle.company_id, reason: input.reason?.trim() || null, omitted_by: null, created_at: now() };
  cycleOmissions.push(created);
  return created;
}
export async function addBackToCycle(cycleId: string, employeeId: string): Promise<void> {
  const cycle = cycles.find((c) => c.id === cycleId);
  if (cycle?.status === "closed") throw new Error("This review cycle is closed. Reopen it to change who is in it.");
  const index = cycleOmissions.findIndex((o) => o.cycle_id === cycleId && o.employee_id === employeeId);
  if (index === -1) throw new Error(NOT_CHANGED_MESSAGE);
  cycleOmissions.splice(index, 1);
}

// A yearly or BHAG goal's private steps are its owner's alone, for every operation, with no admin
// branch (0021). stamp_goal_private takes the company and the person from the goal and refuses a
// monthly goal, whose steps stay on the goal where the review reads them.
export async function listGoalPrivate(companyId: string, employeeId: string): Promise<GoalPrivate[]> {
  return goalPrivate.filter((row) => row.company_id === companyId && row.employee_id === employeeId && standing(row.company_id, row.employee_id).own);
}
export async function saveGoalSteps(input: { goal_id: string; company_id: string; employee_id: string; action_steps: ActionStep[] }): Promise<GoalPrivate> {
  const goal = goals.find((g) => g.id === input.goal_id);
  if (!goal) throw new Error("That goal does not exist.");
  if (goal.scope === "cycle") throw new Error("A monthly goal keeps its action steps on the goal, where the review reads them.");
  const s = standing(goal.company_id, goal.employee_id);
  if (!s.own || !s.member) throw new Error(rlsRefusal("goal_private"));
  input = { ...input, company_id: goal.company_id, employee_id: goal.employee_id };
  const existing = goalPrivate.find((row) => row.goal_id === input.goal_id);
  if (existing) {
    existing.action_steps = input.action_steps.map((step) => ({ ...step }));
    existing.updated_at = now();
    return existing;
  }
  const created: GoalPrivate = { ...input, action_steps: input.action_steps.map((step) => ({ ...step })), created_at: now(), updated_at: now() };
  goalPrivate.push(created);
  return created;
}

export async function listCompanyGoals(companyId: string, year: number): Promise<CompanyGoal[]> {
  return companyGoals.filter((g) => g.company_id === companyId && g.year === year);
}
export type CompanyGoalInput = Pick<CompanyGoal, "company_id" | "year" | "name"> & Partial<Pick<CompanyGoal, "target_display" | "current_display" | "target_numeric" | "current_numeric" | "is_hit" | "sort_order">>;
export async function createCompanyGoal(input: CompanyGoalInput): Promise<CompanyGoal> {
  const created: CompanyGoal = { id: nextId("company-goal"), target_display: null, current_display: null, target_numeric: null, current_numeric: null, is_hit: false, sort_order: 0, created_at: now(), updated_at: now(), ...input };
  companyGoals.push(created);
  return created;
}
export async function updateCompanyGoal(id: string, patch: Partial<Omit<CompanyGoalInput, "company_id">>): Promise<CompanyGoal> {
  return patchIn(companyGoals, id, { ...patch, updated_at: now() } as Partial<CompanyGoal>);
}
export async function deleteCompanyGoal(id: string): Promise<void> {
  removeFrom(companyGoals, id);
}

export async function listImpactScores(companyId: string, employeeId?: string): Promise<ImpactScore[]> {
  return impactScores.filter((i) => i.company_id === companyId && (!employeeId || i.employee_id === employeeId));
}
export type ImpactScoreInput = { employee_id: string; criterion_id: string; rating: number; note?: string | null; set_by?: string | null };
export async function upsertImpactScore(input: ImpactScoreInput): Promise<ImpactScore> {
  // The inherit trigger stamps company and pillar from the criterion and refuses a rating off
  // the pillar's scale; so does this, so a page behaves here the way it will in production.
  const criterion = criteria.find((c) => c.id === input.criterion_id);
  if (!criterion) throw new Error("That criterion does not exist.");
  const pillar = pillars.find((p) => p.id === criterion.pillar_id)!;
  if (input.rating < 1 || input.rating > pillar.rating_scale_max) throw new Error(`The rating must be between 1 and ${pillar.rating_scale_max}.`);
  const existing = impactScores.find((i) => i.employee_id === input.employee_id && i.criterion_id === input.criterion_id);
  if (existing) return patchIn(impactScores, existing.id, { rating: input.rating, note: input.note ?? existing.note, set_by: input.set_by ?? existing.set_by, updated_at: now() });
  const created: ImpactScore = {
    id: nextId("impact"),
    company_id: criterion.company_id,
    employee_id: input.employee_id,
    pillar_id: criterion.pillar_id,
    criterion_id: input.criterion_id,
    rating: input.rating,
    note: input.note ?? null,
    set_by: input.set_by ?? null,
    created_at: now(),
    updated_at: now(),
  };
  impactScores.push(created);
  return created;
}
