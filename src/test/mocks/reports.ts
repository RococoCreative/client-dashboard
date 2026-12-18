// The reports service on in-memory data, for page tests and the demo. Same exports as
// src/services/reports.ts, plus setters a test uses to put a component into a given state. Every
// company with a connected spreadsheet account starts with a few plainly fictional components,
// one of them failing, so every state of a component can be seen without a backend.
import type { ReportData, ReportErrorCode, ReportResult } from "../../../supabase/functions/_shared/reports/types.ts";
import { cleanSourceRef } from "../../../supabase/functions/_shared/reports/config.ts";
import { MAX_COMPONENTS, type ReportComponentInput } from "../../lib/reports/component.ts";
import type { ReportComponent, ReportProvider, VizType } from "../../types/database.ts";
import { fromAll } from "../fixtures.ts";

export type ReportComponentPatch = Partial<Omit<ReportComponentInput, "company_id">>;
export interface ReportPreview { data: ReportData | null; error: ReportErrorCode | null }
export interface SheetGrid { title: string; tabs: Array<{ gid: number; title: string }>; tab: { gid: number; title: string }; range: string; cells: string[][] }
export interface SheetGridAnswer { grid: SheetGrid | null; error: ReportErrorCode | null }
export interface MondayBoardSummary { id: string; name: string; workspace: string | null }
export interface MondayBoard { id: string; name: string; groups: Array<{ id: string; title: string }>; columns: Array<{ id: string; title: string; type: string }> }
export interface MondayBoardsAnswer { boards: MondayBoardSummary[] | null; error: ReportErrorCode | null }
export interface MondayBoardAnswer { board: MondayBoard | null; error: ReportErrorCode | null }
export interface PreviewRequest { company_id: string; connection_id: string; provider: ReportProvider; viz_type: VizType; source_ref: unknown }

const STAMP = "2026-11-09T14:00:00.000Z";
const SPREADSHEET = "sample-spreadsheet-id-0001";
const MONTHS: ReportData = {
  kind: "series",
  points: [
    { label: "Jun", value: 182000 },
    { label: "Jul", value: 214000 },
    { label: "Aug", value: 198500 },
    { label: "Sep", value: 251000 },
    { label: "Oct", value: 236400 },
  ],
};
const TABLE: ReportData = { kind: "table", headers: ["Job", "Stage", "Value"], rows: [["Sample job 101", "Design", 48000], ["Sample job 102", "Build", 212000], ["Sample job 103", "Closeout", null]] };
const SAMPLE: Record<VizType, ReportData> = { number: { kind: "number", value: 482000 }, bar: MONTHS, line: MONTHS, pie: MONTHS, table: TABLE };

const GRID: SheetGrid = {
  title: "Sample reporting workbook",
  tabs: [{ gid: 0, title: "Sample sales" }, { gid: 42, title: "Sample finance" }],
  tab: { gid: 0, title: "Sample sales" },
  range: "A1:Z100",
  cells: [
    ["Month", "Revenue", "Jobs"],
    ["Jun", "$182,000", "4"],
    ["Jul", "$214,000", "5"],
    ["Aug", "$198,500", "4"],
    ["Sep", "$251,000", "6"],
    ["Oct", "$236,400", "5"],
    ["", "", ""],
    ["Open pipeline", "$482,000", ""],
  ],
};

