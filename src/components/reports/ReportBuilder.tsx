// The Create and Edit flow for a report component, in four steps: what to draw, which connected
// source to read, what to read from it, and a name with a live preview. A Google Sheets component
// points at cells picked from the sheet itself; a QuickBooks one picks a figure, a period and a
// breakdown from a fixed list, and a monday.com one picks a board and its columns from lists read
// from the board (MondayData), so nothing a person types ever reaches either. Nothing is
// saved until the last step, and what is saved is the whole definition of the component.
import { useState } from "react";
import { REPORT_ERROR_TEXT } from "../../../supabase/functions/_shared/reports/errors.ts";
import { cleanSourceRef } from "../../../supabase/functions/_shared/reports/config.ts";
import { QBO_BREAKDOWN_LABELS, QBO_METRICS, QBO_PERIODS, breakdownsFor, qboMetric } from "../../../supabase/functions/_shared/reports/quickbooksCatalog.ts";
import { parseSpreadsheetUrl, sheetsUrl } from "../../../supabase/functions/_shared/sync/links.ts";
import { useAsync } from "../../hooks/useAsync.ts";
import { errorMessage } from "../../lib/errors.ts";
import { EMPTY_MONDAY, FORMAT_OPTIONS, MAX_TITLE, REPORT_PROVIDER_LABELS, VIZ_OPTIONS, defaultFormat, draftFromComponent, draftToInput, mondayRefFor, suggestTitle, type ReportDraft } from "../../lib/reports/component.ts";
import { previewReport, readSheetGrid, type ReportPreview, type SheetGrid } from "../../services/reports.ts";
import type { CompanyConnection, MondayRef, QuickBooksRef, ReportComponent, ReportErrorCode, ReportProvider, SheetsRef, VizType } from "../../types/database.ts";
import Button from "../ui/Button.tsx";
import Field from "../ui/Field.tsx";
import Modal from "../ui/Modal.tsx";
import Notice from "../ui/Notice.tsx";
import Skeleton from "../ui/Skeleton.tsx";
import { helpClass, inputClass, labelClass, selectClass } from "../ui/forms.ts";
import { metaClass, secondaryClass } from "../ui/type.ts";
import MondayData from "./MondayData.tsx";
import ReportView from "./ReportView.tsx";
import SheetCellPicker from "./SheetCellPicker.tsx";

const STEPS = ["Type", "Source", "Data", "Name"] as const;
const PROVIDERS: ReportProvider[] = ["google_sheets", "quickbooks", "monday"];
const isReportProvider = (provider: string): provider is ReportProvider => PROVIDERS.includes(provider as ReportProvider);

type SheetsDraft = { link: string; spreadsheet_id: string; sheet_gid: number | null; values_range: string; labels_range: string };
const EMPTY_SHEET: SheetsDraft = { link: "", spreadsheet_id: "", sheet_gid: null, values_range: "", labels_range: "" };
const DEFAULT_QBO: QuickBooksRef = { metric: "revenue", period: "this_year", breakdown: "total" };

function sheetDraftOf(component: ReportComponent | null): SheetsDraft {
  if (!component || component.provider !== "google_sheets") return EMPTY_SHEET;
  const ref = component.source_ref as SheetsRef;
  return { link: sheetsUrl(ref.spreadsheet_id, ref.sheet_gid), spreadsheet_id: ref.spreadsheet_id, sheet_gid: ref.sheet_gid, values_range: ref.values_range, labels_range: ref.labels_range ?? "" };
}

// The reference a draft would save, as the checker will see it.
function refOf(provider: ReportProvider, sheet: SheetsDraft, qbo: QuickBooksRef, monday: MondayRef): unknown {
  if (provider === "quickbooks") return qbo;
  if (provider === "monday") return monday;
  return { spreadsheet_id: sheet.spreadsheet_id, sheet_gid: sheet.sheet_gid, values_range: sheet.values_range, labels_range: sheet.labels_range.trim() || null };
}

const DATA_HELP: Record<VizType, string> = {
  number: "Pick one cell. A range is added up.",
  bar: "Pick one row or column of numbers, and the labels that sit beside them.",
  line: "Pick one row or column of numbers, and the labels that sit beside them.",
  pie: "Pick one row or column of numbers, and the labels that sit beside them.",
  table: "Pick a block of cells. Its first row is read as the headings.",
};

