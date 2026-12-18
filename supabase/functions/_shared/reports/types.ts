// The shapes every part of a custom report shares: what a saved component points at, what a read
// hands back, and the one interface every outside source is read through. Pure types, so the app
// (through src/types/database.ts) and the connections function read one definition. A new source
// is a new ReportAdapter and an entry in the registry, never a branch in the reader.
import type { ConnectionRef } from "../sync/types.ts";

export type VizType = "number" | "bar" | "line" | "pie" | "table";
export const VIZ_TYPES: readonly VizType[] = ["number", "bar", "line", "pie", "table"];

export type ReportProvider = "google_sheets" | "quickbooks" | "monday";
export const REPORT_PROVIDERS: readonly ReportProvider[] = ["google_sheets", "quickbooks", "monday"];

// A tab is named by its gid, which survives a rename. Ranges are A1 notation without a tab name.
export interface SheetsRef { spreadsheet_id: string; sheet_gid: number; values_range: string; labels_range: string | null }

export type QboMetric = "revenue" | "cost_of_goods" | "gross_profit" | "expenses" | "net_income" | "cash" | "receivables" | "payables";
export type QboPeriod = "this_month" | "last_month" | "this_quarter" | "last_quarter" | "this_year" | "last_year" | "last_12_months";
export type QboBreakdown = "total" | "by_month" | "by_account";
export interface QuickBooksRef { metric: QboMetric; period: QboPeriod; breakdown: QboBreakdown }

// A monday.com board read as one figure, or as one figure per group or per value of a column. The
// board, its columns and its groups are named by monday's own ids, which survive a rename.
// column_id is the numbers column worked on (none for a count of items); group_id narrows the
// read to one group; split says what each bar, slice or row stands for.
export type MondayCombine = "sum" | "average" | "count";
export type MondaySplit = "none" | "group" | "column";
export interface MondayRef { board_id: string; combine: MondayCombine; column_id: string | null; group_id: string | null; split: MondaySplit; split_column_id: string | null }

export type SourceRef = SheetsRef | QuickBooksRef | MondayRef;

export type TableCell = string | number | null;
// A point whose cell was blank or not a number keeps its label and carries null: shown as "-".
export interface SeriesPoint { label: string; value: number | null }
export type ReportData =
  | { kind: "number"; value: number }
  | { kind: "series"; points: SeriesPoint[] }
  | { kind: "table"; headers: string[]; rows: TableCell[][] };

export type ReportErrorCode =
  | "not_connected"
  | "sign_in_expired"
  | "not_set_up"
  | "no_access"
  | "spreadsheet_not_found"
  | "tab_not_found"
  | "empty"
  | "not_a_number"
  | "rate_limited"
  | "no_answer"
  | "bad_config"
  | "metric_missing"
  | "connection_changed"
  | "module_off"
  | "board_not_found"
  | "column_not_found"
  | "no_values"
  | "too_many_rows";

// What a component shows: its figures and when they were read, and, when the latest read failed,
// why. A failed read keeps the last good figures beside the reason, never in place of them.
export interface ReportResult {
  component_id: string;
  data: ReportData | null;
  fetched_at: string | null;
  error: ReportErrorCode | null;
}

export interface ReadContext { connection: ConnectionRef; timeZone: string; now: Date }

// The one way a source is read. It is handed the stored reference as it is and must check it
// itself; it only ever reads, and it throws a ReportError (errors.ts) for anything it can name.
export interface ReportAdapter {
  provider: ReportProvider;
  read(ref: unknown, viz: VizType, context: ReadContext): Promise<ReportData>;
}
export type ReportAdapterRegistry = Partial<Record<ReportProvider, ReportAdapter>>;

// The kind of data each visualization draws.
export function dataKindFor(viz: VizType): ReportData["kind"] {
  return viz === "number" ? "number" : viz === "table" ? "table" : "series";
}
