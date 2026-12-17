// One report component on the dashboard: its name, where it reads from, its figures, and its own
// controls. Whatever goes wrong with its source stays inside this card as a plain line, so one
// broken component never takes the dashboard down: a failed read with earlier figures shows those
// figures and says they are old; one with none says why and offers the way forward. It can be
// dragged by its handle, and moved with the arrow buttons or the keyboard for anyone not dragging.
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowLeft, ArrowRight, GripVertical, Pencil } from "lucide-react";
import { REPORT_ERROR_TEXT } from "../../../supabase/functions/_shared/reports/errors.ts";
import { formatDateTime } from "../../lib/format.ts";
import { REPORT_PROVIDER_LABELS, formatOf } from "../../lib/reports/component.ts";
import type { ReportComponent, ReportErrorCode, ReportResult } from "../../types/database.ts";
import Button from "../ui/Button.tsx";
import IconButton from "../ui/IconButton.tsx";
import { iconButtonClass } from "../ui/iconButtonClass.ts";
import Skeleton from "../ui/Skeleton.tsx";
import { itemTitleClass, metaClass, metaSizeClass, secondaryClass, secondarySizeClass } from "../ui/type.ts";
import ReportView from "./ReportView.tsx";

// Reasons a person fixes by choosing the data again, and reasons they fix in Settings.
const FIX_BY_EDITING: ReadonlySet<ReportErrorCode> = new Set(["bad_config", "tab_not_found", "spreadsheet_not_found", "empty", "not_a_number", "metric_missing", "no_access"]);
const RETRY_LATER: ReadonlySet<ReportErrorCode> = new Set(["rate_limited", "no_answer", "connection_changed"]);

export default function ReportCard({
  component,
  result,
  loading,
  busy,
  canMoveEarlier,
  canMoveLater,
  onMove,
  onEdit,
  onDelete,
  onRetry,
}: {
  component: ReportComponent;
  result: ReportResult | undefined;
  loading: boolean;
  busy: boolean;
  canMoveEarlier: boolean;
  canMoveLater: boolean;
  onMove: (by: -1 | 1) => void;
  onEdit: () => void;
  onDelete: () => void;
  onRetry: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: component.id });
  const wide = component.viz_type !== "number";
  const error = result?.error ?? null;
  const data = result?.data ?? null;
  const titleId = `report-${component.id}-title`;

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex min-w-0 flex-col rounded-lg border bg-surface ${wide ? "sm:col-span-2" : ""} ${isDragging ? "relative z-10 border-line-strong shadow-md" : "border-line"}`}
      aria-labelledby={titleId}
      aria-busy={loading || undefined}
    >
      <div className="flex items-start gap-1 border-b border-line px-2 py-1.5">
        <button
          type="button"
          ref={setActivatorNodeRef}
          className={`${iconButtonClass("md")} cursor-grab touch-none active:cursor-grabbing`}
          aria-label={`Reorder ${component.title}`}
          title="Drag to reorder"
          {...attributes}
          {...listeners}
        >
          <GripVertical size={16} aria-hidden />
        </button>
        <div className="min-w-0 flex-1 py-1.5">
          <h3 id={titleId} className={`${itemTitleClass} [overflow-wrap:anywhere]`}>
            {component.title}
          </h3>
        </div>
        <div className="flex shrink-0">
          <IconButton label={`Move ${component.title} earlier`} disabled={!canMoveEarlier || busy} onClick={() => onMove(-1)}>
            <ArrowLeft size={15} aria-hidden />
          </IconButton>
          <IconButton label={`Move ${component.title} later`} disabled={!canMoveLater || busy} onClick={() => onMove(1)}>
            <ArrowRight size={15} aria-hidden />
          </IconButton>
          <IconButton label={`Edit ${component.title}`} disabled={busy} onClick={onEdit}>
            <Pencil size={15} aria-hidden />
          </IconButton>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between gap-3 p-4">
        {data ? (
          <ReportView title={component.title} viz={component.viz_type} data={data} format={formatOf(component)} />
        ) : error ? (
          <div role="status">
            <p className={`${secondarySizeClass} text-warning`}>{REPORT_ERROR_TEXT[error]}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {FIX_BY_EDITING.has(error) ? (
                <Button variant="secondary" size="sm" onClick={onEdit}>
                  Choose the data again
                </Button>
              ) : null}
              {RETRY_LATER.has(error) || FIX_BY_EDITING.has(error) ? (
                <Button variant="ghost" size="sm" onClick={onRetry} disabled={loading}>
                  Try again
                </Button>
              ) : null}
            </div>
          </div>
        ) : loading ? (
          <div>
            <Skeleton className={wide ? "h-40 w-full" : "h-10 w-32"} />
          </div>
        ) : (
          <p className={secondaryClass}>No figures yet.</p>
        )}

        <div>
          {data && error ? (
            <p className={`${metaSizeClass} text-warning`} role="status">
              Showing figures from {formatDateTime(result?.fetched_at)}. {REPORT_ERROR_TEXT[error]}
            </p>
          ) : null}
          <div className="flex items-center justify-between gap-2">
            <p className={metaClass}>
              {REPORT_PROVIDER_LABELS[component.provider]}
              {data && !error && result?.fetched_at ? `, read ${formatDateTime(result.fetched_at)}` : ""}
            </p>
            <Button variant="danger" size="sm" aria-label={`Delete ${component.title}`} disabled={busy} onClick={onDelete}>
              Delete
            </Button>
          </div>
        </div>
      </div>
    </li>
  );
}
