// The app-side rules of a custom report component, pure and tested: the labels each choice wears,
// how a builder's draft becomes the row that is saved (checked by the same checker the connections
// function reads with), how a value is formatted, how a pie folds its long tail, and how a
// reorder becomes positions. Nothing here draws or fetches.
import { cleanSourceRef } from "../../../supabase/functions/_shared/reports/config.ts";
import { qboMetric } from "../../../supabase/functions/_shared/reports/quickbooksCatalog.ts";
import type { MondayRef, ReportComponent, ReportFormat, ReportOptions, ReportProvider, SeriesPoint, SourceRef, VizType } from "../../types/database.ts";
import { formatMoney, formatNumber, formatPercent } from "../format.ts";

export const VIZ_OPTIONS: ReadonlyArray<{ key: VizType; label: string; description: string }> = [
  { key: "number", label: "Single number", description: "One figure, large. A cell, or a range added up." },
  { key: "bar", label: "Bar chart", description: "Compare amounts across a handful of categories." },
  { key: "line", label: "Line chart", description: "Show how a figure moves over time." },
  { key: "pie", label: "Pie chart", description: "Show how a total splits into a few parts." },
  { key: "table", label: "Table", description: "A block of rows and columns, as it is." },
];
export const VIZ_LABELS = Object.fromEntries(VIZ_OPTIONS.map((v) => [v.key, v.label])) as Record<VizType, string>;

export const REPORT_PROVIDER_LABELS: Record<ReportProvider, string> = { google_sheets: "Google Sheets", quickbooks: "QuickBooks Online", monday: "Monday.com" };

export const FORMAT_OPTIONS: ReadonlyArray<{ key: ReportFormat; label: string }> = [
  { key: "number", label: "Number" },
  { key: "currency", label: "Currency" },
  { key: "percent", label: "Percent" },
];

export const MAX_TITLE = 80;
export const MAX_COMPONENTS = 24;

export interface ReportDraft {
  title: string;
  viz_type: VizType;
  provider: ReportProvider;
  connection_id: string;
  source_ref: unknown;
  format: ReportFormat;
}

export interface ReportComponentInput {
  company_id: string;
  connection_id: string;
  provider: ReportProvider;
  title: string;
  viz_type: VizType;
  source_ref: SourceRef;
  options: ReportOptions;
  position: number;
}
export type DraftResult = { ok: true; input: Omit<ReportComponentInput, "company_id" | "position"> } | { ok: false; error: string };

// The row a draft saves as, or the one line that says what is missing.
export function draftToInput(draft: ReportDraft): DraftResult {
  const title = draft.title.trim();
  if (!title) return { ok: false, error: "Give the component a name." };
  if (title.length > MAX_TITLE) return { ok: false, error: `Keep the name to ${MAX_TITLE} characters.` };
  if (!draft.connection_id) return { ok: false, error: "Choose a connected source." };
  const source_ref = cleanSourceRef(draft.provider, draft.viz_type, draft.source_ref);
  if (!source_ref) return { ok: false, error: "Choose the data this component reads." };
  return { ok: true, input: { title, viz_type: draft.viz_type, provider: draft.provider, connection_id: draft.connection_id, source_ref, options: { format: draft.format } } };
}

export function draftFromComponent(component: ReportComponent): ReportDraft {
  return {
    title: component.title,
    viz_type: component.viz_type,
    provider: component.provider,
    connection_id: component.connection_id,
    source_ref: component.source_ref,
    format: formatOf(component),
  };
}

// QuickBooks figures are money; a spreadsheet cell or a board's column is a plain number unless
// the person says so.
export function defaultFormat(provider: ReportProvider): ReportFormat {
  return provider === "quickbooks" ? "currency" : "number";
}

export function formatOf(component: Pick<ReportComponent, "options" | "provider">): ReportFormat {
  const format = component.options?.format;
  return format === "number" || format === "currency" || format === "percent" ? format : defaultFormat(component.provider);
}

// A percent is stored the way a spreadsheet stores it, as a fraction: 0.25 reads 25%.
export function formatValue(value: number | null, format: ReportFormat, compact = false): string {
  if (value === null || !Number.isFinite(value)) return "-";
  if (format === "currency") return formatMoney(value, compact);
  if (format === "percent") return formatPercent(value, Math.abs(value) < 0.1 ? 1 : 0);
  return formatNumber(value);
}

// A suggested name, so the last step is never an empty field.
export function suggestTitle(draft: Pick<ReportDraft, "provider" | "source_ref" | "viz_type">, tabTitle?: string): string {
  if (draft.provider === "quickbooks") {
    const metric = qboMetric((draft.source_ref as { metric?: unknown } | null)?.metric);
    return metric ? metric.label : "";
  }
  return tabTitle ? tabTitle.slice(0, MAX_TITLE) : "";
}

// A monday.com reference before a board is chosen.
export const EMPTY_MONDAY: MondayRef = { board_id: "", combine: "sum", column_id: null, group_id: null, split: "none", split_column_id: null };

// A monday.com reference as the chosen visualization can draw it: a number is one figure, and a
// chart or a table is one figure per group unless a column was chosen to split by.
export function mondayRefFor(viz: VizType, ref: MondayRef): MondayRef {
  if (viz === "number") return { ...ref, split: "none", split_column_id: null };
  if (ref.split === "column" && ref.split_column_id) return ref;
  return { ...ref, split: "group", split_column_id: null, group_id: null };
}

export const PIE_SLICES = 6;

// A pie draws parts of a whole: only positive values, largest first, and past six slices the rest
// fold into one "Other" so no slice needs a seventh shade.
export function pieSlices(points: SeriesPoint[]): Array<{ label: string; value: number }> {
  const positive = points.filter((p): p is { label: string; value: number } => p.value !== null && p.value > 0).sort((a, b) => b.value - a.value);
  if (positive.length <= PIE_SLICES) return positive;
  const kept = positive.slice(0, PIE_SLICES - 1);
  const rest = positive.slice(PIE_SLICES - 1).reduce((sum, p) => sum + p.value, 0);
  return [...kept, { label: "Other", value: rest }];
}

// The order after one component moves from one place to another.
export function moveId(ids: string[], from: number, to: number): string[] {
  if (from === to || from < 0 || to < 0 || from >= ids.length || to >= ids.length) return ids;
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

// The components in a new order, each carrying the position it now holds.
export function withPositions(components: ReportComponent[], order: string[]): ReportComponent[] {
  const byId = new Map(components.map((c) => [c.id, c]));
  return order.flatMap((id, position) => {
    const component = byId.get(id);
    return component ? [{ ...component, position }] : [];
  });
}

export function nextPosition(components: Array<Pick<ReportComponent, "position">>): number {
  return components.reduce((max, c) => Math.max(max, c.position + 1), 0);
}
