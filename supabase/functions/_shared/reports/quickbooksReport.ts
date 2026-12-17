// Reads one figure out of a QuickBooks summary report (ProfitAndLoss or BalanceSheet) as
// QuickBooks shapes it: nested rows, a section marked by its `group`, the section's own total in
// its Summary, and one money column per month when the report is summarized by month. Pure, so it
// is tested against sample reports without the network. A figure that is not in the report reads
// as null, never as zero.
import type { SeriesPoint } from "./types.ts";

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json => value !== null && typeof value === "object" && !Array.isArray(value);
const rowsOf = (node: unknown): Json[] => {
  const rows = isRecord(node) && isRecord(node.Rows) ? node.Rows.Row : null;
  return Array.isArray(rows) ? rows.filter(isRecord) : [];
};
const colData = (node: unknown): Json[] => (isRecord(node) && Array.isArray(node.ColData) ? node.ColData.filter(isRecord) : []);

// The row whose group marks the section, wherever it sits in the report.
function findGroup(node: unknown, group: string): Json | null {
  for (const row of rowsOf(node)) {
    if (row.group === group) return row;
    const inner = findGroup(row, group);
    if (inner) return inner;
  }
  return null;
}

function money(cell: Json | undefined): number | null {
  const text = typeof cell?.value === "string" ? cell.value.trim() : typeof cell?.value === "number" ? String(cell.value) : "";
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

const textOf = (cell: Json | undefined): string => (typeof cell?.value === "string" ? cell.value.trim() : "");

// A row's figures: a section's are in its Summary, an account line's in its own cells.
function figures(row: Json): Json[] {
  return isRecord(row.Summary) ? colData(row.Summary) : colData(row);
}

function columnTitles(report: Json): string[] {
  const columns = isRecord(report.Columns) && Array.isArray(report.Columns.Column) ? report.Columns.Column.filter(isRecord) : [];
  return columns.map((c) => (typeof c.ColTitle === "string" ? c.ColTitle.trim() : ""));
}

// The section's total: its last figure, which is the only money column, or the Total column.
export function reportTotal(report: Json, group: string): number | null {
  const row = findGroup(report, group);
  if (!row) return null;
  const cells = figures(row);
  return cells.length < 2 ? null : money(cells[cells.length - 1]);
}

// One point per month column of a report summarized by month. The closing Total column is left off.
export function reportByMonth(report: Json, group: string): SeriesPoint[] | null {
  const row = findGroup(report, group);
  if (!row) return null;
  const cells = figures(row);
  const titles = columnTitles(report);
  const points: SeriesPoint[] = [];
  for (let i = 1; i < cells.length; i++) {
    const title = titles[i] ?? "";
    if (i === cells.length - 1 && cells.length > 2 && /^total$/i.test(title)) continue;
    points.push({ label: title || String(i), value: money(cells[i]) });
  }
  return points.length > 0 ? points : null;
}

// One point per line directly under the section: an account, or a sub-section by its own total.
export function reportByAccount(report: Json, group: string): SeriesPoint[] | null {
  const row = findGroup(report, group);
  if (!row) return null;
  const points: SeriesPoint[] = [];
  for (const child of rowsOf(row)) {
    const cells = figures(child);
    const label = isRecord(child.Header) ? textOf(colData(child.Header)[0]) : textOf(colData(child)[0]);
    if (!label || cells.length < 2) continue;
    points.push({ label, value: money(cells[cells.length - 1]) });
  }
  return points.length > 0 ? points : null;
}
