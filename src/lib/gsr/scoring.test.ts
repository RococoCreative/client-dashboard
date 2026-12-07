// Pins the ported Klasik scoring math: pillar weights, rating and line-item pillars, the
// unscored-is-zero rule, and scoring a signed-off review with its own pillars.
import { describe, expect, it } from "vitest";
import {
  averageScore,
  computeReviewScore,
  lineItemAchievement,
  lineItemPercent,
  pillarLeftOut,
  pillarScore,
  pillarsForReview,
  roundScore,
  scoreBand,
  signedOffBarDetail,
  weightTotal,
  type PillarConfig,
} from "./scoring.ts";

// Klasik's live configuration, exactly as seeded by 0006_seed_companies.sql.
const KLASIK: PillarConfig[] = [
  { id: "deliv", name: "Deliverables", weight: 50, scoring_type: "deliverables", rating_scale_max: 5 },
  { id: "brand", name: "Brand Impact", weight: 25, scoring_type: "rating", rating_scale_max: 5 },
  { id: "values", name: "Character & Values", weight: 25, scoring_type: "rating", rating_scale_max: 5 },
];

describe("pillarScore", () => {
  it("averages deliverable achievement with each item capped at 100%", () => {
    const score = pillarScore(KLASIK[0], [
      { pillar_id: "deliv", target: 10, actual: 8 },
      { pillar_id: "deliv", target: 20, actual: 25 },
    ]);
    expect(score).toBeCloseTo(90);
  });

  it("ignores deliverable items with no target", () => {
    const score = pillarScore(KLASIK[0], [
      { pillar_id: "deliv", target: 0, actual: 8 },
      { pillar_id: "deliv", target: null, actual: 8 },
      { pillar_id: "deliv", target: 4, actual: 2 },
    ]);
    expect(score).toBe(50);
  });

  it("scales ratings by the pillar's scale", () => {
    expect(pillarScore(KLASIK[1], [{ pillar_id: "brand", rating: 3 }, { pillar_id: "brand", rating: 4 }])).toBe(70);
    const tenPoint: PillarConfig = { ...KLASIK[1], rating_scale_max: 10 };
    expect(pillarScore(tenPoint, [{ pillar_id: "brand", rating: 7 }])).toBe(70);
  });

  it("holds each rating to the scale, so one over-scale rating cannot hide a low one", () => {
    // Rated 8 and 2 on a 1 to 10 scale, then the pillar moved to 1 to 5: the 8 counts as a 5.
    expect(pillarScore(KLASIK[1], [{ pillar_id: "brand", rating: 8 }, { pillar_id: "brand", rating: 2 }])).toBe(70);
  });

  it("returns null when nothing is scored", () => {
    expect(pillarScore(KLASIK[1], [])).toBeNull();
    expect(pillarScore(KLASIK[1], [{ pillar_id: "brand", rating: null }])).toBeNull();
    expect(pillarScore(KLASIK[0], [{ pillar_id: "other", target: 1, actual: 1 }])).toBeNull();
  });
});

