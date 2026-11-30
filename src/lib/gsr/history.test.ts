// Pins how a person's review history is ordered and which review carries the score of
// record: open reviews and locked months never do.
import { describe, expect, it } from "vitest";
import { NO_GSR_PILLAR, latestScoredReview, previousCompletedReview, reviewHistory, signedOffGsrLine } from "./history.ts";
import type { GsrPillar, Review, ReviewCycle, ReviewScore } from "../../types/database.ts";

const cycle = (id: string, start: string, end: string, cadence = "monthly"): ReviewCycle =>
  ({ id, name: id, cadence, period_start: start, period_end: end, status: "open" }) as ReviewCycle;
const review = (id: string, cycleId: string, status = "in_progress", completedAt: string | null = null): Review =>
  ({ id, cycle_id: cycleId, status, completed_at: completedAt }) as Review;

const pillars: GsrPillar[] = [
  { id: "p1", name: "Deliverables", weight: 100, scoring_type: "rating", sort_order: 1 } as GsrPillar,
];
const score = (reviewId: string): ReviewScore =>
  ({ id: `${reviewId}-s`, review_id: reviewId, pillar_id: "p1", criterion_id: "c1", rating: 4 }) as ReviewScore;

describe("review history", () => {
  // The quarter and the month inside it start on the same day four times a year, and until the
  // order was total it was row creation time that decided which review a person's screens
  // called their latest.
  const quarter = cycle("Q3 2026", "2026-07-01", "2026-09-30", "quarterly");
  const july = cycle("July 2026", "2026-07-01", "2026-07-31");
  const cycles = [quarter, july];
  const reviews = [review("r-quarter", "Q3 2026"), review("r-july", "July 2026")];

  it("puts the shorter period first when two cycles start the same day, whatever the row order", () => {
    const forward = reviewHistory(reviews, cycles, pillars, []).map((r) => r.review.id);
    const back = reviewHistory([...reviews].reverse(), cycles, pillars, []).map((r) => r.review.id);
    expect(forward).toEqual(["r-july", "r-quarter"]);
    expect(back).toEqual(forward);
  });

  it("finds the newest review that carries a score, not just the newest review", () => {
    // The July row is a Goal Setting Review: it leads the history and has nothing to score.
    const signedOff = [review("r-quarter", "Q3 2026", "complete", "2026-09-30T17:00:00Z"), review("r-july", "July 2026")];
    const rows = reviewHistory(signedOff, cycles, pillars, [score("r-quarter")]);
    expect(rows[0].review.id).toBe("r-july");
    expect(rows[0].result).toBeNull();
    expect(latestScoredReview(rows)?.review.id).toBe("r-quarter");
    expect(latestScoredReview(rows)?.result?.overall).not.toBeNull();
  });

  it("gives an open review no score of record, whatever rows it carries", () => {
    // Ratings live on the person until sign-off, so an open review's rows are never the whole
    // picture: a number built from them would read low and be featured over a finished one.
    const rows = reviewHistory(reviews, cycles, pillars, [score("r-quarter")]);
    expect(rows.every((r) => r.result === null)).toBe(true);
    expect(latestScoredReview(rows)).toBeNull();
  });

  it("never scores a locked month on the ratings the database froze into it", () => {
    // Locking a month in flips its review to complete, and 0017 copies the person's ratings into
    // it like any sign-off. The month's number is its GSR score, so it is not a scored review and
    // never becomes the latest score over the quarter it sits in.
    const locked = [
      review("r-quarter", "Q3 2026", "complete", "2026-09-30T17:00:00Z"),
      review("r-july", "July 2026", "complete", "2026-10-02T17:00:00Z"),
    ];
    const rows = reviewHistory(locked, cycles, pillars, [score("r-quarter"), score("r-july")]);
    expect(rows.find((r) => r.review.id === "r-july")?.result).toBeNull();
    expect(latestScoredReview(rows)?.review.id).toBe("r-quarter");
  });

  it("does not count a completed review whose rows carry only notes", () => {
    const notesOnly = { id: "r-quarter-n", review_id: "r-quarter", pillar_id: "p1", criterion_id: "c1", rating: null, notes: "Talked it through." } as unknown as ReviewScore;
    const rows = reviewHistory([review("r-quarter", "Q3 2026", "complete", "2026-09-30T17:00:00Z")], cycles, pillars, [notesOnly]);
    expect(rows[0].result).toBeNull();
  });

  it("picks the last signed-off scored review as the baseline, never the one being looked at", () => {
    const q2 = cycle("Q2 2026", "2026-04-01", "2026-06-30", "quarterly");
    const all = [quarter, july, q2];
    const list = [
      review("r-quarter", "Q3 2026", "complete", "2026-09-30T17:00:00Z"),
      review("r-q2", "Q2 2026", "complete", "2026-06-30T17:00:00Z"),
      review("r-july", "July 2026", "complete", "2026-07-31T17:00:00Z"),
    ];
    const rows = reviewHistory(list, all, pillars, [score("r-quarter"), score("r-q2"), score("r-july")]);
    // Looking at Q3, the baseline is Q2: the July GSR is newer but a month is not a review.
    expect(previousCompletedReview(rows, { id: "r-quarter" })?.review.id).toBe("r-q2");
    // Looking at the profile, the newest signed-off review is the baseline.
    expect(previousCompletedReview(rows)?.review.id).toBe("r-quarter");
    expect(previousCompletedReview([])).toBeNull();
  });

  it("scores a signed-off review with the pillars it was signed off with, after a re-weight", () => {
    const signedOff = {
      ...review("r-signed", "Q3 2026", "complete", "2026-10-01T00:00:00Z"),
      pillar_snapshot: [{ id: "p1", name: "Deliverables", weight: 100, scoring_type: "rating", rating_scale_max: 5, required_goals: 2 }],
    } as Review;
    const reweighted = [
      { ...pillars[0], weight: 50 },
      { id: "p2", name: "Monthly GSRs", weight: 50, scoring_type: "gsr_goals", sort_order: 2 } as GsrPillar,
    ];
    const [row] = reviewHistory([signedOff], cycles, reweighted, [score("r-signed")]);
    expect(row.result?.overall).toBe(80);
  });

  it("has no scored review to find when nothing has been scored", () => {
    expect(latestScoredReview(reviewHistory(reviews, cycles, pillars, []))).toBeNull();
    expect(latestScoredReview([])).toBeNull();
  });
});

