// The custom dashboard on the Dashboards page: the components a company's admins built for
// themselves, in the order they left them, with Create, Refresh and drag to reorder. The saved
// components are the whole truth of what is here; their figures are read for them by the
// connections function and each card carries its own state, so a source that fails takes down one
// card and never the page. Only someone who manages the company reaches this page, and the
// database hands back only their company's components.
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAsync } from "../../hooks/useAsync.ts";
import { errorMessage } from "../../lib/errors.ts";
import { MAX_COMPONENTS, moveId, nextPosition, withPositions, type draftToInput } from "../../lib/reports/component.ts";
import { listConnections } from "../../services/connections.ts";
import { createReportComponent, deleteReportComponent, listReportComponents, readReportData, reorderReportComponents, updateReportComponent } from "../../services/reports.ts";
import type { ReportComponent, ReportResult } from "../../types/database.ts";
import Button from "../ui/Button.tsx";
import ConfirmDialog from "../ui/ConfirmDialog.tsx";
import Notice from "../ui/Notice.tsx";
import Section from "../ui/Section.tsx";
import SkeletonRows from "../ui/SkeletonRows.tsx";
import { secondaryClass } from "../ui/type.ts";
import ReportBuilder from "./ReportBuilder.tsx";
import ReportCard from "./ReportCard.tsx";

type SavedInput = Extract<ReturnType<typeof draftToInput>, { ok: true }>["input"];

