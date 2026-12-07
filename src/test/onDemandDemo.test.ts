// Pins that the demo's GSRs on demand add up: a done GSR's stored score is what its goals score by
// the shared month rules (scoreMonth), as Mark done writes it, so a visual check never shows a score
// its own goals contradict.
import { describe, expect, it } from "vitest";
import { scoreMonth } from "../lib/gsr/goals.ts";
import { RBA } from "./fixtures.ts";
import { applyOnDemandDemo } from "./onDemandDemo.ts";

describe("the on-demand demo", () => {
  it("stores each done GSR at the score its goals add up to", () => {
    const bundle = structuredClone(RBA);
    applyOnDemandDemo(bundle);
    const done = bundle.gsrs.filter((g) => g.status === "complete");
    expect(done.length).toBeGreaterThan(0);
    for (const gsr of done) {
      const goals = bundle.goals.filter((g) => g.review_id === gsr.id);
      expect(goals).toHaveLength(2);
      expect(gsr.gsr_score).toBe(scoreMonth(goals, 2));
    }
    // Still a spread of scores, not one figure for everyone.
    expect(new Set(done.map((g) => g.gsr_score)).size).toBeGreaterThan(3);
  });
});
