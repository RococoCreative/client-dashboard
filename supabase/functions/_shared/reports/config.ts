// Checks a component's stored configuration and hands back a clean copy, or null when it is not
// something the hub reads. The function runs every stored reference through this before reading
// (a jsonb column holds whatever was written to it) and the app runs it before saving, so both
// hold one rule. Nothing here is taken on trust: ids, ranges and figure names are all matched.
import { isLine, normalizeRange, parseRange, cellCount } from "./a1.ts";
import { breakdownsFor, qboMetric, QBO_PERIODS } from "./quickbooksCatalog.ts";
import { REPORT_PROVIDERS, VIZ_TYPES, type MondayCombine, type MondayRef, type MondaySplit, type QuickBooksRef, type ReportProvider, type SheetsRef, type SourceRef, type VizType } from "./types.ts";

const SPREADSHEET_ID = /^[A-Za-z0-9_-]{10,200}$/;

export const isVizType = (value: unknown): value is VizType => VIZ_TYPES.includes(value as VizType);
export const isReportProvider = (value: unknown): value is ReportProvider => REPORT_PROVIDERS.includes(value as ReportProvider);

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);

// A number reads a cell or a range to add up. A chart reads one row or column of values, with
// labels of the same length beside it or none. A table reads a block with its header row.
export function cleanSheetsRef(ref: unknown, viz: VizType): SheetsRef | null {
  if (!isRecord(ref)) return null;
  const { spreadsheet_id, sheet_gid, values_range, labels_range } = ref;
  if (typeof spreadsheet_id !== "string" || !SPREADSHEET_ID.test(spreadsheet_id)) return null;
  if (typeof sheet_gid !== "number" || !Number.isInteger(sheet_gid) || sheet_gid < 0) return null;
  const values = typeof values_range === "string" ? parseRange(values_range) : null;
  if (!values) return null;
  const clean: SheetsRef = { spreadsheet_id, sheet_gid, values_range: normalizeRange(values_range as string)!, labels_range: null };
  if (viz === "number" || viz === "table") return clean;
  if (!isLine(values)) return null;
  if (labels_range === null || labels_range === undefined || labels_range === "") return clean;
  const labels = typeof labels_range === "string" ? parseRange(labels_range) : null;
  if (!labels || !isLine(labels) || cellCount(labels) !== cellCount(values)) return null;
  return { ...clean, labels_range: normalizeRange(labels_range as string) };
}

export function cleanQuickBooksRef(ref: unknown, viz: VizType): QuickBooksRef | null {
  if (!isRecord(ref)) return null;
  const metric = qboMetric(ref.metric);
  const period = QBO_PERIODS.find((p) => p.key === ref.period)?.key;
  if (!metric || !period) return null;
  const breakdown = breakdownsFor(viz, metric).find((b) => b === ref.breakdown);
  return breakdown ? { metric: metric.key, period, breakdown } : null;
}

const MONDAY_BOARD_ID = /^[0-9]{1,20}$/;
const MONDAY_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const MONDAY_COMBINES: readonly MondayCombine[] = ["sum", "average", "count"];
const mondayId = (value: unknown): string | null => (typeof value === "string" && MONDAY_ID.test(value) ? value : null);

// A number is one figure for the whole board or one group. A chart or a table is one figure per
// group, or per value of a column. A sum or an average names the numbers column it works on; a
// count of items names none. Every id is matched to the shape monday gives its ids.
export function cleanMondayRef(ref: unknown, viz: VizType): MondayRef | null {
  if (!isRecord(ref)) return null;
  if (typeof ref.board_id !== "string" || !MONDAY_BOARD_ID.test(ref.board_id)) return null;
  const combine = MONDAY_COMBINES.find((c) => c === ref.combine);
  if (!combine) return null;
  const column_id = combine === "count" ? null : mondayId(ref.column_id);
  if (combine !== "count" && !column_id) return null;
  let split: MondaySplit;
  if (viz === "number") {
    if (ref.split !== undefined && ref.split !== null && ref.split !== "none") return null;
    split = "none";
  } else if (ref.split === "group" || ref.split === "column") split = ref.split;
  else return null;
  const split_column_id = split === "column" ? mondayId(ref.split_column_id) : null;
  if (split === "column" && (!split_column_id || split_column_id === column_id)) return null;
  // One group split by group is a single bar, so a split by group reads the whole board.
  const hasGroup = ref.group_id !== null && ref.group_id !== undefined && ref.group_id !== "";
  const group_id = split === "group" || !hasGroup ? null : mondayId(ref.group_id);
  if (split !== "group" && hasGroup && !group_id) return null;
  return { board_id: ref.board_id, combine, column_id, group_id, split, split_column_id };
}

const CLEANERS: Record<ReportProvider, (ref: unknown, viz: VizType) => SourceRef | null> = {
  google_sheets: cleanSheetsRef,
  quickbooks: cleanQuickBooksRef,
  monday: cleanMondayRef,
};

export function cleanSourceRef(provider: ReportProvider, viz: VizType, ref: unknown): SourceRef | null {
  return CLEANERS[provider](ref, viz);
}
