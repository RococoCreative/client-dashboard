// The custom report routes: the figures behind a company's report components, read-only. They run
// inside the connections function so it stays the only reader of connection_tokens (rule 6) and
// the browser never calls a provider. Who may see what is decided by the database, not here: the
// components a caller gets figures for are the ones their own JWT reads under row level security,
// and building one (preview, grid) needs a company admin. Every connection is read with the
// company it must belong to. A source is only ever read, never written: with GET, or for
// monday.com with one of its fixed queries (_shared/reports/monday.ts), through the adapters under
// _shared/reports; a read that fails answers with a code from a fixed list (errors.ts), never
// with text from a provider, a sheet or the database.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.116.0";
import { cleanSourceRef, isReportProvider, isVizType } from "../_shared/reports/config.ts";
import { ReportError, reportErrorCode } from "../_shared/reports/errors.ts";
import { describeMondayBoard, listMondayBoards, type MondayDeps } from "../_shared/reports/monday.ts";
import { createMondayReportAdapter } from "../_shared/reports/mondayAdapter.ts";
import { createQuickBooksReportAdapter } from "../_shared/reports/quickbooksAdapter.ts";
import { readComponents, readLive, type ComponentSpec, type ConnectionState, type KeptRead, type ReportStore } from "../_shared/reports/reader.ts";
import { createSheetsReportAdapter } from "../_shared/reports/sheetsAdapter.ts";
import type { ReportAdapterRegistry, ReportData } from "../_shared/reports/types.ts";
import { readTabRanges } from "../_shared/sync/googleSheets.ts";
import { carriesSyncModule } from "../_shared/sync/tick.ts";
import type { TokenStore } from "../_shared/sync/types.ts";
import { HttpError, json, requireAdmin, service, signedInUser } from "./http.ts";
import { createTokenStore, googleKeys, mondayKeys, quickBooksKeys, readJsonBody, tokenKeys } from "./sync.ts";

const COMPONENT_COLUMNS = "id, connection_id, provider, viz_type, source_ref";
const CONNECTION_COLUMNS = "id, provider, status";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SPREADSHEET_ID = /^[A-Za-z0-9_-]{10,100}$/;
// Wall time one visit spends calling sources; components past it show what is kept.
const READ_BUDGET_MS = 40_000;
// The corner of a tab the builder shows for picking cells.
const GRID_RANGE = "A1:Z100";
const MODULE_OFF = "Data sources are turned off for this company. Your hub administrator can turn them on.";

const uuid = (value: unknown, missing: string): string => {
  if (typeof value !== "string" || !UUID.test(value)) throw new HttpError(400, missing);
  return value;
};

// Every source, each read-only. One whose app keys are missing is left out, and reads as not set up.
function reportAdapters(tokens: TokenStore): ReportAdapterRegistry {
  const google = googleKeys();
  const qbo = quickBooksKeys();
  const monday = mondayKeys();
  const now = () => new Date();
  return {
    ...(monday ? { monday: createMondayReportAdapter({ ...monday, tokens, fetch, now }) } : {}),
    ...(google ? { google_sheets: createSheetsReportAdapter({ ...google, tokens, fetch, now }) } : {}),
    ...(qbo ? { quickbooks: createQuickBooksReportAdapter({ ...qbo, tokens, fetch, environment: Deno.env.get("QBO_ENVIRONMENT") === "production" ? "production" : "sandbox", now }) } : {}),
  };
}

// What is kept for each component, over the service role: report_component_data has no grant to
// the browser at all.
function createReportStore(admin: SupabaseClient): ReportStore {
  return {
    async load(componentIds) {
      const kept = new Map<string, KeptRead>();
      if (componentIds.length === 0) return kept;
      const { data, error } = await admin.from("report_component_data").select("component_id, payload, fetched_at, error_code, error_at").in("component_id", componentIds);
      if (error) console.error("report figures load failed", error.code ?? "unknown");
      for (const row of (data ?? []) as Array<KeptRead & { component_id: string }>) kept.set(row.component_id, row);
      return kept;
    },
    async saveSuccess(componentId, data, at) {
      const { error } = await admin
        .from("report_component_data")
        .upsert({ component_id: componentId, payload: data, fetched_at: at.toISOString(), error_code: null, error_at: null }, { onConflict: "component_id" });
      if (error) throw new ReportError("no_answer");
    },
    async saveFailure(componentId, code, at) {
      // An upsert that names only the failure columns leaves the last good figures in place.
      const { error } = await admin.from("report_component_data").upsert({ component_id: componentId, error_code: code, error_at: at.toISOString() }, { onConflict: "component_id" });
      if (error) throw new ReportError("no_answer");
    },
  };
}

