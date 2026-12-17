// The top corner of a spreadsheet tab, drawn as a grid a person picks cells from: click a cell,
// then shift-click or drag to another to take the range between them. It only reports what was
// picked; the builder decides whether that is the values or the labels. The grid is a convenience
// over the range fields beside it, which take any range, typed, including one beyond this corner.
import { useRef } from "react";
import { columnLetters, formatRange, parseRange, rectBetween, rectContains, type CellRect } from "../../../supabase/functions/_shared/reports/a1.ts";

const MIN_COLUMNS = 6;
const MIN_ROWS = 8;

export default function SheetCellPicker({
  cells,
  valuesRange,
  labelsRange,
  picking,
  onPick,
}: {
  cells: string[][];
  valuesRange: string;
  labelsRange: string;
  picking: "values" | "labels";
  onPick: (range: string) => void;
}) {
  const anchor = useRef<{ col: number; row: number } | null>(null);
  const dragging = useRef(false);
  const moved = useRef(false);
  const columns = Math.min(26, Math.max(MIN_COLUMNS, ...cells.map((row) => row.length)));
  const rows = Math.max(MIN_ROWS, cells.length);
  const values = parseRange(valuesRange);
  const labels = parseRange(labelsRange);

  function pick(col: number, row: number, extend: boolean) {
    if (!extend || !anchor.current) anchor.current = { col, row };
    onPick(formatRange(rectBetween(anchor.current, { col, row })));
  }
  const shade = (rect: CellRect | null, col: number, row: number) => rectContains(rect, col, row);

  return (
    <div
      className="max-h-80 overflow-auto rounded-md border border-line"
      onPointerUp={() => (dragging.current = false)}
      onPointerLeave={() => (dragging.current = false)}
    >
      <table className="border-collapse text-[12.5px]" aria-label={`Cells to pick the ${picking} from`}>
        <thead>
          <tr>
            <th className="sticky left-0 top-0 z-20 border-b border-r border-line bg-surface-2 px-2 py-1" />
            {Array.from({ length: columns }, (_, c) => (
              <th key={c} scope="col" className="sticky top-0 z-10 min-w-20 border-b border-r border-line bg-surface-2 px-2 py-1 text-center font-medium text-ink-3">
                {columnLetters(c + 1)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, r) => (
            <tr key={r}>
              <th scope="row" className="sticky left-0 z-10 border-b border-r border-line bg-surface-2 px-2 py-1 text-right font-medium text-ink-3">
                {r + 1}
              </th>
              {Array.from({ length: columns }, (_, c) => {
                const col = c + 1;
                const row = r + 1;
                const text = cells[r]?.[c] ?? "";
                const inValues = shade(values, col, row);
                const inLabels = shade(labels, col, row);
                const name = `${columnLetters(col)}${row}`;
                return (
                  <td key={c} className="border-b border-r border-line p-0">
                    <button
                      type="button"
                      aria-label={text ? `${name}: ${text}` : `${name}, empty`}
                      aria-pressed={inValues || inLabels}
                      className={`block h-7 w-full max-w-44 truncate px-2 text-left text-ink transition-colors duration-150 hover:bg-surface-2 ${inValues ? "bg-accent/15 ring-1 ring-inset ring-accent" : inLabels ? "bg-highlight/25 ring-1 ring-inset ring-highlight" : ""}`}
                      onPointerDown={(event) => {
                        if (event.button !== 0 || event.shiftKey) return;
                        dragging.current = true;
                        moved.current = false;
                        pick(col, row, false);
                      }}
                      onPointerEnter={() => {
                        if (!dragging.current) return;
                        moved.current = true;
                        pick(col, row, true);
                      }}
                      onClick={(event) => {
                        // A drag has already picked its range; a click or a key press picks here.
                        if (event.shiftKey) pick(col, row, true);
                        else if (!moved.current) pick(col, row, false);
                        moved.current = false;
                      }}
                    >
                      {text}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
