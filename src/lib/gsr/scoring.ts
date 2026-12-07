// The GSR scoring engine, ported from the Klasik Executive Dashboard's computeImpactScore
// and made configurable. Pure functions, no React, no Supabase, fully unit tested.
//
// Klasik's fixed formula was: Deliverables 50% (average of actual/target per group, each
// capped at 100%), Brand 25% (average rating / 5), Values 25% (average rating / 5). Here
// every company defines its own pillars, weights, scoring type, and rating scale, and the
// arithmetic is the same:
//   pillar score  = rating pillars:       average(rating) / scale_max * 100
//                   line-item pillars:    average(min(actual / target, 1)) * 100
//   overall       = sum(pillar score * weight) / sum(weights of active pillars)
//                   (no overall at all when those weights total 0)
// An unscored pillar contributes 0 (faithful to the original tool: an incomplete review
// reads low, never high); `complete` and per-pillar item counts let the UI say so.
//
// One exception: a 'gsr_goals' pillar with nothing scored is left out of the review, and the
// other pillars carry its weight. Its line item exists only once an admin has locked a month in,
// and a GSR score is never applied before then (Justin's rule), so an empty quarter, a quarter
// the person was left out of, or one whose months are not locked yet, adds nothing rather than
// a zero. Every other pillar keeps the rule above.
//
// Three kinds of line-item pillar share that arithmetic and differ only in where the line items
// come from: 'deliverables' are typed into the review (label, target, actual);
// 'deliverables_module' is one line item the app writes at sign-off from the deliverables module
// (lib/gsr/deliverables.ts: two points a task); and 'gsr_goals' is one line item written at
// sign-off from the Goal Setting Reviews inside the period (lib/gsr/goals.ts: each month's
// required goals). Each module stays its own implementation, and nothing moved mid-review moves
// the review until it is completed.
//
// A completed review is also scored with the pillars it was signed off with (pillarsForReview),
// so a weight changed or a pillar added later never moves a score of record.
//
// Ratings themselves live on the person (impact_scores) between reviews. An open review scores
// its rating pillars from that working copy; a completed review scores from the rows frozen into
// it at sign-off. scoreInputsForReview is the one place that chooses.
export type ScoringType = "rating" | "deliverables" | "deliverables_module" | "gsr_goals";

// One impact score: a person's current rating on one criterion.
export interface ImpactInput {
  pillar_id: string;
  criterion_id: string;
  rating: number;
}

export interface PillarConfig {
  id: string;
  name: string;
  weight: number;
  scoring_type: ScoringType;
  rating_scale_max: number;
  is_active?: boolean;
}

export interface ScoreInput {
  pillar_id: string;
  criterion_id?: string | null;
  rating?: number | null;
  target?: number | null;
  actual?: number | null;
}

interface PillarResult {
  pillarId: string;
  name: string;
  weight: number;
  scoringType: ScoringType;
  // 0..100, or null when nothing in the pillar has been scored yet.
  score: number | null;
  scoredItems: number;
  // For rating pillars: how many criteria exist (when the caller knows); for deliverable
  // pillars: the number of line items entered.
  totalItems: number;
  // A Monthly GSRs pillar with nothing scored: out of this review's weight total (see above).
  leftOut: boolean;
}

export interface ReviewScoreResult {
  // 0..100, or null when no applied pillar carries any weight: there is nothing to weigh the
  // pillars by, so there is no score, never a normalized zero.
  overall: number | null;
  weightTotal: number;
  pillars: PillarResult[];
  // True when every active pillar has at least one scored item.
  complete: boolean;
}

export type ScoreBand = "strong" | "solid" | "developing" | "needs_attention";