export default function ReportDashboard({ companyId }: { companyId: string }) {
  const components = useAsync(() => listReportComponents(companyId), [companyId]);
  const connections = useAsync(() => listConnections(companyId), [companyId]);
  const [reading, setReading] = useState<"all" | string | null>(null);
  const [readError, setReadError] = useState("");
  const [builder, setBuilder] = useState<{ component: ReportComponent | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [removing, setRemoving] = useState<ReportComponent | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const [orderError, setOrderError] = useState("");
  const [ordering, setOrdering] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const list = components.data ?? [];
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  // Figures are read once the components are known, and again when the company changes. A new
  // company starts with nothing shown: an answer for the last one is never an answer for this one.
  const loaded = components.data !== null;
  const hasAny = list.length > 0;
  const figures = useAsync<ReportResult[]>(() => (loaded && hasAny ? readReportData(companyId) : Promise.resolve([])), [companyId, loaded]);
  const results: Record<string, ReportResult> = Object.fromEntries((figures.data ?? []).map((r) => [r.component_id, r]));
  const setFigures = figures.setData;

  // Answers that arrive for a company the page has since left are dropped.
  const company = useRef(companyId);
  useEffect(() => {
    company.current = companyId;
  }, [companyId]);

  // A read someone asked for: Refresh, Try again, or the one component just saved.
  const read = useCallback(
    async (options: { refresh?: boolean; componentId?: string } = {}) => {
      setReading(options.componentId ?? "all");
      setReadError("");
      try {
        const answers = await readReportData(companyId, options);
        if (company.current !== companyId) return;
        const fresh = new Map(answers.map((a) => [a.component_id, a]));
        setFigures((prev) => (options.componentId ? [...(prev ?? []).filter((r) => !fresh.has(r.component_id)), ...answers] : answers));
      } catch (err) {
        if (company.current === companyId) setReadError(errorMessage(err, "The figures could not be read. Try again in a moment."));
      } finally {
        if (company.current === companyId) setReading(null);
      }
    },
    [companyId, setFigures],
  );

  async function save(input: SavedInput) {
    const editing = builder?.component ?? null;
    setSaving(true);
    setSaveError("");
    try {
      const saved = editing ? await updateReportComponent(companyId, editing.id, input) : await createReportComponent({ ...input, company_id: companyId, position: nextPosition(list) });
      components.setData((prev) => (editing ? (prev ?? []).map((c) => (c.id === saved.id ? saved : c)) : [...(prev ?? []), saved]));
      setFigures((prev) => (prev ?? []).filter((r) => r.component_id !== saved.id));
      setBuilder(null);
      void read({ componentId: saved.id });
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!removing) return;
    setRemoveBusy(true);
    setRemoveError("");
    try {
      await deleteReportComponent(companyId, removing.id);
      components.setData((prev) => (prev ?? []).filter((c) => c.id !== removing.id));
      setRemoving(null);
    } catch (err) {
      setRemoveError(errorMessage(err));
    } finally {
      setRemoveBusy(false);
    }
  }

  // Shows the new order at once, saves only the rows that moved, and puts the old order back if
  // the save fails.
  async function reorder(from: number, to: number) {
    const before = list;
    const order = moveId(before.map((c) => c.id), from, to);
    const after = withPositions(before, order);
    const moves = after.filter((c) => before.find((b) => b.id === c.id)?.position !== c.position).map((c) => ({ id: c.id, position: c.position }));
    if (moves.length === 0) return;
    components.setData(after);
    setOrderError("");
    setOrdering(true);
    setAnnouncement(`${before[from].title} moved to place ${to + 1} of ${before.length}.`);
    try {
      await reorderReportComponents(companyId, moves);
    } catch (err) {
      components.setData(before);
      setOrderError(errorMessage(err, "The new order could not be saved."));
    } finally {
      setOrdering(false);
    }
  }

  function onDragEnd(event: DragEndEvent) {
    const from = list.findIndex((c) => c.id === event.active.id);
    const to = event.over ? list.findIndex((c) => c.id === event.over!.id) : -1;
    if (from >= 0 && to >= 0 && from !== to) void reorder(from, to);
  }

  const full = list.length >= MAX_COMPONENTS;
  const actions = (
    <div className="flex gap-2">
      {list.length > 0 ? (
        <Button variant="secondary" size="sm" onClick={() => void read({ refresh: true })} disabled={reading !== null}>
          {reading === "all" ? "Refreshing..." : "Refresh"}
        </Button>
      ) : null}
      <Button size="sm" onClick={() => setBuilder({ component: null })} disabled={full || connections.data === null} title={full ? `A dashboard holds up to ${MAX_COMPONENTS} components.` : undefined}>
        Create
      </Button>
    </div>
  );

  return (
    <Section eyebrow="Sales & Finance" title="Your dashboard" description="Figures and charts read straight from your connected spreadsheets and QuickBooks. Read-only: nothing here changes the source." actions={actions}>
      {components.error ? <Notice tone="error">{components.error}</Notice> : null}
      {figures.error || readError ? <Notice tone="error" className="mb-4">{readError || figures.error}</Notice> : null}
      {orderError ? <Notice tone="error" className="mb-4">{orderError}</Notice> : null}
      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>

      {components.loading && components.data === null ? (
        <SkeletonRows />
      ) : list.length === 0 && !components.error ? (
        <div className="rounded-md border border-dashed border-line-strong px-6 py-8 text-center">
          <p className="text-sm font-medium text-ink">Nothing here yet</p>
          <p className={`mx-auto mt-1 max-w-md ${secondaryClass}`}>
            Create a component to show a number, a chart or a table from a connected source. Sources are connected in{" "}
            <Link to="/settings/connections" className="text-link hover:underline">Settings</Link>.
          </p>
        </div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={list.map((c) => c.id)} strategy={rectSortingStrategy}>
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Dashboard components">
              {list.map((component, index) => (
                <ReportCard
                  key={component.id}
                  component={component}
                  result={results[component.id]}
                  loading={figures.loading || reading === "all" || reading === component.id}
                  busy={ordering}
                  canMoveEarlier={index > 0}
                  canMoveLater={index < list.length - 1}
                  onMove={(by) => void reorder(index, index + by)}
                  onEdit={() => {
                    setSaveError("");
                    setBuilder({ component });
                  }}
                  onDelete={() => {
                    setRemoveError("");
                    setRemoving(component);
                  }}
                  onRetry={() => void read({ refresh: true, componentId: component.id })}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}

      {builder ? (
        <ReportBuilder companyId={companyId} connections={connections.data ?? []} component={builder.component} saving={saving} saveError={saveError} onSave={(input) => void save(input)} onClose={() => setBuilder(null)} />
      ) : null}
      {removing ? (
        <ConfirmDialog
          title={`Delete ${removing.title}?`}
          body="This removes the component from the dashboard. Nothing in the source it reads is changed."
          confirmLabel="Delete"
          busy={removeBusy}
          error={removeError}
          onConfirm={() => void remove()}
          onCancel={() => setRemoving(null)}
        />
      ) : null}
    </Section>
  );
}