describe("computeReviewScore", () => {
  it("reproduces the Klasik impact score formula", () => {
    // Deliverables 90, Brand avg 3.6/5 = 72, Values avg 4/5 = 80
    // 90*0.5 + 72*0.25 + 80*0.25 = 45 + 18 + 20 = 83
    const result = computeReviewScore(KLASIK, [
      { pillar_id: "deliv", target: 10, actual: 8 },
      { pillar_id: "deliv", target: 20, actual: 25 },
      { pillar_id: "brand", rating: 3 },
      { pillar_id: "brand", rating: 4 },
      { pillar_id: "brand", rating: 4 },
      { pillar_id: "brand", rating: 3 },
      { pillar_id: "brand", rating: 4 },
      { pillar_id: "values", rating: 4 },
      { pillar_id: "values", rating: 4 },
    ]);
    expect(result.overall).toBe(83);
    expect(result.complete).toBe(true);
    expect(result.weightTotal).toBe(100);
  });

  it("leaves a Monthly GSRs pillar with no locked month out, and the other pillars carry its weight", () => {
    const pillars: PillarConfig[] = [
      { id: "deliv", name: "Deliverables", weight: 40, scoring_type: "deliverables_module", rating_scale_max: 5 },
      { id: "brand", name: "Brand Impact", weight: 20, scoring_type: "rating", rating_scale_max: 5 },
      { id: "values", name: "Character & Values", weight: 20, scoring_type: "rating", rating_scale_max: 5 },
      { id: "gsr", name: "Monthly GSRs", weight: 20, scoring_type: "gsr_goals", rating_scale_max: 5 },
    ];
    const rated = [
      { pillar_id: "deliv", target: 10, actual: 10 },
      { pillar_id: "brand", rating: 5 },
      { pillar_id: "values", rating: 2.5 },
    ];
    // Deliverables 100, Brand 100, Values 50, over the 80 points still in play:
    // (4000 + 2000 + 1000) / 80 = 87.5, the same as 50/25/25 would give.
    const without = computeReviewScore(pillars, rated);
    expect(without.overall).toBe(88);
    expect(without.weightTotal).toBe(80);
    expect(without.complete).toBe(true);
    expect(without.pillars.find((p) => p.pillarId === "gsr")).toMatchObject({ score: null, leftOut: true });
    // A locked month brings the pillar in at its full 20: (4000 + 2000 + 1000 + 1600) / 100 = 86.
    const withMonth = computeReviewScore(pillars, [...rated, { pillar_id: "gsr", target: 100, actual: 80 }]);
    expect(withMonth.overall).toBe(86);
    expect(withMonth.weightTotal).toBe(100);
    expect(withMonth.pillars.find((p) => p.pillarId === "gsr")).toMatchObject({ score: 80, leftOut: false });
    // Every other pillar keeps the unscored-is-zero rule: no Brand ratings reads as zero.
    const noBrand = computeReviewScore(pillars, [rated[0], rated[2], { pillar_id: "gsr", target: 100, actual: 80 }]);
    expect(noBrand.overall).toBe(66);
    expect(noBrand.complete).toBe(false);
    expect(noBrand.pillars.find((p) => p.pillarId === "brand")).toMatchObject({ score: null, leftOut: false });
    expect(pillarLeftOut({ scoring_type: "gsr_goals" }, null)).toBe(true);
    expect(pillarLeftOut({ scoring_type: "rating" }, null)).toBe(false);
  });

  it("counts an unscored pillar as zero and flags the review incomplete", () => {
    const result = computeReviewScore(KLASIK, [{ pillar_id: "brand", rating: 5 }]);
    expect(result.overall).toBe(25);
    expect(result.complete).toBe(false);
    expect(result.pillars.find((p) => p.pillarId === "deliv")?.score).toBeNull();
  });

  it("normalizes by the total weight when weights do not sum to 100", () => {
    const pillars: PillarConfig[] = [
      { id: "a", name: "A", weight: 30, scoring_type: "rating", rating_scale_max: 5 },
      { id: "b", name: "B", weight: 30, scoring_type: "rating", rating_scale_max: 5 },
    ];
    const result = computeReviewScore(pillars, [
      { pillar_id: "a", rating: 5 },
      { pillar_id: "b", rating: 2.5 },
    ]);
    expect(result.overall).toBe(75);
    expect(result.weightTotal).toBe(60);
  });

  it("skips inactive pillars entirely", () => {
    const pillars: PillarConfig[] = [
      ...KLASIK,
      { id: "old", name: "Retired", weight: 40, scoring_type: "rating", rating_scale_max: 5, is_active: false },
    ];
    const result = computeReviewScore(pillars, [{ pillar_id: "old", rating: 1 }]);
    expect(result.pillars.map((p) => p.pillarId)).toEqual(["deliv", "brand", "values"]);
    expect(weightTotal(pillars)).toBe(100);
  });

  it("reports rating progress against the known criteria count", () => {
    const result = computeReviewScore(KLASIK, [{ pillar_id: "brand", rating: 4 }], { brand: 5, values: 5 });
    const brand = result.pillars.find((p) => p.pillarId === "brand");
    expect(brand?.scoredItems).toBe(1);
    expect(brand?.totalItems).toBe(5);
  });

  it("has no overall for a company with no pillars", () => {
    const result = computeReviewScore([], []);
    expect(result.overall).toBeNull();
    expect(result.complete).toBe(false);
  });

  it("has no overall when no applied pillar carries weight, rather than a normalized zero", () => {
    const weightless: PillarConfig[] = KLASIK.map((p) => ({ ...p, weight: 0 }));
    const result = computeReviewScore(weightless, [{ pillar_id: "brand", rating: 4 }, { pillar_id: "deliv", target: 10, actual: 10 }]);
    expect(result.weightTotal).toBe(0);
    expect(result.overall).toBeNull();
    // The pillars still say what they scored.
    expect(result.pillars.find((p) => p.pillarId === "brand")?.score).toBe(80);
  });

  it("rounds the overall exactly on the half: ratings 10, 10, 2 and 1 of 10 average to 58", () => {
    const tens: PillarConfig[] = [{ id: "r", name: "Rated", weight: 100, scoring_type: "rating", rating_scale_max: 10 }];
    const rows = [10, 10, 2, 1].map((rating, i) => ({ pillar_id: "r", criterion_id: `c${i}`, rating }));
    expect(computeReviewScore(tens, rows).overall).toBe(58);
    const deliv: PillarConfig[] = [{ id: "d", name: "Deliverables", weight: 50, scoring_type: "deliverables", rating_scale_max: 5 }];
    expect(computeReviewScore(deliv, [{ pillar_id: "d", target: 200, actual: 113 }]).overall).toBe(57);
  });
});

