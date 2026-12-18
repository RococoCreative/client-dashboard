// A company's own monday.com account, read and never written. monday's API is GraphQL, so every
// call is a POST; what keeps this read-only is that the only documents this file can send are the
// fixed queries in MONDAY_QUERIES below, each one a query and none a mutation, with ids passed as
// variables and never spliced into the text, and that the sign-in only ever asks for read scopes
// (MONDAY_SCOPES), so monday itself would refuse a write. Nothing a person types becomes part of a
// document. monday rotates refresh tokens on every use, so a renewed pair is saved before anything
// is read. A failure is a ReportError by code (errors.ts): no token, account id, board name or
// word of monday's reaches an error or a log. fetch is injected, so all of it is unit-tested
// without the network.
import { SyncError } from "../sync/errors.ts";
import { CONNECTION_CHANGED } from "../sync/tokenStore.ts";
import type { ProviderTokens, TokenStore } from "../sync/types.ts";
import { ReportError } from "./errors.ts";

export const MONDAY_API_URL = "https://api.monday.com/v2";
export const MONDAY_TOKEN_URL = "https://auth.monday.com/oauth_ms/oauth/token";
// Pinned, so a quarterly release never changes what a read hands back until the hub moves on purpose.
export const MONDAY_API_VERSION = "2026-10";
// Read scopes only: boards and their items, and the account's name for the confirm step.
export const MONDAY_SCOPES = "boards:read account:read";

export const MONDAY_PAGE_SIZE = 500;
// Items read for one component: 20 pages of 500. A board past this is asked to be narrowed.
export const MONDAY_MAX_PAGES = 20;
export const MONDAY_BOARD_PAGE = 100;
export const MONDAY_BOARD_PAGES = 3;
const REFRESH_MARGIN_MS = 5 * 60000;

const ITEM_FIELDS = "id group { id } column_values(ids: $columns) { id text ... on NumbersValue { number } ... on FormulaValue { display_value } }";
const BARE_ITEM_FIELDS = "id group { id }";

// Every document the hub can send to monday. Each is a query; none changes anything.
export const MONDAY_QUERIES = {
  account: "query { account { id name } }",
  boards: `query ($page: Int!) { boards(limit: ${MONDAY_BOARD_PAGE}, page: $page, state: active, order_by: used_at) { id name type workspace { name } } }`,
  board: "query ($board: [ID!]) { boards(ids: $board) { id name groups { id title } columns { id title type archived } } }",
  items: `query ($board: [ID!], $columns: [String!]) { boards(ids: $board) { id groups { id title } columns(ids: $columns) { id title type } items_page(limit: ${MONDAY_PAGE_SIZE}) { cursor items { ${ITEM_FIELDS} } } } }`,
  nextItems: `query ($cursor: String!, $columns: [String!]) { next_items_page(limit: ${MONDAY_PAGE_SIZE}, cursor: $cursor) { cursor items { ${ITEM_FIELDS} } } }`,
  itemsBare: `query ($board: [ID!]) { boards(ids: $board) { id groups { id title } items_page(limit: ${MONDAY_PAGE_SIZE}) { cursor items { ${BARE_ITEM_FIELDS} } } } }`,
  nextItemsBare: `query ($cursor: String!) { next_items_page(limit: ${MONDAY_PAGE_SIZE}, cursor: $cursor) { cursor items { ${BARE_ITEM_FIELDS} } } }`,
} as const;
export type MondayQueryName = keyof typeof MONDAY_QUERIES;

export interface MondayDeps { clientId: string; clientSecret: string; tokens: TokenStore; fetch: typeof fetch; now: () => Date }

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);
// monday hands ids back as text, and older answers as numbers.
const idText = (value: unknown): string | null => (typeof value === "number" && Number.isFinite(value) ? String(value) : text(value));

// What monday's own error code means to a component. Only the code is read, never the message.
function codeOfFailure(code: string): ReportError {
  if (/complexity|rate|limit|budget|concurren/i.test(code)) return new ReportError("rate_limited");
  if (/unauthori[sz]ed|forbidden|permission|not_?found|notfound/i.test(code)) return new ReportError("board_not_found");
  if (/authenticat|token/i.test(code)) return new ReportError("sign_in_expired");
  return new ReportError("no_answer");
}