function seed(): { components: ReportComponent[]; results: Map<string, ReportResult> } {
  const components: ReportComponent[] = [];
  const results = new Map<string, ReportResult>();
  for (const connection of fromAll((b) => b.connections)) {
    if (connection.provider !== "google_sheets" || connection.status !== "connected") continue;
    const base = { company_id: connection.company_id, connection_id: connection.id, provider: "google_sheets" as const, created_by: null, updated_by: null, created_at: STAMP, updated_at: STAMP };
    const id = (n: number) => `${connection.id}-report-${n}`;
    const ref = (values_range: string, labels_range: string | null = null) => ({ spreadsheet_id: SPREADSHEET, sheet_gid: 0, values_range, labels_range });
    components.push(
      { ...base, id: id(1), title: "Sample open pipeline", viz_type: "number", source_ref: ref("B8"), options: { format: "currency" }, position: 0 },
      { ...base, id: id(2), title: "Sample revenue by month", viz_type: "bar", source_ref: ref("B2:B6", "A2:A6"), options: { format: "currency" }, position: 1 },
      { ...base, id: id(3), title: "Sample margin", viz_type: "number", source_ref: ref("D8"), options: { format: "percent" }, position: 2 },
    );
    results.set(id(1), { component_id: id(1), data: SAMPLE.number, fetched_at: STAMP, error: null });
    results.set(id(2), { component_id: id(2), data: MONTHS, fetched_at: STAMP, error: null });
    results.set(id(3), { component_id: id(3), data: null, fetched_at: null, error: "empty" });
  }
  return { components, results };
}

let state = seed();
let counter = 0;
let preview: ReportPreview | null = null;
let gridAnswer: SheetGridAnswer | null = null;
let dataFailure: Error | null = null;
let boardsAnswer: MondayBoardsAnswer | null = null;
let boardAnswer: MondayBoardAnswer | null = null;
export const reportCalls = { data: [] as Array<{ refresh: boolean; componentId: string | null }>, preview: [] as PreviewRequest[], grid: [] as Array<{ spreadsheetId: string; gid: number | null }>, boards: [] as string[], board: [] as string[] };

const BOARDS: MondayBoardSummary[] = [
  { id: "1000000001", name: "Sample sales board", workspace: "Sample workspace" },
  { id: "1000000002", name: "Sample jobs board", workspace: null },
];
const BOARD: Omit<MondayBoard, "id" | "name"> = {
  groups: [{ id: "sample_open", title: "Sample open" }, { id: "sample_won", title: "Sample won" }],
  columns: [
    { id: "name", title: "Name", type: "name" },
    { id: "sample_value", title: "Sample value", type: "numbers" },
    { id: "sample_margin", title: "Sample margin", type: "formula" },
    { id: "sample_stage", title: "Sample stage", type: "status" },
    { id: "sample_owner", title: "Sample owner", type: "people" },
    { id: "sample_due", title: "Sample due", type: "date" },
  ],
};

export function resetMockReports(): void {
  state = seed();
  counter = 0;
  preview = null;
  gridAnswer = null;
  dataFailure = null;
  boardsAnswer = null;
  boardAnswer = null;
  reportCalls.boards.length = 0;
  reportCalls.board.length = 0;
  reportCalls.data.length = 0;
  reportCalls.preview.length = 0;
  reportCalls.grid.length = 0;
}
// Puts one component into a state: figures, a reason, or the last good figures beside a reason.
export function setMockReportResult(componentId: string, result: Omit<ReportResult, "component_id">): void {
  state.results.set(componentId, { component_id: componentId, ...result });
}
export function setMockPreview(next: ReportPreview | null): void {
  preview = next;
}
export function setMockSheetGrid(next: SheetGridAnswer | null): void {
  gridAnswer = next;
}
export function setMockMondayBoards(next: MondayBoardsAnswer | null): void {
  boardsAnswer = next;
}
export function setMockMondayBoard(next: MondayBoardAnswer | null): void {
  boardAnswer = next;
}
export function failMockReportData(error: Error | null): void {
  dataFailure = error;
}
export function mockReportComponents(companyId: string): ReportComponent[] {
  return state.components.filter((c) => c.company_id === companyId).sort((a, b) => a.position - b.position).map((c) => ({ ...c }));
}

function find(companyId: string, id: string): ReportComponent {
  const found = state.components.find((c) => c.id === id && c.company_id === companyId);
  if (!found) throw new Error("That is not here any more, or it is not yours to change.");
  return found;
}