// The company's time zone, and a refusal when it has data sources turned off.
async function companyTimeZone(admin: SupabaseClient, companyId: string): Promise<string> {
  const { data: company, error } = await admin.from("companies").select("modules, time_zone").eq("id", companyId).maybeSingle();
  if (error || !company) throw new HttpError(404, "That company was not found.");
  if (!carriesSyncModule((company.modules as string[] | null | undefined) ?? null)) throw new HttpError(409, MODULE_OFF);
  return typeof company.time_zone === "string" && company.time_zone ? company.time_zone : "UTC";
}

// A connection, only if it is this company's.
async function connectionOf(admin: SupabaseClient, companyId: string, connectionId: string): Promise<ConnectionState | undefined> {
  const { data } = await admin.from("company_connections").select(CONNECTION_COLUMNS).eq("id", connectionId).eq("company_id", companyId).maybeSingle();
  return (data as ConnectionState | null) ?? undefined;
}

export async function handleReportData(req: Request): Promise<Response> {
  const body = await readJsonBody<{ company_id?: unknown; refresh?: unknown; component_id?: unknown }>(req);
  const companyId = uuid(body.company_id, "Missing company.");
  const onlyId = body.component_id === undefined || body.component_id === null ? null : uuid(body.component_id, "Missing component.");
  const { asUser } = await signedInUser(req);

  // The read that authorises everything after it: row level security hands back only the
  // components this person may see, in this company.
  let query = asUser.from("report_components").select(COMPONENT_COLUMNS).eq("company_id", companyId).order("position").limit(50);
  if (onlyId) query = query.eq("id", onlyId);
  const { data: componentData, error: componentError } = await query;
  if (componentError) {
    console.error("report components read failed", componentError.code ?? "unknown");
    throw new HttpError(500, "The dashboard could not be read. Try again.");
  }
  const specs = (componentData ?? []) as ComponentSpec[];
  if (specs.length === 0) return json(200, { results: [] });

  const admin = service();
  const timeZone = await companyTimeZone(admin, companyId);
  const connections = new Map<string, ConnectionState>();
  const { data: connectionData, error: connectionError } = await admin
    .from("company_connections")
    .select(CONNECTION_COLUMNS)
    .eq("company_id", companyId)
    .in("id", [...new Set(specs.map((s) => s.connection_id))]);
  if (connectionError) throw new HttpError(500, "The dashboard could not be read. Try again.");
  for (const row of (connectionData ?? []) as ConnectionState[]) connections.set(row.id, row);

  const keys = await tokenKeys();
  const results = await readComponents({
    specs,
    connections,
    adapters: reportAdapters(createTokenStore(admin, keys)),
    store: createReportStore(admin),
    now: () => new Date(),
    timeZone,
    refresh: body.refresh === true,
    budgetMs: READ_BUDGET_MS,
    onStoreError: (id) => console.error("report figures save failed", id),
  });
  return json(200, { results });
}

// What a component would show, read live and kept nowhere, for the builder.
export async function handleReportPreview(req: Request): Promise<Response> {
  const body = await readJsonBody<{ company_id?: unknown; connection_id?: unknown; provider?: unknown; viz_type?: unknown; source_ref?: unknown }>(req);
  const companyId = uuid(body.company_id, "Missing company.");
  const connectionId = uuid(body.connection_id, "Missing connection.");
  await requireAdmin(req, companyId);
  if (!isReportProvider(body.provider) || !isVizType(body.viz_type) || !cleanSourceRef(body.provider, body.viz_type, body.source_ref)) {
    return json(200, { data: null, error: "bad_config" });
  }
  const admin = service();
  const timeZone = await companyTimeZone(admin, companyId);
  const connection = await connectionOf(admin, companyId, connectionId);
  const keys = await tokenKeys();
  try {
    const data: ReportData = await readLive(
      { connection_id: connectionId, provider: body.provider, viz_type: body.viz_type, source_ref: body.source_ref },
      connection,
      reportAdapters(createTokenStore(admin, keys)),
      new Date(),
      timeZone,
    );
    return json(200, { data, error: null });
  } catch (err) {
    return json(200, { data: null, error: reportErrorCode(err) });
  }
}

