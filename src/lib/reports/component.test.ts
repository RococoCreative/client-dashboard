// The app-side rules of a custom report component: a draft only saves once it names a source and
// data the function would read, the saved row carries exactly what was chosen, values format by
// the component's own setting, a pie folds its tail, and a reorder is a plain list of positions.
import { describe, expect, it } from "vitest";
import type { ReportComponent } from "../../types/database.ts";
import { defaultFormat, draftFromComponent, draftToInput, formatOf, formatValue, moveId, nextPosition, pieSlices, suggestTitle, withPositions, type ReportDraft } from "./component.ts";

const sheetRef = { spreadsheet_id: "sample-spreadsheet-id-0001", sheet_gid: 42, values_range: "c5", labels_range: null };
const draft = (over: Partial<ReportDraft> = {}): ReportDraft => ({ title: " Sample open jobs ", viz_type: "number", provider: "google_sheets", connection_id: "conn-1", source_ref: sheetRef, format: "currency", ...over });
const component = (id: string, position: number, over: Partial<ReportComponent> = {}): ReportComponent => ({
  id, company_id: "c", connection_id: "conn-1", provider: "google_sheets", title: id, viz_type: "number",
  source_ref: { ...sheetRef, values_range: "C5" }, options: {}, position, created_by: null, updated_by: null, created_at: "", updated_at: "", ...over,
});

describe("saving a draft", () => {
  it("saves the visualization, the source, a cleaned reference and the format", () => {
    expect(draftToInput(draft())).toEqual({
      ok: true,
      input: { title: "Sample open jobs", viz_type: "number", provider: "google_sheets", connection_id: "conn-1", source_ref: { ...sheetRef, values_range: "C5" }, options: { format: "currency" } },
    });
  });

  it("says what is missing, one thing at a time", () => {
    expect(draftToInput(draft({ title: "  " }))).toEqual({ ok: false, error: "Give the component a name." });
    expect(draftToInput(draft({ title: "x".repeat(81) }))).toMatchObject({ ok: false });
    expect(draftToInput(draft({ connection_id: "" }))).toEqual({ ok: false, error: "Choose a connected source." });
    expect(draftToInput(draft({ source_ref: { ...sheetRef, values_range: "B:B" } }))).toEqual({ ok: false, error: "Choose the data this component reads." });
    expect(draftToInput(draft({ viz_type: "bar", source_ref: { ...sheetRef, values_range: "B2:C9" } }))).toMatchObject({ ok: false });
    expect(draftToInput(draft({ provider: "quickbooks", source_ref: { metric: "revenue", period: "this_year", breakdown: "by_month" } }))).toMatchObject({ ok: false });
  });

  it("a saved component opens as the draft that made it", () => {
    const saved = component("a", 0, { title: "Sample revenue", provider: "quickbooks", viz_type: "line", source_ref: { metric: "revenue", period: "this_year", breakdown: "by_month" } });
    const again = draftToInput(draftFromComponent(saved));
    expect(again).toMatchObject({ ok: true, input: { title: "Sample revenue", viz_type: "line", provider: "quickbooks", source_ref: saved.source_ref, options: { format: "currency" } } });
  });
});

describe("formatting", () => {
  it("formats by the component's own setting, and a missing value as a dash", () => {
    expect(formatValue(1250.5, "currency")).toContain("1,25");
    expect(formatValue(1250, "number")).toBe("1,250");
    expect(formatValue(0.25, "percent")).toBe("25%");
    expect(formatValue(null, "currency")).toBe("-");
    expect(formatValue(Number.NaN, "number")).toBe("-");
  });

  it("defaults to money for QuickBooks and a plain number for a spreadsheet", () => {
    expect(defaultFormat("quickbooks")).toBe("currency");
    expect(formatOf(component("a", 0))).toBe("number");
    expect(formatOf(component("a", 0, { options: { format: "percent" } }))).toBe("percent");
    expect(formatOf(component("a", 0, { options: { format: "loud" as never } }))).toBe("number");
  });

  it("suggests a name from the figure or the tab", () => {
    expect(suggestTitle({ provider: "quickbooks", viz_type: "number", source_ref: { metric: "net_income" } })).toBe("Net income");
    expect(suggestTitle({ provider: "google_sheets", viz_type: "number", source_ref: sheetRef }, "Sample sales")).toBe("Sample sales");
  });
});

describe("a pie", () => {
  it("keeps positive parts, largest first, and folds the tail into Other", () => {
    const points = [5, 1, null, 9, -3, 2, 3, 4, 8, 0].map((value, i) => ({ label: `P${i}`, value }));
    const slices = pieSlices(points);
    expect(slices.map((s) => s.label)).toEqual(["P3", "P8", "P0", "P7", "P6", "Other"]);
    expect(slices[5].value).toBe(3);
    expect(pieSlices(points.slice(0, 4)).map((s) => s.value)).toEqual([9, 5, 1]);
  });
});

describe("reordering", () => {
  it("moves one id and renumbers every component", () => {
    const list = [component("a", 0), component("b", 1), component("c", 2)];
    const order = moveId(list.map((c) => c.id), 2, 0);
    expect(order).toEqual(["c", "a", "b"]);
    expect(withPositions(list, order).map((c) => [c.id, c.position])).toEqual([["c", 0], ["a", 1], ["b", 2]]);
    expect(moveId(["a", "b"], 0, 5)).toEqual(["a", "b"]);
  });

  it("a new component goes last", () => {
    expect(nextPosition([])).toBe(0);
    expect(nextPosition([component("a", 0), component("b", 7)])).toBe(8);
  });
});
