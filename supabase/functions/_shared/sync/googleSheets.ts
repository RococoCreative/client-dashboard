// Everything the connections function needs to read a company's own Google Sheets, read-only: the
// consent URL and the account its id token names, a tab's range and rows as a raw table, a token
// kept fresh through the token store, and the adapter the runner reads through. fetch is injected,
// so all of it is unit-tested without the network; only spreadsheets.get and values:batchGet are
// ever called, and no token, request address, response body or name from the sheet ever reaches an
// error message: every error is a SyncError with a fixed line (errors.ts).
import { SyncError } from "./errors.ts";
import type { CellValue, ConnectionRef, ProviderAdapter, RawRow, RawTable, SheetsSourceConfig, TokenStore } from "./types.ts";

export const GOOGLE_SCOPES = "openid email https://www.googleapis.com/auth/spreadsheets.readonly";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const REFRESH_MARGIN_MS = 5 * 60000;
const SPREADSHEET_ID = /^[A-Za-z0-9_-]+$/;

const TAB_NOT_FOUND = "That tab was not found in the spreadsheet. It may have been deleted.";
const NO_ANSWER = "Google Sheets did not answer. Try again later.";
const EXPIRED = "Google sign-in has expired or was removed. Connect Google Sheets again in Settings.";
const NO_REFRESH = "Google did not leave a way to stay signed in. Disconnect Google Sheets in Settings and connect it again.";
const REFUSED = "Google refused access to that spreadsheet. Check that the connected Google account can open it.";
const NOT_FOUND = "That spreadsheet was not found. Check the link.";
const SLOW_DOWN = "Google asked us to slow down. Try again in a few minutes.";
const BAD_ID = "That spreadsheet id is not valid. Paste the Google Sheets link again.";

// Every line this file can throw, by name, so a caller that shows its own wording for each
// (custom reports, _shared/reports/errors.ts) matches on the line and never on a guess.
export const GOOGLE_LINES = {
  tabNotFound: TAB_NOT_FOUND,
  noAnswer: NO_ANSWER,
  expired: EXPIRED,
  noRefresh: NO_REFRESH,
  refused: REFUSED,
  notFound: NOT_FOUND,
  slowDown: SLOW_DOWN,
  badId: BAD_ID,
} as const;

// access_type=offline and prompt=consent make Google return a refresh token on every connect.
export function googleAuthorizeUrl(args: { clientId: string; redirectUri: string; state: string }): string {
  const q = new URLSearchParams({
    client_id: args.clientId,
    redirect_uri: args.redirectUri,
    response_type: "code",
    scope: GOOGLE_SCOPES,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state: args.state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q.toString()}`;
}

// An id token's payload, read straight from Google's token endpoint over TLS, so it is read, not
// verified, as Google documents is safe for tokens received directly. Null when it does not parse.
function idTokenPayload(idToken: string): Record<string, unknown> | null {
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
    const payload: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// The verified email in an id token: the account's name as an admin sees it.
export function emailFromIdToken(idToken: string): string | null {
  const payload = idTokenPayload(idToken);
  if (!payload || typeof payload.email !== "string" || !payload.email || payload.email_verified === false) return null;
  return payload.email;
}

// The account's stable id (sub) in an id token: what the hub seals as the Google account id.
export function subjectFromIdToken(idToken: string): string | null {
  const payload = idTokenPayload(idToken);
  return payload && typeof payload.sub === "string" && payload.sub ? payload.sub : null;
}

// The tab is always chosen by gid, so any tab named inside a stored range is ignored.
export function sheetRange(title: string, range: string | null): string {
  const quoted = `'${title.replace(/'/g, "''")}'`;
  const trimmed = (range ?? "").trim();
  if (!trimmed) return quoted;
  const cells = trimmed.includes("!") ? trimmed.slice(trimmed.lastIndexOf("!") + 1) : trimmed;
  return `${quoted}!${cells}`;
}

// The sheet row number a range starts at: B5:H gives 5; no range, or columns only (A:F), gives 1.
function startRowOf(range: string | null): number {
  const trimmed = (range ?? "").trim();
  if (!trimmed) return 1;
  const cells = trimmed.includes("!") ? trimmed.slice(trimmed.lastIndexOf("!") + 1) : trimmed;
  const first = cells.split(":")[0];
  const digits = /^\$?[A-Za-z]*\$?(\d+)$/.exec(first);
  return digits ? Number(digits[1]) : 1;
}