describe("averageScore and scoreBand", () => {
  it("averages present scores and rounds", () => {
    expect(averageScore([80, null, 71, undefined])).toBe(76);
    expect(averageScore([null, undefined])).toBeNull();
  });

  it("averages exactly on the half", () => {
    // 56.5 in exact arithmetic, a hair under it in floating point.
    expect(averageScore([(113 / 200) * 100])).toBe(57);
    expect(averageScore([(113 / 200) * 100, (113 / 200) * 100])).toBe(57);
  });

  it("bands on the original ring thresholds", () => {
    expect(scoreBand(80)).toBe("strong");
    expect(scoreBand(79)).toBe("solid");
    expect(scoreBand(60)).toBe("solid");
    expect(scoreBand(59)).toBe("developing");
    expect(scoreBand(39)).toBe("needs_attention");
  });
});

describe("pillarsForReview", () => {
  // Since sign-off, Brand Impact was re-weighted and a rated pillar was added that this review
  // never scored. (An unscored Monthly GSRs pillar would sit out on its own; a rated one counts.)
  const live: PillarConfig[] = [
    { id: "brand", name: "Brand Impact", weight: 40, scoring_type: "rating", rating_scale_max: 5 },
    { id: "values", name: "Character & Values", weight: 60, scoring_type: "rating", rating_scale_max: 5 },
  ];
  const signedOffWith: PillarConfig[] = [{ id: "brand", name: "Brand Impact", weight: 100, scoring_type: "rating", rating_scale_max: 5 }];
  const rows = [{ pillar_id: "brand", criterion_id: "c", rating: 4 }];

  it("scores a completed review with the pillars it was signed off with, whatever changed since", () => {
    expect(pillarsForReview({ status: "complete", pillar_snapshot: signedOffWith }, live)).toBe(signedOffWith);
    expect(computeReviewScore(pillarsForReview({ status: "complete", pillar_snapshot: signedOffWith }, live), rows).overall).toBe(80);
    // Read against today's pillars, the same frozen ratings would have dropped to 32.
    expect(computeReviewScore(live, rows).overall).toBe(32);
  });

  it("reads today's pillars for an open review, and for one completed before reviews kept them", () => {
    expect(pillarsForReview({ status: "in_progress", pillar_snapshot: null }, live)).toBe(live);
    expect(pillarsForReview({ status: "complete", pillar_snapshot: null }, live)).toBe(live);
  });

  it("scores a Monthly GSRs pillar from its one line item: the months' average", () => {
    const gsrOnly: PillarConfig[] = [{ id: "gsr", name: "Monthly GSRs", weight: 100, scoring_type: "gsr_goals", rating_scale_max: 5 }];
    expect(computeReviewScore(gsrOnly, [{ pillar_id: "gsr", target: 300, actual: 255 }]).overall).toBe(85);
  });
});