// The one call this file makes to monday's API: a named query from the fixed list, with variables.
export async function mondayQuery(fetchFn: typeof fetch, accessToken: string, name: MondayQueryName, variables: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetchFn(MONDAY_API_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "API-Version": MONDAY_API_VERSION, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ query: MONDAY_QUERIES[name], variables }),
    });
  } catch {
    throw new ReportError("no_answer");
  }
  if (response.status === 401 || response.status === 403) {
    await response.body?.cancel();
    throw new ReportError("sign_in_expired");
  }
  if (response.status === 429) {
    await response.body?.cancel();
    throw new ReportError("rate_limited");
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ReportError("no_answer");
  }
  if (!isRecord(body)) throw new ReportError("no_answer");
  // monday answers most failures with 200 and a list of errors, and some with a bare error code.
  if (Array.isArray(body.errors) && body.errors.length > 0) {
    const first = body.errors[0];
    const extensions = isRecord(first) && isRecord(first.extensions) ? first.extensions : null;
    throw codeOfFailure(text(extensions?.code) ?? "");
  }
  if (typeof body.error_code === "string") throw codeOfFailure(body.error_code);
  if (!response.ok || !isRecord(body.data)) throw new ReportError("no_answer");
  return body.data;
}

// The account a sign-in is for, for the confirm step. Null when monday does not say.
export async function mondayAccount(fetchFn: typeof fetch, accessToken: string): Promise<{ id: string; name: string | null } | null> {
  const data = await mondayQuery(fetchFn, accessToken, "account");
  const account = isRecord(data.account) ? data.account : null;
  const id = account ? idText(account.id) : null;
  return id ? { id, name: text(account!.name) } : null;
}

// When a token says it expires, read from the token itself (a JWT's exp). The token came straight
// from monday over TLS, so this is not a check of it, only a reading. Null for anything else.
export function tokenExpiry(token: string | null): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const padded = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(padded + "=".repeat((4 - (padded.length % 4)) % 4))) as { exp?: unknown };
    return typeof claims.exp === "number" && Number.isFinite(claims.exp) && claims.exp > 0 ? new Date(claims.exp * 1000).toISOString() : null;
  } catch {
    return null;
  }
}

// A usable access token. One within five minutes of expiry, or with no expiry on file, is renewed
// and the new pair saved before anything reads: monday retires a refresh token once it is used, so
// a pair that is not saved is a sign-in lost.
export async function mondayAccess(deps: MondayDeps, connectionId: string): Promise<string> {
  const old = await deps.tokens.load(connectionId);
  const now = deps.now().getTime();
  if (old.accessExpiresAt !== null && Date.parse(old.accessExpiresAt) - now > REFRESH_MARGIN_MS) return old.accessToken;
  if (!old.refreshToken || (old.refreshExpiresAt !== null && !(Date.parse(old.refreshExpiresAt) > now))) throw new ReportError("sign_in_expired");
  let response: Response;
  try {
    response = await deps.fetch(MONDAY_TOKEN_URL, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ grant_type: "refresh_token", client_id: deps.clientId, client_secret: deps.clientSecret, refresh_token: old.refreshToken }),
    });
  } catch {
    throw new ReportError("no_answer");
  }
  if (!response.ok) {
    await response.body?.cancel();
    // A server fault is not a lost sign-in; a refusal is.
    throw new ReportError(response.status >= 500 ? "no_answer" : "sign_in_expired");
  }
  let body: { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
  try {
    body = (await response.json()) as typeof body;
  } catch {
    throw new ReportError("sign_in_expired");
  }
  if (!isRecord(body) || typeof body.access_token !== "string" || !body.access_token) throw new ReportError("sign_in_expired");
  const refreshToken = text(body.refresh_token) ?? old.refreshToken;
  const next: ProviderTokens = {
    accessToken: body.access_token,
    refreshToken,
    accessExpiresAt: typeof body.expires_in === "number" && body.expires_in > 0 ? new Date(now + body.expires_in * 1000).toISOString() : tokenExpiry(body.access_token),
    refreshExpiresAt: tokenExpiry(refreshToken),
  };
  try {
    await deps.tokens.save(connectionId, next);
  } catch (err) {
    // A reconnect or disconnect in between is not a lost sign-in: the connection holds its newer one.
    if (err instanceof SyncError && err.message === CONNECTION_CHANGED) throw err;
    throw new ReportError("sign_in_expired");
  }
  return next.accessToken;
}

export interface MondayBoardSummary { id: string; name: string; workspace: string | null }
export interface MondayColumn { id: string; title: string; type: string }
export interface MondayGroup { id: string; title: string }
export interface MondayBoard { id: string; name: string; groups: MondayGroup[]; columns: MondayColumn[] }

// The column types a figure can be worked out from, and the ones items can be split by.
export const MONDAY_NUMBER_TYPES: readonly string[] = ["numbers", "formula"];
export const MONDAY_SPLIT_TYPES: readonly string[] = ["status", "dropdown", "people"];

function groupsOf(board: Record<string, unknown>): MondayGroup[] {
  return (Array.isArray(board.groups) ? board.groups : []).flatMap((g) => {
    const id = isRecord(g) ? text(g.id) : null;
    return id ? [{ id, title: text((g as Record<string, unknown>).title) ?? id }] : [];
  });
}