// Every score a screen shows or the database stores rounds here, half up on its decimal value. A
// share worked out in floating point lands a hair under the half it means: 113 of 200 is 56.5, but
// (113 / 200) * 100 is 56.49999999999999, and Math.round took that to 56. Twelve significant
// digits is far past any score's precision and well clear of the error, so the half is read as the
// half before it rounds.
export function roundScore(x: number): number {
  return Math.round(Number(x.toPrecision(12)));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function activePillars<T extends PillarConfig>(pillars: T[]): T[] {
  return pillars.filter((p) => p.is_active !== false);
}

export function weightTotal(pillars: PillarConfig[]): number {
  return activePillars(pillars).reduce((sum, p) => sum + (isFiniteNumber(p.weight) ? p.weight : 0), 0);
}

// One line item's achievement, the step every line-item pillar averages: actual over target,
// held at 1. Null when the item has no target or no actual yet, so it is not scored.
export function lineItemAchievement(item: { target?: number | null; actual?: number | null }): number | null {
  if (!isFiniteNumber(item.target) || item.target <= 0 || !isFiniteNumber(item.actual)) return null;
  return Math.min(item.actual / item.target, 1);
}

// The same achievement as the whole percent a screen shows beside a line item or a figure that
// becomes one (the deliverables module's, the months' GSR scores), so a screen never works the
// division out for itself.
export function lineItemPercent(item: { target?: number | null; actual?: number | null }): number | null {
  const achievement = lineItemAchievement(item);
  return achievement === null ? null : roundScore(achievement * 100);
}

// Score one pillar from the score rows that belong to it. Null when nothing is scored.
export function pillarScore(pillar: PillarConfig, scores: ScoreInput[]): number | null {
  const own = scores.filter((s) => s.pillar_id === pillar.id);
  if (pillar.scoring_type !== "rating") {
    const achieved = own.map(lineItemAchievement).filter(isFiniteNumber);
    if (achieved.length === 0) return null;
    const achievement = achieved.reduce((sum, a) => sum + a, 0) / achieved.length;
    return clamp(achievement * 100, 0, 100);
  }
  const scale = isFiniteNumber(pillar.rating_scale_max) && pillar.rating_scale_max > 0 ? pillar.rating_scale_max : 5;
  const rated = own.filter((s) => isFiniteNumber(s.rating));
  if (rated.length === 0) return null;
  // Each rating is held to the scale before averaging. A company that lowers a pillar's scale
  // keeps the ratings given on the old one, and an unclamped 8 on a 1 to 5 scale would cover for
  // a 2 beside it, reading 100% on the pillar.
  const average = rated.reduce((sum, s) => sum + clamp(s.rating as number, 0, scale), 0) / rated.length;
  return clamp((average / scale) * 100, 0, 100);
}

export function computeReviewScore(
  pillars: PillarConfig[],
  scores: ScoreInput[],
  criteriaCount: Record<string, number> = {},
): ReviewScoreResult {
  const active = activePillars(pillars);
  const results: PillarResult[] = active.map((pillar) => {
    const own = scores.filter((s) => s.pillar_id === pillar.id);
    const score = pillarScore(pillar, own);
    const scoredItems =
      pillar.scoring_type !== "rating"
        ? own.filter((s) => isFiniteNumber(s.target) && s.target > 0 && isFiniteNumber(s.actual)).length
        : own.filter((s) => isFiniteNumber(s.rating)).length;
    const totalItems =
      pillar.scoring_type !== "rating" ? own.length : (criteriaCount[pillar.id] ?? own.length);
    return {
      pillarId: pillar.id,
      name: pillar.name,
      weight: pillar.weight,
      scoringType: pillar.scoring_type,
      score,
      scoredItems,
      totalItems,
      leftOut: pillarLeftOut(pillar, score),
    };
  });

  const applied = results.filter((r) => !r.leftOut);
  const total = weightTotal(active.filter((pillar) => applied.some((r) => r.pillarId === pillar.id)));
  const weighted = applied.reduce((sum, r) => sum + (r.score ?? 0) * r.weight, 0);
  const overall = total > 0 ? roundScore(weighted / total) : null;
  return {
    overall,
    weightTotal: total,
    pillars: results,
    complete: applied.length > 0 && applied.every((r) => r.score !== null),
  };
}

// Whether a pillar sits out this review: a Monthly GSRs pillar with no locked month to score.
export function pillarLeftOut(pillar: Pick<PillarConfig, "scoring_type">, score: number | null): boolean {
  return pillar.scoring_type === "gsr_goals" && score === null;
}

// Whether a set of rows scores anything at all: a rating, or a line item with a target and an
// actual. A notes-only row is not a score, and a review that carries only those is unscored.
export function hasScoredItem(scores: ScoreInput[]): boolean {
  return scores.some((s) => isFiniteNumber(s.rating) || (isFiniteNumber(s.target) && s.target > 0 && isFiniteNumber(s.actual)));
}

// Active criteria per pillar, the denominator a rating pillar reports progress against.
export function countCriteria(criteria: Array<{ pillar_id: string; is_active?: boolean }>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const c of criteria) {
    if (c.is_active === false) continue;
    counts[c.pillar_id] = (counts[c.pillar_id] ?? 0) + 1;
  }
  return counts;
}

