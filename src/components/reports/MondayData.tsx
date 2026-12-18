// The Data step of the report builder for a monday.com board: which board, how its items are
// combined (a total or an average of a numbers column, or a count of items), which items count
// (the whole board or one group) and, for a chart or a table, what each point stands for. Every
// choice is made from lists read from the board itself, by name, and saved by monday's own ids, so
// nothing a person types is ever sent to monday and a renamed column keeps working.
import { REPORT_ERROR_TEXT } from "../../../supabase/functions/_shared/reports/errors.ts";
import { MONDAY_NUMBER_TYPES, MONDAY_SPLIT_TYPES } from "../../../supabase/functions/_shared/reports/monday.ts";
import { MONDAY_COMBINE_LABELS } from "../../../supabase/functions/_shared/reports/mondayAdapter.ts";
import { useAsync } from "../../hooks/useAsync.ts";
import { MAX_TITLE } from "../../lib/reports/component.ts";
import { listMondayBoards, readMondayBoard, type MondayBoard } from "../../services/reports.ts";
import type { MondayCombine, MondayRef, VizType } from "../../types/database.ts";
import Field from "../ui/Field.tsx";
import Notice from "../ui/Notice.tsx";
import Skeleton from "../ui/Skeleton.tsx";
import { selectClass } from "../ui/forms.ts";
import { secondaryClass } from "../ui/type.ts";

const COMBINES: MondayCombine[] = ["sum", "average", "count"];
const POINT_NAMES: Record<VizType, string> = { number: "figure", bar: "bar", line: "point", pie: "slice", table: "row" };
const GROUP_SPLIT = "__group__";

// A name for the component, from what was chosen.
function titleFor(ref: MondayRef, board: MondayBoard | null): string {
  if (!board) return "";
  const column = board.columns.find((c) => c.id === ref.column_id);
  const title = ref.combine === "count" ? `Items on ${board.name}` : column ? `${MONDAY_COMBINE_LABELS[ref.combine]} of ${column.title}` : "";
  return title.slice(0, MAX_TITLE);
}

export default function MondayData({
  companyId,
  connectionId,
  viz,
  value,
  onChange,
}: {
  companyId: string;
  connectionId: string;
  viz: VizType;
  value: MondayRef;
  // The reference as it now stands, and a name to suggest for it.
  onChange: (next: MondayRef, suggestedTitle: string) => void;
}) {
  const boards = useAsync(() => listMondayBoards(companyId, connectionId), [companyId, connectionId]);
  const detail = useAsync(() => (value.board_id ? readMondayBoard(companyId, connectionId, value.board_id) : Promise.resolve(null)), [companyId, connectionId, value.board_id]);

  const list = boards.data?.boards ?? [];
  const board = detail.data?.board ?? null;
  const listProblem = boards.error || (boards.data && !boards.data.boards ? REPORT_ERROR_TEXT[boards.data.error ?? "no_answer"] : "");
  const boardProblem = detail.error || (detail.data && !detail.data.board ? REPORT_ERROR_TEXT[detail.data.error ?? "no_answer"] : "");
  const numberColumns = board?.columns.filter((c) => MONDAY_NUMBER_TYPES.includes(c.type)) ?? [];
  const splitColumns = board?.columns.filter((c) => MONDAY_SPLIT_TYPES.includes(c.type)) ?? [];
  const charts = viz !== "number";
  const set = (patch: Partial<MondayRef>) => {
    const next = { ...value, ...patch };
    onChange(next, titleFor(next, board));
  };

  if (boards.loading) return <Skeleton className="h-24 w-full" />;
  if (listProblem) return <Notice tone="error">{listProblem}</Notice>;

  return (
    <div className="space-y-4">
      <Field label="Board" htmlFor="report-monday-board" hint="The boards the connected account can see, most recently used first. A board is only ever read.">
        <select
          id="report-monday-board"
          className={selectClass}
          value={value.board_id}
          onChange={(e) => onChange({ ...value, board_id: e.target.value, column_id: null, group_id: null, split_column_id: null, split: value.split === "column" ? "group" : value.split }, "")}
        >
          <option value="">Choose a board</option>
          {value.board_id && !list.some((b) => b.id === value.board_id) ? <option value={value.board_id}>{board?.name || "The board chosen before"}</option> : null}
          {list.map((b) => (
            <option key={b.id} value={b.id}>
              {b.workspace ? `${b.name} (${b.workspace})` : b.name}
            </option>
          ))}
        </select>
      </Field>
      {list.length === 0 && !value.board_id ? <p className={secondaryClass}>The connected account has no boards to read yet.</p> : null}

      {value.board_id && detail.loading ? <Skeleton className="h-20 w-full" /> : null}
      {value.board_id && !detail.loading && boardProblem ? <Notice tone="error">{boardProblem}</Notice> : null}

      {board && !detail.loading ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Figure" htmlFor="report-monday-combine" hint="An item with nothing in the column is left out, never counted as zero.">
            <select
              id="report-monday-combine"
              className={selectClass}
              value={value.combine}
              onChange={(e) => {
                const combine = e.target.value as MondayCombine;
                set({ combine, column_id: combine === "count" ? null : value.column_id });
              }}
            >
              {COMBINES.map((c) => (
                <option key={c} value={c}>
                  {MONDAY_COMBINE_LABELS[c]}
                </option>
              ))}
            </select>
          </Field>
          {value.combine !== "count" ? (
            <Field label="Column" htmlFor="report-monday-column" hint={numberColumns.length === 0 ? "This board has no numbers column. Count its items instead." : "Numbers and formula columns."}>
              <select id="report-monday-column" className={selectClass} value={value.column_id ?? ""} disabled={numberColumns.length === 0} onChange={(e) => set({ column_id: e.target.value || null })}>
                <option value="">Choose a column</option>
                {numberColumns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          {charts ? (
            <Field label={`One ${POINT_NAMES[viz]} for each`} htmlFor="report-monday-split">
              <select
                id="report-monday-split"
                className={selectClass}
                value={value.split === "column" ? (value.split_column_id ?? "") : GROUP_SPLIT}
                onChange={(e) => (e.target.value === GROUP_SPLIT ? set({ split: "group", split_column_id: null, group_id: null }) : set({ split: "column", split_column_id: e.target.value }))}
              >
                <option value={GROUP_SPLIT}>Group</option>
                {splitColumns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          {!charts || value.split === "column" ? (
            <Field label="Items from" htmlFor="report-monday-group">
              <select id="report-monday-group" className={selectClass} value={value.group_id ?? ""} onChange={(e) => set({ group_id: e.target.value || null })}>
                <option value="">The whole board</option>
                {board.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