// values are the sheet's rows from the range's first row down; Sheets omits trailing empty rows
// and cells, and a short row reads blank when it is mapped. header_row is the sheet's own row
// number, as the person sees it in Google Sheets.
export function valuesToRawTable(values: CellValue[][], config: SheetsSourceConfig): RawTable {
  const startRow = startRowOf(config.range);
  const index = config.header_row - startRow;
  if (index < 0) throw new SyncError("The header row is above the range. Check the header row and range for this source.");
  if (index >= values.length) throw new SyncError("The tab ends before the header row. Check the header row and range for this source.");
  const rows: RawRow[] = [];
  for (let i = index + 1; i < values.length; i++) {
    rows.push({ cells: values[i], ref: { spreadsheet_id: config.spreadsheet_id, sheet_gid: config.sheet_gid, row: startRow + i } });
  }
  return { headers: values[index], rows };
}

interface SheetTab { gid: number; title: string; index: number }

function tabsOf(meta: unknown): SheetTab[] | null {
  if (!meta || typeof meta !== "object") return null;
  const sheets = (meta as { sheets?: unknown }).sheets;
  if (!Array.isArray(sheets)) return null;
  const tabs: SheetTab[] = [];
  sheets.forEach((sheet, position) => {
    const props = sheet && typeof sheet === "object" ? (sheet as { properties?: unknown }).properties : null;
    if (!props || typeof props !== "object") return;
    const { sheetId, title, index } = props as { sheetId?: unknown; title?: unknown; index?: unknown };
    if (typeof sheetId !== "number" || typeof title !== "string") return;
    tabs.push({ gid: sheetId, title, index: typeof index === "number" ? index : position });
  });
  return tabs;
}

export function sheetTitleForGid(meta: unknown, gid: number): string | null {
  return tabsOf(meta)?.find((tab) => tab.gid === gid)?.title ?? null;
}

export interface GoogleDeps { clientId: string; clientSecret: string; tokens: TokenStore; fetch: typeof fetch; now: () => Date }
export interface SheetDescription { title: string; tabs: Array<{ gid: number; title: string }>; headers: string[] }

// A fetch that throws becomes a fixed line: its own message can quote the request address.
async function call(deps: GoogleDeps, url: string, init: RequestInit): Promise<Response> {
  try {
    return await deps.fetch(url, init);
  } catch {
    throw new SyncError(NO_ANSWER);
  }
}

// A usable access token, refreshed and saved first when it is missing an expiry or within five
// minutes of it. Google usually leaves the refresh token out of a refresh, so the one on file is
// saved again; the store refuses an empty one rather than storing it.
async function accessToken(deps: GoogleDeps, connectionId: string): Promise<string> {
  const old = await deps.tokens.load(connectionId);
  const now = deps.now().getTime();
  if (old.accessExpiresAt !== null && Date.parse(old.accessExpiresAt) - now > REFRESH_MARGIN_MS) return old.accessToken;
  if (!old.refreshToken) throw new SyncError(NO_REFRESH);
  const response = await call(deps, TOKEN_URL, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: deps.clientId, client_secret: deps.clientSecret, refresh_token: old.refreshToken, grant_type: "refresh_token" }),
  });
  if (!response.ok) throw new SyncError(EXPIRED);
  let body: { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
  try {
    body = (await response.json()) as typeof body;
  } catch {
    throw new SyncError(EXPIRED);
  }
  if (typeof body.access_token !== "string" || !body.access_token) throw new SyncError(EXPIRED);
  const expiresIn = typeof body.expires_in === "number" ? body.expires_in : 0;
  await deps.tokens.save(connectionId, {
    accessToken: body.access_token,
    refreshToken: typeof body.refresh_token === "string" && body.refresh_token ? body.refresh_token : old.refreshToken,
    accessExpiresAt: new Date(now + expiresIn * 1000).toISOString(),
    refreshExpiresAt: old.refreshExpiresAt,
  });
  return body.access_token;
}