describe("the GSR line a signed-off review keeps", () => {
  const gsrPillar = { id: "p-gsr", name: "Monthly GSRs", weight: 20, scoring_type: "gsr_goals", is_active: true } as GsrPillar;
  const all = [...pillars, gsrPillar];
  const line = (reviewId: string, pillarId = "p-gsr"): ReviewScore =>
    ({ id: `${reviewId}-${pillarId}-line`, review_id: reviewId, pillar_id: pillarId, criterion_id: null, target: 200, actual: 150 }) as ReviewScore;

  it("reads nothing while the review is open or missing, so the screen reads live", () => {
    expect(signedOffGsrLine(review("r-q3", "Q3 2026"), [line("r-q3")], all)).toBeUndefined();
    expect(signedOffGsrLine(null, [], all)).toBeUndefined();
  });

  it("reads the frozen line item once the review is complete, and null when the pillar sat out", () => {
    const done = review("r-q3", "Q3 2026", "complete", "2026-09-30T17:00:00Z");
    expect(signedOffGsrLine(done, [score("r-q3"), line("r-other"), line("r-q3")], all)).toMatchObject({ id: "r-q3-p-gsr-line", actual: 150 });
    expect(signedOffGsrLine(done, [score("r-q3")], all)).toBeNull();
  });

  it("reads the GSR pillar the review was signed off with", () => {
    const done = {
      ...review("r-q3", "Q3 2026", "complete", "2026-09-30T17:00:00Z"),
      pillar_snapshot: [{ id: "p-old", name: "Monthly GSRs", weight: 20, scoring_type: "gsr_goals", rating_scale_max: 5, required_goals: 2 }],
    } as Review;
    expect(signedOffGsrLine(done, [line("r-q3", "p-old")], all)).toMatchObject({ pillar_id: "p-old" });
  });

  it("tells a review signed off with no GSR pillar from one that left it out", () => {
    // Signed off before the company scored its GSRs: its pillars carry none, whatever today's do.
    const before = {
      ...review("r-q3", "Q3 2026", "complete", "2026-09-30T17:00:00Z"),
      pillar_snapshot: [{ id: "p1", name: "Deliverables", weight: 100, scoring_type: "rating", rating_scale_max: 5, required_goals: 2 }],
    } as Review;
    expect(signedOffGsrLine(before, [score("r-q3")], all)).toBe(NO_GSR_PILLAR);
    // Completed before pillars were kept with a review (0022): today's pillars decide.
    const older = review("r-q3", "Q3 2026", "complete", "2026-09-30T17:00:00Z");
    expect(signedOffGsrLine(older, [score("r-q3")], all)).toBeNull();
    expect(signedOffGsrLine(older, [score("r-q3")], pillars)).toBe(NO_GSR_PILLAR);
  });
});