function columnsOf(board: Record<string, unknown>): MondayColumn[] {
  return (Array.isArray(board.columns) ? board.columns : []).flatMap((c) => {
    if (!isRecord(c) || c.archived === true) return [];
    const id = text(c.id);
    const type = text(c.type);
    return id && type ? [{ id, title: text(c.title) ?? id, type }] : [];
  });
}

function firstBoard(data: Record<string, unknown>): Record<string, unknown> {
  const board = Array.isArray(data.boards) ? data.boards[0] : null;
  if (!isRecord(board)) throw new ReportError("board_not_found");
  return board;
}

// The boards the connected account can see, most recently used first, for the builder's picker.
// Sub-item boards and documents are left out. The list stops at a few hundred.
export async function listMondayBoards(deps: MondayDeps, connectionId: string): Promise<MondayBoardSummary[]> {
  const token = await mondayAccess(deps, connectionId);
  const boards: MondayBoardSummary[] = [];
  for (let page = 1; page <= MONDAY_BOARD_PAGES; page++) {
    const data = await mondayQuery(deps.fetch, token, "boards", { page });
    const rows = Array.isArray(data.boards) ? data.boards : [];
    for (const row of rows) {
      if (!isRecord(row) || (typeof row.type === "string" && row.type !== "board")) continue;
      const id = idText(row.id);
      const name = text(row.name);
      if (id && name) boards.push({ id, name, workspace: isRecord(row.workspace) ? text(row.workspace.name) : null });
    }
    if (rows.length < MONDAY_BOARD_PAGE) break;
  }
  return boards;
}

// One board's groups and columns, for choosing what a component reads.
export async function describeMondayBoard(deps: MondayDeps, connectionId: string, boardId: string): Promise<MondayBoard> {
  const token = await mondayAccess(deps, connectionId);
  const board = firstBoard(await mondayQuery(deps.fetch, token, "board", { board: [boardId] }));
  return { id: idText(board.id) ?? boardId, name: text(board.name) ?? "", groups: groupsOf(board), columns: columnsOf(board) };
}

export interface MondayCell { text: string | null; number: number | null }
export interface MondayItem { groupId: string | null; cells: Record<string, MondayCell> }
export interface MondayItems { groups: MondayGroup[]; columns: MondayColumn[]; items: MondayItem[] }

// A formula's shown value as a number, when it is plainly one. Thousands separators are read;
// anything else (text, a date, several values) is not a number and is never guessed at.
export function numberFromDisplay(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const plain = value.trim().replace(/,/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(plain)) return null;
  const parsed = Number(plain);
  return Number.isFinite(parsed) ? parsed : null;
}

function itemsOf(page: unknown): { cursor: string | null; items: MondayItem[] } {
  if (!isRecord(page)) throw new ReportError("no_answer");
  const items = (Array.isArray(page.items) ? page.items : []).flatMap((item): MondayItem[] => {
    if (!isRecord(item)) return [];
    const cells: Record<string, MondayCell> = {};
    for (const value of Array.isArray(item.column_values) ? item.column_values : []) {
      if (!isRecord(value)) continue;
      const id = text(value.id);
      if (!id) continue;
      const number = typeof value.number === "number" && Number.isFinite(value.number) ? value.number : numberFromDisplay(value.display_value);
      cells[id] = { text: text(value.text) ?? text(value.display_value), number };
    }
    return [{ groupId: isRecord(item.group) ? text(item.group.id) : null, cells }];
  });
  return { cursor: text(page.cursor), items };
}

// Every active item on a board, with the named columns' values, page by page. A board with more
// items than the hub reads at once is an error the component shows, never a partial total.
export async function readMondayItems(deps: MondayDeps, connectionId: string, boardId: string, columnIds: string[]): Promise<MondayItems> {
  const token = await mondayAccess(deps, connectionId);
  const bare = columnIds.length === 0;
  const board = firstBoard(await mondayQuery(deps.fetch, token, bare ? "itemsBare" : "items", bare ? { board: [boardId] } : { board: [boardId], columns: columnIds }));
  let page = itemsOf(board.items_page);
  const items = [...page.items];
  for (let read = 1; page.cursor !== null; read++) {
    if (read >= MONDAY_MAX_PAGES) throw new ReportError("too_many_rows");
    const data = await mondayQuery(deps.fetch, token, bare ? "nextItemsBare" : "nextItems", bare ? { cursor: page.cursor } : { cursor: page.cursor, columns: columnIds });
    page = itemsOf(data.next_items_page);
    items.push(...page.items);
  }
  return { groups: groupsOf(board), columns: bare ? [] : columnsOf(board), items };
}