describe("lineItemAchievement and lineItemPercent", () => {
  it("reads one line item the way its pillar averages it: actual over target, held at 100%", () => {
    expect(lineItemAchievement({ target: 10, actual: 8 })).toBeCloseTo(0.8);
    expect(lineItemAchievement({ target: 20, actual: 25 })).toBe(1);
    expect(lineItemPercent({ target: 10, actual: 8 })).toBe(80);
    expect(lineItemPercent({ target: 20, actual: 25 })).toBe(100);
    // Two thirds rounds the way a screen shows it.
    expect(lineItemPercent({ target: 6, actual: 4 })).toBe(67);
    // Exactly on the half: 113 of 200 is 56.5, which is 57.
    expect(lineItemPercent({ target: 200, actual: 113 })).toBe(57);
  });

  it("leaves an item with no target or no actual unscored", () => {
    for (const item of [{ target: 0, actual: 8 }, { target: null, actual: 8 }, { target: 10, actual: null }, {}]) {
      expect(lineItemAchievement(item)).toBeNull();
      expect(lineItemPercent(item)).toBeNull();
    }
  });

  it("agrees with the pillar score for a pillar of one line item", () => {
    const gsr: PillarConfig = { id: "gsr", name: "Monthly GSRs", weight: 20, scoring_type: "gsr_goals", rating_scale_max: 5 };
    const item = { pillar_id: "gsr", target: 300, actual: 255 };
    expect(lineItemPercent(item)).toBe(roundScore(pillarScore(gsr, [item]) as number));
  });
});

describe("signedOffBarDetail", () => {
  const gsr: PillarConfig = { id: "gsr", name: "Monthly GSRs", weight: 20, scoring_type: "gsr_goals", rating_scale_max: 5 };

  it("says why a Monthly GSRs pillar signed off with no month locked in is empty: it sat out", () => {
    const result = computeReviewScore([...KLASIK, gsr], [{ pillar_id: "deliv", target: 10, actual: 10 }]);
    const pillar = result.pillars.find((p) => p.pillarId === "gsr")!;
    expect(pillar.score).toBeNull();
    expect(pillar.leftOut).toBe(true);
    expect(signedOffBarDetail({ status: "complete" }, pillar)).toBe("No month locked in");
  });

  it("leaves every other bar to show its own figure", () => {
    // Open: the month may still be locked in before sign-off, so nothing is final yet.
    expect(signedOffBarDetail({ status: "in_progress" }, { scoringType: "gsr_goals", score: null })).toBeUndefined();
    // Signed off with a month locked in: the bar's own percent is the truth.
    expect(signedOffBarDetail({ status: "complete" }, { scoringType: "gsr_goals", score: 80 })).toBeUndefined();
    // Another kind of pillar, or a bar drawn with no scoring type at all.
    expect(signedOffBarDetail({ status: "complete" }, { scoringType: "rating", score: null })).toBeUndefined();
    expect(signedOffBarDetail({ status: "complete" }, { score: null })).toBeUndefined();
  });

  it("says No GSR done for a company on demand, and keeps the month wording for periods", () => {
    const left = { scoringType: "gsr_goals" as const, score: null };
    expect(signedOffBarDetail({ status: "complete" }, left, "on_demand")).toBe("No GSR done");
    expect(signedOffBarDetail({ status: "complete" }, left, "periods")).toBe("No month locked in");
    expect(signedOffBarDetail({ status: "complete" }, left)).toBe("No month locked in");
    expect(signedOffBarDetail({ status: "in_progress" }, left, "on_demand")).toBeUndefined();
    expect(signedOffBarDetail({ status: "complete" }, { scoringType: "gsr_goals", score: 80 }, "on_demand")).toBeUndefined();
  });
});

describe("roundScore", () => {
  it("rounds half up on the decimal value, not on its floating-point shadow", () => {
    expect((113 / 200) * 100).toBe(56.49999999999999);
    expect(roundScore((113 / 200) * 100)).toBe(57);
    expect(roundScore(56.5)).toBe(57);
    expect(roundScore(56.49)).toBe(56);
    expect(roundScore(56.51)).toBe(57);
    expect(roundScore(0)).toBe(0);
    expect(roundScore(100)).toBe(100);
    expect(roundScore((0.145) * 100)).toBe(15);
  });
});
