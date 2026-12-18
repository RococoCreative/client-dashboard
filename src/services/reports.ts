// A company's custom report components and the figures behind them. A component is configuration
// an admin builds here, kept in report_components under the company wall. Its figures never come
// from the browser calling a provider: the connections Edge Function reads them, with the
// company's own read-only sign-in, for the components the signed-in person may see, and answers
// each with its figures or a code from a fixed list.
import type { ReportData, ReportErrorCode, ReportResult } from "../../supabase/functions/_shared/reports/types.ts";
import { isReportErrorCode } from "../../supabase/functions/_shared/reports/errors.ts";
import type { ReportComponentInput } from "../lib/reports/component.ts";
import { requireRows } from "../lib/errors.ts";
import type { ReportComponent, ReportProvider, VizType } from "../types/database.ts";
import { FunctionCallError, invokeFunction } from "./invoke.ts";
import { db } from "./supabase.ts";

// Every column, listed: a column left out is silently invisible to every screen.
const COLUMNS = "id, company_id, connection_id, provider, title, viz_type, source_ref, options, position, created_by, updated_by, created_at, updated_at";

export type ReportComponentPatch = Partial<Omit<ReportComponentInput, "company_id">>;
export interface ReportPreview { data: ReportData | null; error: ReportErrorCode | null }
export interface SheetGrid { title: string; tabs: Array<{ gid: number; title: string }>; tab: { gid: number; title: string }; range: string; cells: string[][] }
export interface SheetGridAnswer { grid: SheetGrid | null; error: ReportErrorCode | null }
export interface MondayBoardSummary { id: string; name: string; workspace: string | null }
export interface MondayBoard { id: string; name: string; groups: Array<{ id: string; title: string }>; columns: Array<{ id: string; title: string; type: string }> }
export interface MondayBoardsAnswer { boards: MondayBoardSummary[] | null; error: ReportErrorCode | null }
export interface MondayBoardAnswer { board: MondayBoard | null; error: ReportErrorCode | null }
export interface PreviewRequest { company_id: string; connection_id: string; provider: ReportProvider; viz_type: VizType; source_ref: unknown }

export async function listReportComponents(companyId: string): Promise<ReportComponent[]> {
  const { data, error } = await db().from("report_components").select(COLUMNS).eq("company_id", companyId).order("position").order("created_at");
  if (error) throw error;
  return (data as ReportComponent[]) ?? [];
}

export async function createReportComponent(input: ReportComponentInput): Promise<ReportComponent> {
  const { data, error } = await db().from("report_components").insert(input).select(COLUMNS).single();
  if (error) throw error;
  return data as ReportComponent;
}

export async function updateReportComponent(companyId: string, id: string, patch: ReportComponentPatch): Promise<ReportComponent> {
  const { data, error } = await db().from("report_components").update(patch).eq("id", id).eq("company_id", companyId).select(COLUMNS);
  if (error) throw error;
  return requireRows(data as ReportComponent[])[0];
}

export async function deleteReportComponent(companyId: string, id: string): Promise<void> {
  const { data, error } = await db().from("report_components").delete().eq("id", id).eq("company_id", companyId).select("id");
  if (error) throw error;
  requireRows(data);
}

// Saves a new order: each id takes the position of its place in the list. Only rows whose place
// changed are written.
export async function reorderReportComponents(companyId: string, moves: Array<{ id: string; position: number }>): Promise<void> {
  const results = await Promise.all(moves.map(({ id, position }) => db().from("report_components").update({ position }).eq("id", id).eq("company_id", companyId).select("id")));
  for (const { data, error } of results) {
    if (error) throw error;
    requireRows(data);
  }
}

// A refusal that names a reason the hub has a line for reads as that reason; anything else throws
// for the page to message.
function codeFor(err: unknown): ReportErrorCode | null {
  if (err instanceof FunctionCallError && err.status === 409) return "module_off";
  return null;
}

const cleanCode = (value: unknown): ReportErrorCode | null => (value === null || value === undefined ? null : isReportErrorCode(value) ? value : "no_answer");

// The figures for a company's components, or for one of them. Each answer carries figures, a
// reason, or both (the last good figures beside why the newest read failed).
export async function readReportData(companyId: string, options: { refresh?: boolean; componentId?: string } = {}): Promise<ReportResult[]> {
  const answer = await invokeFunction<{ results?: ReportResult[] }>("connections/reports/data", {
    company_id: companyId,
    refresh: options.refresh === true,
    component_id: options.componentId ?? null,
  });
  return (answer.results ?? []).map((r) => ({ ...r, error: cleanCode(r.error) }));
}

// What a component would show, read live for the builder and kept nowhere.
export async function previewReport(request: PreviewRequest): Promise<ReportPreview> {
  try {
    const answer = await invokeFunction<ReportPreview>("connections/reports/preview", { ...request });
    return { data: answer.data ?? null, error: cleanCode(answer.error) };
  } catch (err) {
    const code = codeFor(err);
    if (code) return { data: null, error: code };
    throw err;
  }
}

// The top corner of one tab of a spreadsheet, as it reads on screen, for picking cells.
export async function readSheetGrid(companyId: string, connectionId: string, spreadsheetId: string, gid: number | null): Promise<SheetGridAnswer> {
  try {
    const answer = await invokeFunction<SheetGridAnswer>("connections/reports/grid", { company_id: companyId, connection_id: connectionId, spreadsheet_id: spreadsheetId, gid });
    return { grid: answer.grid ?? null, error: cleanCode(answer.error) };
  } catch (err) {
    const code = codeFor(err);
    if (code) return { grid: null, error: code };
    throw err;
  }
}

// The boards the company's connected monday.com account can see, for choosing one.
export async function listMondayBoards(companyId: string, connectionId: string): Promise<MondayBoardsAnswer> {
  try {
    const answer = await invokeFunction<MondayBoardsAnswer>("connections/reports/boards", { company_id: companyId, connection_id: connectionId });
    return { boards: answer.boards ?? null, error: cleanCode(answer.error) };
  } catch (err) {
    const code = codeFor(err);
    if (code) return { boards: null, error: code };
    throw err;
  }
}

// One board's groups and columns, by name, for choosing what a component reads.
export async function readMondayBoard(companyId: string, connectionId: string, boardId: string): Promise<MondayBoardAnswer> {
  try {
    const answer = await invokeFunction<MondayBoardAnswer>("connections/reports/board", { company_id: companyId, connection_id: connectionId, board_id: boardId });
    return { board: answer.board ?? null, error: cleanCode(answer.error) };
  } catch (err) {
    const code = codeFor(err);
    if (code) return { board: null, error: code };
    throw err;
  }
}
