// A1 notation for the cells a report component reads: parsing what a person typed or clicked,
// writing it back, and the limits a range must stay inside. A range here never names a tab (the
// tab is chosen by its id), and only a bounded rectangle is accepted, so one component can never
// ask for a whole sheet. Shared by the cell picker in the app and the reader in the function.

export interface CellRect { col1: number; row1: number; col2: number; row2: number } // 1-based, inclusive

export const MAX_RANGE_CELLS = 5000;
const MAX_COLUMN = 18278; // ZZZ
const MAX_ROW = 1_000_000;

export function columnLetters(col: number): string {
  let n = col;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function columnNumber(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

const CELL = /^\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6})$/;

function parseCellRef(text: string): { col: number; row: number } | null {
  const m = CELL.exec(text);
  if (!m) return null;
  const col = columnNumber(m[1]);
  const row = Number(m[2]);
  return col >= 1 && col <= MAX_COLUMN && row >= 1 && row <= MAX_ROW ? { col, row } : null;
}

// "B2" or "B2:D10", with or without $ signs. Anything open-ended (B:B, 2:2), tab-qualified
// (Sheet1!B2) or past the cell limit reads as null.
export function parseRange(text: string | null | undefined): CellRect | null {
  const trimmed = (text ?? "").trim();
  if (!trimmed || trimmed.includes("!")) return null;
  const parts = trimmed.split(":");
  if (parts.length > 2) return null;
  const a = parseCellRef(parts[0]);
  const b = parts.length === 2 ? parseCellRef(parts[1]) : a;
  if (!a || !b) return null;
  const rect = { col1: Math.min(a.col, b.col), row1: Math.min(a.row, b.row), col2: Math.max(a.col, b.col), row2: Math.max(a.row, b.row) };
  return cellCount(rect) <= MAX_RANGE_CELLS ? rect : null;
}

export function cellCount(rect: CellRect): number {
  return (rect.col2 - rect.col1 + 1) * (rect.row2 - rect.row1 + 1);
}

export function formatRange(rect: CellRect): string {
  const first = `${columnLetters(rect.col1)}${rect.row1}`;
  const last = `${columnLetters(rect.col2)}${rect.row2}`;
  return first === last ? first : `${first}:${last}`;
}

// The same range as the hub stores it: upper case, no $ signs, corners in order. Null when it is
// not a range the hub reads.
export function normalizeRange(text: string | null | undefined): string | null {
  const rect = parseRange(text);
  return rect ? formatRange(rect) : null;
}

// One row or one column: the only shape a chart's labels or values may take.
export function isLine(rect: CellRect): boolean {
  return rect.col1 === rect.col2 || rect.row1 === rect.row2;
}

// The rectangle two clicked cells span, in either order.
export function rectBetween(a: { col: number; row: number }, b: { col: number; row: number }): CellRect {
  return { col1: Math.min(a.col, b.col), row1: Math.min(a.row, b.row), col2: Math.max(a.col, b.col), row2: Math.max(a.row, b.row) };
}

export function rectContains(rect: CellRect | null, col: number, row: number): boolean {
  return rect !== null && col >= rect.col1 && col <= rect.col2 && row >= rect.row1 && row <= rect.row2;
}
