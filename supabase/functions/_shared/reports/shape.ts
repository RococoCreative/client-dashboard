// Turns the cells a spreadsheet handed back into what a component draws. It never guesses: text
// is never read as a number and a blank is never zero. A single number with nothing in its cells,
// or with something that is not a number, is an error the component shows; a chart keeps a point
// whose cell was blank or not a number as "-" and only fails when no point has a number at all.
import { isBlankCell } from "../sync/parse.ts";
import type { CellValue } from "../sync/types.ts";
import { ReportError } from "./errors.ts";
import type { ReportData, SeriesPoint, TableCell } from "./types.ts";

export const MAX_SERIES_POINTS = 200;
export const MAX_TABLE_ROWS = 200;
export const MAX_TABLE_COLUMNS = 20;

const isNumber = (cell: CellValue | undefined): cell is number => typeof cell === "number" && Number.isFinite(cell);

// Rows as Sheets returns them (trailing blanks left off) read as one flat run of cells, row by row.
function flatten(values: CellValue[][], width: number): Array<CellValue | undefined> {
  return values.flatMap((row) => Array.from({ length: Math.max(width, row.length) }, (_, i) => row[i]));
}

// One figure: the cell, or the sum of a range's numbers. Blank cells in a range are skipped; a
// range with no number in it, or with a cell that holds text, is an error rather than a zero.
export function numberFromCells(values: CellValue[][]): ReportData {
  const cells = flatten(values, 0).filter((cell) => !isBlankCell(cell));
  if (cells.length === 0) throw new ReportError("empty");
  if (!cells.every(isNumber)) throw new ReportError("not_a_number");
  return { kind: "number", value: (cells as number[]).reduce((sum, n) => sum + n, 0) };
}

function labelOf(cell: CellValue | undefined, index: number): string {
  return isBlankCell(cell) ? String(index + 1) : String(cell).trim();
}

// Labels and values, paired in order. size is how many cells each range spans, so a run of
// trailing blanks Sheets left off still lines up. With no labels a point is named by its place.
export function seriesFromCells(labels: CellValue[][] | null, values: CellValue[][], size: number): ReportData {
  const count = Math.min(size, MAX_SERIES_POINTS);
  const valueCells = flatten(values, 0);
  const labelCells = labels ? flatten(labels, 0) : [];
  const points: SeriesPoint[] = [];
  for (let i = 0; i < count; i++) {
    const cell = valueCells[i];
    // A row with neither a label nor a value is the empty tail of the range, not a point.
    if (isBlankCell(cell) && isBlankCell(labelCells[i])) continue;
    points.push({ label: labelOf(labelCells[i], i), value: isNumber(cell) ? cell : null });
  }
  if (points.length === 0) throw new ReportError("empty");
  if (points.every((p) => p.value === null)) {
    throw new ReportError(valueCells.slice(0, count).every((cell) => isBlankCell(cell)) ? "empty" : "not_a_number");
  }
  return { kind: "series", points };
}

function tableCell(cell: CellValue | undefined): TableCell {
  if (isBlankCell(cell)) return null;
  if (typeof cell === "number") return Number.isFinite(cell) ? cell : null;
  return String(cell).trim();
}

// A range as a table: its first row names the columns, the rest are rows, cut to a size a card holds.
export function tableFromCells(values: CellValue[][]): ReportData {
  if (values.length === 0 || values.every((row) => row.every((cell) => isBlankCell(cell)))) throw new ReportError("empty");
  const width = Math.min(MAX_TABLE_COLUMNS, Math.max(...values.map((row) => row.length)));
  const headers = Array.from({ length: width }, (_, i) => {
    const cell = values[0]?.[i];
    return isBlankCell(cell) ? "" : String(cell).trim();
  });
  const rows = values
    .slice(1, 1 + MAX_TABLE_ROWS)
    .filter((row) => row.some((cell) => !isBlankCell(cell)))
    .map((row) => Array.from({ length: width }, (_, i) => tableCell(row[i])));
  return { kind: "table", headers, rows };
}