// The person's impact score: their current ratings mapped into the rating pillars. Line-item
// pillars are not here, because a profile has no line items; the deliverables module carries its
// own figure. Weights are renormalised across the rating pillars, so the overall is a share of
// what a profile can score at all. Retired criteria are ignored, so a criterion a company stopped
// using can leave the number.
export function scoreProfile(
  pillars: PillarConfig[],
  criteria: Array<{ id: string; pillar_id: string; is_active?: boolean }>,
  impact: ImpactInput[],
): ReviewScoreResult {
  const active = new Set(criteria.filter((c) => c.is_active !== false).map((c) => c.id));
  const inputs: ScoreInput[] = impact
    .filter((i) => active.has(i.criterion_id))
    .map((i) => ({ pillar_id: i.pillar_id, criterion_id: i.criterion_id, rating: i.rating }));
  return computeReviewScore(
    pillars.filter((p) => p.scoring_type === "rating"),
    inputs,
    countCriteria(criteria),
  );
}

// What scores a review right now. A completed review scores from its own rows, frozen at
// sign-off, so its number never moves afterwards. An open review scores its rating pillars from
// the person's current impact scores, the working copy the meeting trues up, and its line-item
// pillars from whatever line items it carries. The notes-only rating rows an open review keeps
// for its criteria are dropped, since they carry no rating.
export function scoreInputsForReview(
  review: { status: string },
  reviewScores: ScoreInput[],
  impact: ImpactInput[],
  criteria: Array<{ id: string; is_active?: boolean }>,
): ScoreInput[] {
  if (review.status === "complete") return reviewScores;
  const active = new Set(criteria.filter((c) => c.is_active !== false).map((c) => c.id));
  return [
    ...reviewScores.filter((s) => !s.criterion_id),
    ...impact.filter((i) => active.has(i.criterion_id)).map((i) => ({ pillar_id: i.pillar_id, criterion_id: i.criterion_id, rating: i.rating })),
  ];
}

// The pillars a review is scored with. A completed review keeps the pillars and weights it was
// signed off with (0022); an open review reads today's, as does one completed before reviews
// kept them. Every screen that puts a number on a review asks this first.
export function pillarsForReview(review: { status: string; pillar_snapshot?: PillarConfig[] | null }, pillars: PillarConfig[]): PillarConfig[] {
  return review.status === "complete" && review.pillar_snapshot ? review.pillar_snapshot : pillars;
}

// What a pillar's bar says on a signed-off review when its own figure would mislead, or undefined
// to show the figure. A Monthly GSRs pillar signed off with no month locked in carries no line
// item, so its score is null and it sat out of the score of record (pillarLeftOut), the other
// pillars carrying its weight. "Not scored" there reads as if the review were unfinished; this
// says why it is empty. The review page and My reviews both draw these bars, so both ask here and
// say the same thing. A company whose GSRs are on demand (companies.gsr_mode, 0047) has no months:
// there the pillar sat out because no GSR was done in the period. The format defaults to periods,
// so a caller that does not pass it reads exactly as before.
export function signedOffBarDetail(
  review: { status: string },
  pillar: { scoringType?: ScoringType; score: number | null },
  gsrMode: "periods" | "on_demand" = "periods",
): string | undefined {
  if (!(review.status === "complete" && pillar.scoringType === "gsr_goals" && pillar.score === null)) return undefined;
  return gsrMode === "on_demand" ? "No GSR done" : "No month locked in";
}

// Team average over reviews that have any score at all; null for an unscored team.
export function averageScore(values: Array<number | null | undefined>): number | null {
  const present = values.filter(isFiniteNumber);
  if (present.length === 0) return null;
  return roundScore(present.reduce((sum, v) => sum + v, 0) / present.length);
}

// Bands match the color breaks of the original impact ring (80 / 60 / 40).
export function scoreBand(score: number): ScoreBand {
  if (score >= 80) return "strong";
  if (score >= 60) return "solid";
  if (score >= 40) return "developing";
  return "needs_attention";
}