async function sheetsGet(deps: GoogleDeps, token: string, url: string): Promise<unknown> {
  const response = await call(deps, url, { method: "GET", headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  if (response.status === 401 || response.status === 403) throw new SyncError(REFUSED);
  if (response.status === 404) throw new SyncError(NOT_FOUND);
  if (response.status === 429) throw new SyncError(SLOW_DOWN);
  if (!response.ok) throw new SyncError(NO_ANSWER);
  try {
    return await response.json();
  } catch {
    throw new SyncError(NO_ANSWER);
  }
}

function checkSpreadsheetId(spreadsheetId: string): void {
  if (!SPREADSHEET_ID.test(spreadsheetId)) throw new SyncError(BAD_ID);
}

function metadata(deps: GoogleDeps, token: string, spreadsheetId: string): Promise<unknown> {
  const fields = encodeURIComponent("properties.title,sheets.properties(sheetId,title,index)");
  return sheetsGet(deps, token, `${SHEETS_API}/${spreadsheetId}?fields=${fields}`);
}

// Several ranges in one call, answered in the order asked. Unformatted keeps numbers as numbers
// and dates as serials for a parser; formatted gives each cell as the person sees it in the sheet.
async function batchValues(deps: GoogleDeps, token: string, spreadsheetId: string, ranges: string[], render: "UNFORMATTED_VALUE" | "FORMATTED_VALUE"): Promise<CellValue[][][]> {
  const q = new URLSearchParams({ valueRenderOption: render, dateTimeRenderOption: "SERIAL_NUMBER", majorDimension: "ROWS" });
  for (const range of ranges) q.append("ranges", range);
  const body = (await sheetsGet(deps, token, `${SHEETS_API}/${spreadsheetId}/values:batchGet?${q.toString()}`)) as { valueRanges?: Array<{ values?: CellValue[][] }> } | null;
  return ranges.map((_, i) => body?.valueRanges?.[i]?.values ?? []);
}

async function values(deps: GoogleDeps, token: string, spreadsheetId: string, range: string): Promise<CellValue[][]> {
  return (await batchValues(deps, token, spreadsheetId, [range], "UNFORMATTED_VALUE"))[0];
}

function isSheetsConfig(config: unknown): config is SheetsSourceConfig {
  if (!config || typeof config !== "object") return false;
  const { spreadsheet_id, sheet_gid } = config as { spreadsheet_id?: unknown; sheet_gid?: unknown };
  return typeof spreadsheet_id === "string" && Number.isInteger(sheet_gid);
}

export async function describeSheet(deps: GoogleDeps, connection: ConnectionRef, spreadsheetId: string, gid: number | null): Promise<SheetDescription> {
  checkSpreadsheetId(spreadsheetId);
  const token = await accessToken(deps, connection.id);
  const meta = await metadata(deps, token, spreadsheetId);
  const tabs = [...(tabsOf(meta) ?? [])].sort((a, b) => a.index - b.index);
  const tab = gid === null ? tabs[0] : tabs.find((t) => t.gid === gid);
  if (!tab) throw new SyncError(TAB_NOT_FOUND);
  const rows = await values(deps, token, spreadsheetId, sheetRange(tab.title, "1:1"));
  const headers = (rows[0] ?? []).map((cell) => (cell === null || cell === undefined ? "" : String(cell).trim()));
  while (headers.length > 0 && headers[headers.length - 1] === "") headers.pop();
  const props = meta && typeof meta === "object" ? (meta as { properties?: { title?: unknown } }).properties : undefined;
  return {
    title: typeof props?.title === "string" ? props.title : "",
    tabs: tabs.map(({ gid: tabGid, title }) => ({ gid: tabGid, title })),
    headers,
  };
}

// The tab is found by its numeric gid on every run, so a renamed tab keeps working.
export function createGoogleSheetsAdapter(deps: GoogleDeps): ProviderAdapter {
  return {
    provider: "google_sheets",
    async read(source, connection) {
      const config = source.config;
      if (!isSheetsConfig(config)) throw new SyncError("This source is not set up for Google Sheets.");
      checkSpreadsheetId(config.spreadsheet_id);
      const token = await accessToken(deps, connection.id);
      const meta = await metadata(deps, token, config.spreadsheet_id);
      const title = sheetTitleForGid(meta, config.sheet_gid);
      if (title === null) throw new SyncError(TAB_NOT_FOUND);
      const rows = await values(deps, token, config.spreadsheet_id, sheetRange(title, config.range));
      return valuesToRawTable(rows, config);
    },
  };
}

export interface TabRanges { title: string; tabs: Array<{ gid: number; title: string }>; tab: { gid: number; title: string }; values: CellValue[][][] }

// One tab's cells for several ranges at once, for a reader that is not a sync (a custom report, the
// cell picker). gid null means the spreadsheet's first tab. The tab is found by gid, so a renamed
// tab keeps working and a deleted one is named as not found. Two GETs, nothing else.
export async function readTabRanges(
  deps: GoogleDeps,
  connection: ConnectionRef,
  spreadsheetId: string,
  gid: number | null,
  ranges: string[],
  render: "UNFORMATTED_VALUE" | "FORMATTED_VALUE" = "UNFORMATTED_VALUE",
): Promise<TabRanges> {
  checkSpreadsheetId(spreadsheetId);
  const token = await accessToken(deps, connection.id);
  const meta = await metadata(deps, token, spreadsheetId);
  const tabs = [...(tabsOf(meta) ?? [])].sort((a, b) => a.index - b.index);
  const tab = gid === null ? tabs[0] : tabs.find((t) => t.gid === gid);
  if (!tab) throw new SyncError(TAB_NOT_FOUND);
  const read = await batchValues(deps, token, spreadsheetId, ranges.map((range) => sheetRange(tab.title, range)), render);
  const props = meta && typeof meta === "object" ? (meta as { properties?: { title?: unknown } }).properties : undefined;
  return {
    title: typeof props?.title === "string" ? props.title : "",
    tabs: tabs.map(({ gid: tabGid, title }) => ({ gid: tabGid, title })),
    tab: { gid: tab.gid, title: tab.title },
    values: read,
  };
}