function ChoiceCard({ name, checked, disabled = false, title, description, onChange }: { name: string; checked: boolean; disabled?: boolean; title: string; description: string; onChange: () => void }) {
  return (
    <label className={`flex cursor-pointer gap-3 rounded-md border p-3 transition-colors duration-150 ${checked ? "border-accent bg-surface-2" : "border-line hover:border-line-strong"} ${disabled ? "cursor-not-allowed opacity-60" : ""}`}>
      <input type="radio" name={name} className="mt-1 h-4 w-4 shrink-0 accent-accent" checked={checked} disabled={disabled} onChange={onChange} />
      <span className="min-w-0">
        <span className="block text-sm font-medium text-ink">{title}</span>
        <span className={`block ${metaClass}`}>{description}</span>
      </span>
    </label>
  );
}

function SheetsData({ companyId, connectionId, viz, sheet, onChange }: { companyId: string; connectionId: string; viz: VizType; sheet: SheetsDraft; onChange: (next: SheetsDraft) => void }) {
  const [grid, setGrid] = useState<SheetGrid | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState("");
  const [picking, setPicking] = useState<"values" | "labels">("values");
  const charts = viz === "bar" || viz === "line" || viz === "pie";

  async function load(spreadsheetId: string, gid: number | null, current: SheetsDraft) {
    setTouched(true);
    setLoading(true);
    setProblem("");
    try {
      const answer = await readSheetGrid(companyId, connectionId, spreadsheetId, gid);
      if (answer.grid) {
        setGrid(answer.grid);
        onChange({ ...current, spreadsheet_id: spreadsheetId, sheet_gid: answer.grid.tab.gid });
      } else {
        setGrid(null);
        setProblem(REPORT_ERROR_TEXT[answer.error ?? "no_answer"]);
      }
    } catch (err) {
      setGrid(null);
      setProblem(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  // An existing component opens with its sheet already read.
  const [opened] = useState(sheet);
  const initial = useAsync(() => (opened.spreadsheet_id ? readSheetGrid(companyId, connectionId, opened.spreadsheet_id, opened.sheet_gid) : Promise.resolve(null)), [companyId, connectionId]);
  const [touched, setTouched] = useState(false);
  const shownGrid = touched ? grid : (initial.data?.grid ?? null);
  const shownProblem = touched ? problem : initial.error || (initial.data && !initial.data.grid ? REPORT_ERROR_TEXT[initial.data.error ?? "no_answer"] : "");
  const busy = loading || (!touched && initial.loading);

  function open() {
    const parsed = parseSpreadsheetUrl(sheet.link.trim());
    if (!parsed) {
      setTouched(true);
      setProblem("That does not look like a Google Sheets link.");
      return;
    }
    void load(parsed.spreadsheetId, parsed.gid, { ...sheet, values_range: "", labels_range: "" });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Google Sheets link" htmlFor="report-sheet-link" hint="Open the spreadsheet and copy its address. It is only ever read." className="min-w-0 flex-1">
          <input id="report-sheet-link" className={inputClass} value={sheet.link} placeholder="https://docs.google.com/spreadsheets/d/..." onChange={(e) => onChange({ ...sheet, link: e.target.value })} />
        </Field>
        <Button variant="secondary" onClick={open} disabled={busy || !sheet.link.trim()} className="mb-[26px]">
          {busy ? "Opening..." : "Open sheet"}
        </Button>
      </div>
      {shownProblem ? <Notice tone="error">{shownProblem}</Notice> : null}
      {busy && !shownGrid ? <Skeleton className="h-40 w-full" /> : null}
      {shownGrid ? (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Tab" htmlFor="report-sheet-tab">
              <select
                id="report-sheet-tab"
                className={selectClass}
                value={shownGrid.tab.gid}
                disabled={busy}
                onChange={(e) => void load(sheet.spreadsheet_id, Number(e.target.value), { ...sheet, values_range: "", labels_range: "" })}
              >
                {shownGrid.tabs.map((tab) => (
                  <option key={tab.gid} value={tab.gid}>
                    {tab.title}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={viz === "table" ? "Cells" : "Values"} htmlFor="report-values-range" hint="For example B2 or B2:B13.">
              <input id="report-values-range" className={inputClass} value={sheet.values_range} onFocus={() => setPicking("values")} onChange={(e) => onChange({ ...sheet, values_range: e.target.value })} />
            </Field>
            {charts ? (
              <Field label="Labels (optional)" htmlFor="report-labels-range" hint="The same length as the values.">
                <input id="report-labels-range" className={inputClass} value={sheet.labels_range} onFocus={() => setPicking("labels")} onChange={(e) => onChange({ ...sheet, labels_range: e.target.value })} />
              </Field>
            ) : null}
          </div>
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className={secondaryClass}>{DATA_HELP[viz]} Click a cell, then shift-click or drag to take a range.</p>
              {charts ? (
                <div role="group" aria-label="What a click in the grid picks" className="flex gap-1">
                  <Button variant={picking === "values" ? "secondary" : "ghost"} size="sm" aria-pressed={picking === "values"} onClick={() => setPicking("values")}>
                    Picking values
                  </Button>
                  <Button variant={picking === "labels" ? "secondary" : "ghost"} size="sm" aria-pressed={picking === "labels"} onClick={() => setPicking("labels")}>
                    Picking labels
                  </Button>
                </div>
              ) : null}
            </div>
            <SheetCellPicker
              cells={shownGrid.cells}
              valuesRange={sheet.values_range}
              labelsRange={charts ? sheet.labels_range : ""}
              picking={charts ? picking : "values"}
              onPick={(range) => onChange(charts && picking === "labels" ? { ...sheet, labels_range: range } : { ...sheet, values_range: range })}
            />
            <p className={helpClass}>The grid shows the first 100 rows and columns A to Z of {shownGrid.tab.title}. Type a range above to read cells beyond it.</p>
          </div>
        </>
      ) : null}
    </div>
  );
}

function QuickBooksData({ viz, value, onChange }: { viz: VizType; value: QuickBooksRef; onChange: (next: QuickBooksRef) => void }) {
  const metric = qboMetric(value.metric) ?? QBO_METRICS[0];
  const breakdowns = breakdownsFor(viz, metric);
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Field label="Figure" htmlFor="report-qbo-metric" hint={metric.description}>
        <select
          id="report-qbo-metric"
          className={selectClass}
          value={metric.key}
          onChange={(e) => {
            const next = qboMetric(e.target.value) ?? metric;
            const allowed = breakdownsFor(viz, next);
            onChange({ ...value, metric: next.key, breakdown: allowed.includes(value.breakdown) ? value.breakdown : allowed[0] });
          }}
        >
          {QBO_METRICS.map((m) => (
            <option key={m.key} value={m.key}>
              {m.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Period" htmlFor="report-qbo-period" hint={metric.balance ? "A balance is read as of today, or the period's last day once it has ended." : "Calendar periods, in the company's time zone."}>
        <select id="report-qbo-period" className={selectClass} value={value.period} onChange={(e) => onChange({ ...value, period: e.target.value as QuickBooksRef["period"] })}>
          {QBO_PERIODS.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </select>
      </Field>
      {breakdowns.length > 1 ? (
        <Field label="Broken down" htmlFor="report-qbo-breakdown">
          <select id="report-qbo-breakdown" className={selectClass} value={value.breakdown} onChange={(e) => onChange({ ...value, breakdown: e.target.value as QuickBooksRef["breakdown"] })}>
            {breakdowns.map((b) => (
              <option key={b} value={b}>
                {QBO_BREAKDOWN_LABELS[b]}
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <div>
          <p className={labelClass}>Broken down</p>
          <p className={`mt-3 ${secondaryClass}`}>{QBO_BREAKDOWN_LABELS[breakdowns[0]]}</p>
        </div>
      )}
    </div>
  );
}

export default function ReportBuilder({
  companyId,
  connections,
  component,
  saving,
  saveError,
  onSave,
  onClose,
}: {
  companyId: string;
  connections: CompanyConnection[];
  // The component being edited, or null to create one.
  component: ReportComponent | null;
  saving: boolean;
  saveError: string;
  onSave: (input: Extract<ReturnType<typeof draftToInput>, { ok: true }>["input"]) => void;
  onClose: () => void;
}) {
  const sources = connections.filter((c): c is CompanyConnection & { provider: ReportProvider } => isReportProvider(c.provider));
  const usable = sources.filter((c) => c.status === "connected");
  const start = component ? draftFromComponent(component) : null;

  const [step, setStep] = useState(component ? 2 : 0);
  const [viz, setViz] = useState<VizType>(start?.viz_type ?? "number");
  const [connectionId, setConnectionId] = useState(start?.connection_id ?? (usable.length === 1 ? usable[0].id : ""));
  const [sheet, setSheet] = useState<SheetsDraft>(() => sheetDraftOf(component));
  const [qbo, setQbo] = useState<QuickBooksRef>(component?.provider === "quickbooks" ? (component.source_ref as QuickBooksRef) : DEFAULT_QBO);
  const [monday, setMonday] = useState<MondayRef>(component?.provider === "monday" ? (component.source_ref as MondayRef) : EMPTY_MONDAY);
  const [mondayTitle, setMondayTitle] = useState("");
  const [title, setTitle] = useState(start?.title ?? "");
  const [format, setFormat] = useState(start?.format ?? "number");
  const [formatChosen, setFormatChosen] = useState(Boolean(start));
  const [problem, setProblem] = useState("");

  const connection = sources.find((c) => c.id === connectionId) ?? null;
  const provider: ReportProvider = connection?.provider ?? start?.provider ?? "google_sheets";
  // A chart of QuickBooks figures cannot be one total, and a number cannot be a breakdown.
  const qboMetricDef = qboMetric(qbo.metric) ?? QBO_METRICS[0];
  const qboAllowed = breakdownsFor(viz, qboMetricDef);
  const qboRef: QuickBooksRef = qboAllowed.includes(qbo.breakdown) ? qbo : { ...qbo, breakdown: qboAllowed[0] };
  const mondayRef = mondayRefFor(viz, monday);
  const sourceRef = refOf(provider, sheet, qboRef, mondayRef);
  const draft: ReportDraft = { title, viz_type: viz, provider, connection_id: connectionId, source_ref: sourceRef, format: formatChosen ? format : defaultFormat(provider) };
  const refKey = JSON.stringify([provider, viz, connectionId, sourceRef]);

  // The last step reads what the component would show, live, each time the choice changes.
  // refKey stands for everything the preview reads.
  const onLastStep = step === 3;
  const read = useAsync<ReportPreview | null>(
    () => (onLastStep ? previewReport({ company_id: companyId, connection_id: connectionId, provider, viz_type: viz, source_ref: sourceRef }) : Promise.resolve(null)),
    [onLastStep, refKey, companyId],
  );
  const preview = { loading: onLastStep && read.loading, answer: read.data, failed: read.error };

  function next() {
    setProblem("");
    if (step === 1 && !connection) return setProblem("Choose a connected source.");
    if (step === 2) {
      if (!cleanSourceRef(provider, viz, sourceRef)) {
        const charts = viz !== "number" && viz !== "table";
        if (provider === "monday") return setProblem(mondayRef.board_id ? "Choose the column to read, or count the board's items instead." : "Choose a board.");
        return setProblem(provider === "quickbooks" ? "Choose a figure and a period." : charts ? "Pick one row or column of values. Labels, if any, must be the same length." : "Open a sheet and pick the cells to read.");
      }
      if (!title.trim()) setTitle(provider === "monday" ? mondayTitle : suggestTitle(draft));
    }
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  }

  function save() {
    const result = draftToInput(draft);
    if (!result.ok) return setProblem(result.error);
    setProblem("");
    onSave(result.input);
  }

  const close = () => {
    if (!saving) onClose();
  };
  const previewError: ReportErrorCode | null = preview.answer?.error ?? null;

  return (
    <Modal onClose={close} labelledBy="report-builder-title" size="xl">
      <div className="p-6">
        <h2 id="report-builder-title" className="font-display text-lg text-heading">
          {component ? `Edit ${component.title}` : "Create a component"}
        </h2>
        <ol className="mt-3 flex flex-wrap gap-x-4 gap-y-1" aria-label="Steps">
          {STEPS.map((label, i) => (
            <li key={label} aria-current={i === step ? "step" : undefined} className={`text-[12.5px] ${i === step ? "font-medium text-ink" : "text-ink-3"}`}>
              {i + 1}. {label}
            </li>
          ))}
        </ol>

        <div className="mt-5">
          {step === 0 ? (
            <fieldset>
              <legend className={labelClass}>What should it show</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {VIZ_OPTIONS.map((option) => (
                  <ChoiceCard key={option.key} name="report-viz" checked={viz === option.key} title={option.label} description={option.description} onChange={() => setViz(option.key)} />
                ))}
              </div>
            </fieldset>
          ) : null}

          {step === 1 ? (
            <fieldset>
              <legend className={labelClass}>Where the figures come from</legend>
              {sources.length === 0 ? (
                <p className={`mt-2 ${secondaryClass}`}>No Google Sheets, QuickBooks or Monday.com account is connected yet. Connect one in Settings, then come back.</p>
              ) : (
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {sources.map((c) => (
                    <ChoiceCard
                      key={c.id}
                      name="report-source"
                      checked={connectionId === c.id}
                      disabled={c.status !== "connected"}
                      title={REPORT_PROVIDER_LABELS[c.provider]}
                      description={c.status === "connected" ? `${c.external_account_name ?? "Connected"}. Read-only.` : "Not connected. Connect it in Settings."}
                      onChange={() => setConnectionId(c.id)}
                    />
                  ))}
                </div>
              )}
            </fieldset>
          ) : null}

          {step === 2 && connection ? (
            provider === "google_sheets" ? (
              <SheetsData companyId={companyId} connectionId={connection.id} viz={viz} sheet={sheet} onChange={setSheet} />
            ) : provider === "monday" ? (
              <MondayData
                companyId={companyId}
                connectionId={connection.id}
                viz={viz}
                value={mondayRef}
                onChange={(next, suggested) => {
                  setMonday(next);
                  setMondayTitle(suggested);
                }}
              />
            ) : (
              <QuickBooksData viz={viz} value={qboRef} onChange={setQbo} />
            )
          ) : null}
          {step === 2 && !connection ? <p className={secondaryClass}>This component's source is no longer connected. Go back and choose a source.</p> : null}

          {step === 3 ? (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
              <div className="space-y-4">
                <Field label="Name" htmlFor="report-title">
                  <input id="report-title" className={inputClass} value={title} maxLength={MAX_TITLE} autoFocus onChange={(e) => setTitle(e.target.value)} />
                </Field>
                <Field label="Show values as" htmlFor="report-format" hint="A percent reads a spreadsheet's own percent cells, so 0.25 shows as 25%.">
                  <select
                    id="report-format"
                    className={selectClass}
                    value={draft.format}
                    onChange={(e) => {
                      setFormat(e.target.value as ReportDraft["format"]);
                      setFormatChosen(true);
                    }}
                  >
                    {FORMAT_OPTIONS.map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="min-w-0 rounded-lg border border-line p-4" aria-busy={preview.loading || undefined}>
                <p className={labelClass}>Preview</p>
                <div className="mt-3">
                  {preview.loading ? (
                    <Skeleton className="h-24 w-full" />
                  ) : preview.failed ? (
                    <p className="text-[13px] text-danger" role="alert">{preview.failed}</p>
                  ) : previewError ? (
                    <p className="text-[13px] text-warning" role="status">{REPORT_ERROR_TEXT[previewError]}</p>
                  ) : preview.answer?.data ? (
                    <ReportView title={title || "Preview"} viz={viz} data={preview.answer.data} format={draft.format} />
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {problem ? <Notice tone="error" className="mt-4">{problem}</Notice> : null}
        {saveError ? <Notice tone="error" className="mt-4">{saveError}</Notice> : null}

        <div className="mt-6 flex flex-wrap justify-between gap-2">
          <Button variant="ghost" onClick={close} disabled={saving}>
            Cancel
          </Button>
          <div className="flex gap-2">
            {step > 0 ? (
              <Button
                variant="secondary"
                disabled={saving}
                onClick={() => {
                  setProblem("");
                  setStep((s) => s - 1);
                }}
              >
                Back
              </Button>
            ) : null}
            {step < STEPS.length - 1 ? (
              <Button onClick={next}>Next</Button>
            ) : (
              <Button onClick={save} disabled={saving || preview.loading}>
                {saving ? "Saving..." : component ? "Save changes" : "Add to dashboard"}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