export async function listReportComponents(companyId: string): Promise<ReportComponent[]> {
  return mockReportComponents(companyId);
}

export async function createReportComponent(input: ReportComponentInput): Promise<ReportComponent> {
  if (state.components.filter((c) => c.company_id === input.company_id).length >= MAX_COMPONENTS) throw new Error("A dashboard holds up to 24 components. Remove one to add another.");
  const created: ReportComponent = { ...input, id: `report-new-${++counter}`, created_by: null, updated_by: null, created_at: STAMP, updated_at: STAMP };
  state.components.push(created);
  return { ...created };
}

export async function updateReportComponent(companyId: string, id: string, patch: ReportComponentPatch): Promise<ReportComponent> {
  const component = find(companyId, id);
  const repointed = ["connection_id", "provider", "viz_type", "source_ref"].some((key) => key in patch && JSON.stringify(patch[key as keyof ReportComponentPatch]) !== JSON.stringify(component[key as keyof ReportComponent]));
  Object.assign(component, patch, { updated_at: STAMP });
  // As in the database: a component pointed somewhere else starts with nothing kept.
  if (repointed) state.results.delete(id);
  return { ...component };
}

export async function deleteReportComponent(companyId: string, id: string): Promise<void> {
  find(companyId, id);
  state.components = state.components.filter((c) => c.id !== id);
  state.results.delete(id);
}

export async function reorderReportComponents(companyId: string, moves: Array<{ id: string; position: number }>): Promise<void> {
  for (const { id, position } of moves) find(companyId, id).position = position;
}

export async function readReportData(companyId: string, options: { refresh?: boolean; componentId?: string } = {}): Promise<ReportResult[]> {
  reportCalls.data.push({ refresh: options.refresh === true, componentId: options.componentId ?? null });
  if (dataFailure) throw dataFailure;
  return mockReportComponents(companyId)
    .filter((c) => !options.componentId || c.id === options.componentId)
    .map((c) => {
      const kept = state.results.get(c.id);
      if (kept) return { ...kept };
      const clean = cleanSourceRef(c.provider, c.viz_type, c.source_ref);
      const fresh: ReportResult = clean ? { component_id: c.id, data: SAMPLE[c.viz_type], fetched_at: STAMP, error: null } : { component_id: c.id, data: null, fetched_at: null, error: "bad_config" };
      state.results.set(c.id, fresh);
      return { ...fresh };
    });
}

export async function previewReport(request: PreviewRequest): Promise<ReportPreview> {
  reportCalls.preview.push(request);
  if (preview) return preview;
  if (!cleanSourceRef(request.provider, request.viz_type, request.source_ref)) return { data: null, error: "bad_config" };
  return { data: SAMPLE[request.viz_type], error: null };
}

export async function readSheetGrid(_companyId: string, _connectionId: string, spreadsheetId: string, gid: number | null): Promise<SheetGridAnswer> {
  reportCalls.grid.push({ spreadsheetId, gid });
  if (gridAnswer) return gridAnswer;
  const tab = GRID.tabs.find((t) => t.gid === gid) ?? GRID.tabs[0];
  return { grid: { ...GRID, tab }, error: null };
}

export async function listMondayBoards(_companyId: string, connectionId: string): Promise<MondayBoardsAnswer> {
  reportCalls.boards.push(connectionId);
  return boardsAnswer ?? { boards: BOARDS.map((b) => ({ ...b })), error: null };
}

export async function readMondayBoard(_companyId: string, _connectionId: string, boardId: string): Promise<MondayBoardAnswer> {
  reportCalls.board.push(boardId);
  if (boardAnswer) return boardAnswer;
  const found = BOARDS.find((b) => b.id === boardId);
  return found ? { board: { id: found.id, name: found.name, ...BOARD }, error: null } : { board: null, error: "board_not_found" };
}
