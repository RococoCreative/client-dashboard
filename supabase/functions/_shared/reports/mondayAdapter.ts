// monday.com as a report source, read-only: a component names a board, how its items are combined
// (a sum or an average of a numbers column, or a count of items) and, for a chart or a table, what
// each point stands for (a group, or a value of a status, dropdown or people column). The items are
// read through monday.ts, the only place the hub talks to monday, and worked into one figure or
// one figure per point here. A blank is never a zero: an item with no number in the column is left
// out of a sum and an average, and a board with no number at all is an error the component shows.
import { cleanMondayRef } from "./config.ts";
import { ReportError } from "./errors.ts";
import { MONDAY_NUMBER_TYPES, readMondayItems, type MondayDeps, type MondayItem, type MondayItems } from "./monday.ts";
import { MAX_SERIES_POINTS } from "./shape.ts";
import type { MondayCombine, MondayRef, ReportAdapter, ReportData, SeriesPoint } from "./types.ts";

export const MONDAY_COMBINE_LABELS: Record<MondayCombine, string> = { sum: "Total", average: "Average", count: "Number of items" };
const NO_VALUE = "No value";

// One figure for a set of items: how many there are, or the sum or mean of the numbers among them.
// Null when a sum or an average has no number to work on.
export function combineItems(items: MondayItem[], combine: MondayCombine, columnId: string | null): number | null {
  if (combine === "count") return items.length;
  const numbers = items.flatMap((item) => {
    const value = columnId ? item.cells[columnId]?.number : null;
    return typeof value === "number" ? [value] : [];
  });
  if (numbers.length === 0) return null;
  const sum = numbers.reduce((total, n) => total + n, 0);
  return combine === "sum" ? sum : sum / numbers.length;
}

// The items as labelled sets: by group in the board's own order, or by a column's value in the
// order each value first appears, an item with none under "No value".
function splitItems(read: MondayItems, ref: MondayRef): Array<{ label: string; items: MondayItem[] }> {
  const sets = new Map<string, { label: string; items: MondayItem[] }>();
  if (ref.split === "group") for (const group of read.groups) sets.set(group.id, { label: group.title, items: [] });
  for (const item of read.items) {
    const key = ref.split === "group" ? (item.groupId ?? "") : (item.cells[ref.split_column_id!]?.text ?? "");
    const set = sets.get(key) ?? { label: key || NO_VALUE, items: [] };
    set.items.push(item);
    sets.set(key, set);
  }
  // A group with nothing in it is not a point.
  return [...sets.values()].filter((set) => set.items.length > 0);
}

// What a component draws from the items read. Pure, so it is tested without the network.
export function shapeMondayItems(read: MondayItems, ref: MondayRef, table: boolean): ReportData {
  const column = ref.column_id ? read.columns.find((c) => c.id === ref.column_id) : null;
  if (ref.column_id && (!column || !MONDAY_NUMBER_TYPES.includes(column.type))) throw new ReportError("column_not_found");
  const splitColumn = ref.split === "column" ? read.columns.find((c) => c.id === ref.split_column_id) : null;
  if (ref.split === "column" && !splitColumn) throw new ReportError("column_not_found");
  if (ref.group_id && !read.groups.some((g) => g.id === ref.group_id)) throw new ReportError("bad_config");
  const items = ref.group_id ? read.items.filter((item) => item.groupId === ref.group_id) : read.items;

  if (ref.split === "none") {
    const value = combineItems(items, ref.combine, ref.column_id);
    if (value === null) throw new ReportError("no_values");
    return { kind: "number", value };
  }
  const points: SeriesPoint[] = splitItems({ ...read, items }, ref)
    .slice(0, MAX_SERIES_POINTS)
    .map((set) => ({ label: set.label, value: combineItems(set.items, ref.combine, ref.column_id) }));
  if (points.length === 0 || points.every((p) => p.value === null)) throw new ReportError("no_values");
  if (!table) return { kind: "series", points };
  const valueHeader = column ? `${MONDAY_COMBINE_LABELS[ref.combine]} of ${column.title}` : MONDAY_COMBINE_LABELS.count;
  return { kind: "table", headers: [splitColumn ? splitColumn.title : "Group", valueHeader], rows: points.map((p) => [p.label, p.value]) };
}

export function createMondayReportAdapter(deps: MondayDeps): ReportAdapter {
  return {
    provider: "monday",
    async read(ref, viz, { connection }) {
      const clean = cleanMondayRef(ref, viz);
      if (!clean) throw new ReportError("bad_config");
      const columns = [clean.column_id, clean.split_column_id].filter((id): id is string => id !== null);
      const read = await readMondayItems(deps, connection.id, clean.board_id, columns);
      return shapeMondayItems(read, clean, viz === "table");
    },
  };
}