// The top corner of one tab, as its cells read on screen, so a person picks cells by clicking.
export async function handleReportGrid(req: Request): Promise<Response> {
  const body = await readJsonBody<{ company_id?: unknown; connection_id?: unknown; spreadsheet_id?: unknown; gid?: unknown }>(req);
  const companyId = uuid(body.company_id, "Missing company.");
  const connectionId = uuid(body.connection_id, "Missing connection.");
  await requireAdmin(req, companyId);
  const notALink = "That does not look like a Google Sheets link.";
  if (typeof body.spreadsheet_id !== "string" || !SPREADSHEET_ID.test(body.spreadsheet_id)) throw new HttpError(400, notALink);
  const gid = body.gid ?? null;
  if (gid !== null && !(typeof gid === "number" && Number.isInteger(gid) && gid >= 0)) throw new HttpError(400, notALink);

  const admin = service();
  await companyTimeZone(admin, companyId);
  const connection = await connectionOf(admin, companyId, connectionId);
  if (!connection || connection.provider !== "google_sheets") return json(200, { grid: null, error: "bad_config" });
  if (connection.status !== "connected") return json(200, { grid: null, error: "not_connected" });
  const google = googleKeys();
  if (!google) return json(200, { grid: null, error: "not_set_up" });
  const keys = await tokenKeys();
  try {
    const read = await readTabRanges({ ...google, tokens: createTokenStore(admin, keys), fetch, now: () => new Date() }, { id: connection.id }, body.spreadsheet_id, gid, [GRID_RANGE], "FORMATTED_VALUE");
    const cells = read.values[0].map((row) => row.map((cell) => (cell === null || cell === undefined ? "" : String(cell))));
    return json(200, { grid: { title: read.title, tabs: read.tabs, tab: read.tab, range: GRID_RANGE, cells }, error: null });
  } catch (err) {
    return json(200, { grid: null, error: reportErrorCode(err) });
  }
}

const MONDAY_BOARD_ID = /^[0-9]{1,20}$/;

// What a monday.com read needs once the caller is a company admin and the connection is this
// company's own, connected monday.com account; or the code that says why it cannot be read.
async function mondayFor(req: Request, body: { company_id?: unknown; connection_id?: unknown }): Promise<{ deps: MondayDeps; connectionId: string } | { error: "bad_config" | "not_connected" | "not_set_up" }> {
  const companyId = uuid(body.company_id, "Missing company.");
  const connectionId = uuid(body.connection_id, "Missing connection.");
  await requireAdmin(req, companyId);
  const admin = service();
  await companyTimeZone(admin, companyId);
  const connection = await connectionOf(admin, companyId, connectionId);
  if (!connection || connection.provider !== "monday") return { error: "bad_config" };
  if (connection.status !== "connected") return { error: "not_connected" };
  const monday = mondayKeys();
  if (!monday) return { error: "not_set_up" };
  const keys = await tokenKeys();
  return { deps: { ...monday, tokens: createTokenStore(admin, keys), fetch, now: () => new Date() }, connectionId: connection.id };
}

// The boards the connected monday.com account can see, for the builder's picker.
export async function handleReportBoards(req: Request): Promise<Response> {
  const body = await readJsonBody<{ company_id?: unknown; connection_id?: unknown }>(req);
  const ready = await mondayFor(req, body);
  if ("error" in ready) return json(200, { boards: null, error: ready.error });
  try {
    return json(200, { boards: await listMondayBoards(ready.deps, ready.connectionId), error: null });
  } catch (err) {
    return json(200, { boards: null, error: reportErrorCode(err) });
  }
}

// One board's groups and columns, so a person chooses what to read by name.
export async function handleReportBoard(req: Request): Promise<Response> {
  const body = await readJsonBody<{ company_id?: unknown; connection_id?: unknown; board_id?: unknown }>(req);
  const ready = await mondayFor(req, body);
  if (typeof body.board_id !== "string" || !MONDAY_BOARD_ID.test(body.board_id)) throw new HttpError(400, "That does not look like a board.");
  if ("error" in ready) return json(200, { board: null, error: ready.error });
  try {
    return json(200, { board: await describeMondayBoard(ready.deps, ready.connectionId, body.board_id), error: null });
  } catch (err) {
    return json(200, { board: null, error: reportErrorCode(err) });
  }
}
