// Guards the goal columns the GSR service selects. progress_notes is deprecated and always null
// (0021 moved notes to goal_notes), so a later migration may drop it; a select that still names it
// would then fail every goal read, every GSR screen with it.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createGoal, listGoals, updateGoal } from "./gsr.ts";

const recorded = vi.hoisted(() => ({ selects: [] as string[] }));
vi.mock("./supabase.ts", () => {
  const builder: Record<string, unknown> = {};
  for (const m of ["eq", "order", "insert", "update"]) builder[m] = () => builder;
  builder.select = (cols: string) => {
    recorded.selects.push(cols);
    return builder;
  };
  builder.single = () => Promise.resolve({ data: { id: "g1", action_steps: [] }, error: null });
  builder.then = (resolve: (v: unknown) => void) => resolve({ data: [], error: null });
  return { db: () => ({ from: () => builder }) };
});

describe("goal columns", () => {
  beforeEach(() => {
    recorded.selects.length = 0;
  });

  it("never selects the deprecated progress_notes, on a read or a write", async () => {
    await listGoals("co-klasik");
    await createGoal({ company_id: "co-klasik", employee_id: "p1", kind: "role", title: "Close out" } as Parameters<typeof createGoal>[0]);
    await updateGoal("g1", { title: "Close out early" });
    expect(recorded.selects).toHaveLength(3);
    for (const cols of recorded.selects) {
      expect(cols.split(", ")).toContain("outcome_note");
      expect(cols.split(", ")).not.toContain("progress_notes");
    }
  });
});
