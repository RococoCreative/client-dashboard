// Proves monday.com as a report source against a fake fetch and a fake token store: the only
// documents the hub can send are queries, never a mutation, and the sign-in asks for read scopes
// alone; a board is read page by page and worked into a total, an average or a count, whole or
// per group or per column value; a blank is never a zero; a renewed sign-in is saved before
// anything is read; and every failure a person can meet reads as its own code, never as monday's
// words. Also proves the sign-in's proof key and the checker of a stored reference. No network.
// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { pkceChallenge, pkceVerifier } from "../../../supabase/functions/_shared/pkce.ts";
import { cleanMondayRef, cleanSourceRef } from "../../../supabase/functions/_shared/reports/config.ts";
import { REPORT_ERROR_TEXT, reportErrorCode } from "../../../supabase/functions/_shared/reports/errors.ts";
import {
  MONDAY_API_URL,
  MONDAY_API_VERSION,
  MONDAY_MAX_PAGES,
  MONDAY_QUERIES,
  MONDAY_SCOPES,
  MONDAY_TOKEN_URL,
  describeMondayBoard,
  listMondayBoards,
  mondayAccount,
  numberFromDisplay,
  tokenExpiry,
} from "../../../supabase/functions/_shared/reports/monday.ts";
import { combineItems, createMondayReportAdapter, shapeMondayItems } from "../../../supabase/functions/_shared/reports/mondayAdapter.ts";
import type { MondayRef, ReportErrorCode } from "../../../supabase/functions/_shared/reports/types.ts";
import { CONNECTION_CHANGED } from "../../../supabase/functions/_shared/sync/tokenStore.ts";
import { SyncError } from "../../../supabase/functions/_shared/sync/errors.ts";
import type { ProviderTokens } from "../../../supabase/functions/_shared/sync/types.ts";
import { EMPTY_MONDAY, mondayRefFor } from "./component.ts";

const NOW = new Date("2026-12-18T15:00:00Z");
const inMinutes = (minutes: number) => new Date(NOW.getTime() + minutes * 60000).toISOString();
const context = { connection: { id: "sample-conn" }, now: NOW, timeZone: "America/Chicago" };
type Answer = { status: number; body: unknown };
interface Fetched { url: string; method: string; headers: Record<string, string>; body: { query?: string; variables?: Record<string, unknown> } & Record<string, unknown> }

function harness(tokens: ProviderTokens, answers: Answer[], save: (next: ProviderTokens) => Promise<void> = async () => {}) {
  const fetched: Fetched[] = [];
  const saved: ProviderTokens[] = [];
  const log: string[] = [];
  const queue = [...answers];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    fetched.push({ url: String(input), method: init?.method ?? "GET", headers: (init?.headers ?? {}) as Record<string, string>, body: JSON.parse(String(init?.body ?? "{}")) });
    log.push(String(input) === MONDAY_TOKEN_URL ? "renew" : "read");
    const next = queue.shift();
    if (!next) throw new Error("no answer queued");
    return new Response(JSON.stringify(next.body), { status: next.status });
  }) as unknown as typeof globalThis.fetch;
  const store = {
    load: async () => ({ accountId: "sample-account", ...tokens }),
    save: async (_id: string, next: ProviderTokens) => {
      await save(next);
      saved.push(next);
      log.push("save");
    },
  };
  return { fetched, saved, log, deps: { clientId: "sample-client", clientSecret: "sample-secret", tokens: store, fetch, now: () => NOW } };
}

const fresh: ProviderTokens = { accessToken: "sample-access", refreshToken: "sample-refresh", accessExpiresAt: inMinutes(60), refreshExpiresAt: null };
const stale: ProviderTokens = { ...fresh, accessExpiresAt: inMinutes(2) };
const codeOf = async (run: Promise<unknown>): Promise<ReportErrorCode | "resolved"> => run.then(() => "resolved" as const, (err) => reportErrorCode(err));

const GROUPS = [{ id: "sample_open", title: "Sample open" }, { id: "sample_won", title: "Sample won" }, { id: "sample_empty", title: "Sample empty" }];
const COLUMNS = [{ id: "sample_value", title: "Sample value", type: "numbers" }, { id: "sample_stage", title: "Sample stage", type: "status" }];
const item = (group: string, value: number | null, stage: string | null) => ({
  id: "1",
  group: { id: group },
  column_values: [
    { id: "sample_value", text: value === null ? "" : String(value), number: value },
    { id: "sample_stage", text: stage },
  ],
});
const ITEMS = [item("sample_open", 1000, "Sample lead"), item("sample_open", 2500.5, "Sample quoted"), item("sample_won", 4000, "Sample quoted"), item("sample_won", null, null)];
const boardAnswer = (items: unknown[], cursor: string | null = null, columns: unknown[] = COLUMNS): Answer => ({
  status: 200,
  body: { data: { boards: [{ id: "1000000001", groups: GROUPS, columns, items_page: { cursor, items } }] } },
});
const nextAnswer = (items: unknown[], cursor: string | null = null): Answer => ({ status: 200, body: { data: { next_items_page: { cursor, items } } } });
const ref = (over: Partial<MondayRef> = {}): MondayRef => ({ board_id: "1000000001", combine: "sum", column_id: "sample_value", group_id: null, split: "none", split_column_id: null, ...over });

describe("monday.com is read and never written", () => {
  it("every document the hub can send is a query, and none is a mutation or a subscription", () => {
    for (const document of Object.values(MONDAY_QUERIES)) {
      expect(document.trimStart().startsWith("query")).toBe(true);
      expect(document).not.toMatch(/\bmutation\b|\bsubscription\b/i);
      // One operation each: a second one could not hide behind the first.
      expect(document.match(/\b(query|mutation|subscription)\b/g)).toHaveLength(1);
    }
  });

  it("the sign-in asks for read scopes alone", () => {
    expect(MONDAY_SCOPES.split(" ").sort()).toEqual(["account:read", "boards:read"]);
    for (const scope of MONDAY_SCOPES.split(" ")) expect(scope.endsWith(":read")).toBe(true);
  });

  it("a read sends only a listed query to monday's API, with ids as variables and the version pinned", async () => {
    const h = harness(fresh, [boardAnswer(ITEMS)]);
    await createMondayReportAdapter(h.deps).read(ref(), "number", context);
    expect(h.fetched).toHaveLength(1);
    const call = h.fetched[0];
    expect(call.url).toBe(MONDAY_API_URL);
    expect(call.headers["API-Version"]).toBe(MONDAY_API_VERSION);
    expect(call.headers.Authorization).toBe("Bearer sample-access");
    expect(Object.values(MONDAY_QUERIES) as string[]).toContain(call.body.query);
    expect(call.body.query).not.toContain("1000000001");
    expect(call.body.variables).toEqual({ board: ["1000000001"], columns: ["sample_value"] });
  });

  it("across every kind of read, nothing but the listed queries and a sign-in renewal is ever sent", async () => {
    const h = harness(stale, [
      { status: 200, body: { access_token: "sample-access-2", refresh_token: "sample-refresh-2", expires_in: 3600 } },
      boardAnswer(ITEMS, "sample-cursor"),
      nextAnswer([item("sample_won", 10, null)]),
    ]);
    await createMondayReportAdapter(h.deps).read(ref({ split: "column", split_column_id: "sample_stage" }), "bar", context);
    const listed = Object.values(MONDAY_QUERIES) as string[];
    for (const call of h.fetched) {
      if (call.url === MONDAY_TOKEN_URL) expect(call.body.grant_type).toBe("refresh_token");
      else {
        expect(call.url).toBe(MONDAY_API_URL);
        expect(listed).toContain(call.body.query);
      }
    }
    expect(h.fetched.map((c) => c.url)).toEqual([MONDAY_TOKEN_URL, MONDAY_API_URL, MONDAY_API_URL]);
  });
});

describe("the monday.com report adapter", () => {
  it("adds up a numbers column across the whole board, leaving out an item with no number", async () => {
    const h = harness(fresh, [boardAnswer(ITEMS)]);
    expect(await createMondayReportAdapter(h.deps).read(ref(), "number", context)).toEqual({ kind: "number", value: 7500.5 });
  });

  it("averages only the items that hold a number, and counts every item", async () => {
    const average = harness(fresh, [boardAnswer(ITEMS)]);
    expect(await createMondayReportAdapter(average.deps).read(ref({ combine: "average" }), "number", context)).toEqual({ kind: "number", value: 2500.1666666666665 });
    const count = harness(fresh, [boardAnswer(ITEMS.map((i) => ({ id: i.id, group: i.group })))]);
    expect(await createMondayReportAdapter(count.deps).read(ref({ combine: "count", column_id: null }), "number", context)).toEqual({ kind: "number", value: 4 });
    // A count asks for no column values at all.
    expect(count.fetched[0].body.query).toBe(MONDAY_QUERIES.itemsBare);
    expect(count.fetched[0].body.variables).toEqual({ board: ["1000000001"] });
  });

  it("narrows to one group", async () => {
    const h = harness(fresh, [boardAnswer(ITEMS)]);
    expect(await createMondayReportAdapter(h.deps).read(ref({ group_id: "sample_won" }), "number", context)).toEqual({ kind: "number", value: 4000 });
  });

  it("draws one point per group in the board's order, leaving an empty group out", async () => {
    const h = harness(fresh, [boardAnswer(ITEMS)]);
    expect(await createMondayReportAdapter(h.deps).read(ref({ split: "group" }), "bar", context)).toEqual({
      kind: "series",
      points: [{ label: "Sample open", value: 3500.5 }, { label: "Sample won", value: 4000 }],
    });
  });

  it("draws one point per value of a column, an item with none under its own label, and a table with named headers", async () => {
    const split = ref({ split: "column", split_column_id: "sample_stage" });
    const h = harness(fresh, [boardAnswer(ITEMS)]);
    expect(await createMondayReportAdapter(h.deps).read(split, "pie", context)).toEqual({
      kind: "series",
      points: [{ label: "Sample lead", value: 1000 }, { label: "Sample quoted", value: 6500.5 }, { label: "No value", value: null }],
    });
    expect(h.fetched[0].body.variables).toEqual({ board: ["1000000001"], columns: ["sample_value", "sample_stage"] });
    const table = harness(fresh, [boardAnswer(ITEMS)]);
    expect(await createMondayReportAdapter(table.deps).read(split, "table", context)).toEqual({
      kind: "table",
      headers: ["Sample stage", "Total of Sample value"],
      rows: [["Sample lead", 1000], ["Sample quoted", 6500.5], ["No value", null]],
    });
  });

  it("reads a formula column by its shown value when that is plainly a number", async () => {
    const columns = [{ id: "sample_value", title: "Sample margin", type: "formula" }];
    const items = [
      { id: "1", group: { id: "sample_open" }, column_values: [{ id: "sample_value", text: null, display_value: "1,250.50" }] },
      { id: "2", group: { id: "sample_open" }, column_values: [{ id: "sample_value", text: null, display_value: "Sample text" }] },
    ];
    const h = harness(fresh, [boardAnswer(items, null, columns)]);
    expect(await createMondayReportAdapter(h.deps).read(ref(), "number", context)).toEqual({ kind: "number", value: 1250.5 });
    expect(numberFromDisplay("1, 2")).toBeNull();
    expect(numberFromDisplay("")).toBeNull();
    expect(numberFromDisplay("-40")).toBe(-40);
  });

  it("reads every page of a long board, and refuses a partial total past its limit", async () => {
    const h = harness(fresh, [boardAnswer([item("sample_open", 1, null)], "sample-cursor-1"), nextAnswer([item("sample_open", 2, null)], "sample-cursor-2"), nextAnswer([item("sample_won", 3, null)])]);
    expect(await createMondayReportAdapter(h.deps).read(ref(), "number", context)).toEqual({ kind: "number", value: 6 });
    expect(h.fetched[1].body.variables).toEqual({ cursor: "sample-cursor-1", columns: ["sample_value"] });
    const endless = harness(fresh, [boardAnswer([], "sample-cursor"), ...Array.from({ length: MONDAY_MAX_PAGES }, () => nextAnswer([], "sample-cursor"))]);
    expect(await codeOf(createMondayReportAdapter(endless.deps).read(ref(), "number", context))).toBe("too_many_rows");
    expect(endless.fetched).toHaveLength(MONDAY_MAX_PAGES);
  });

  it("a board with no number in the column is an error, never a zero; a count of an empty board is zero", async () => {
    const blank = harness(fresh, [boardAnswer([item("sample_open", null, null)])]);
    expect(await codeOf(createMondayReportAdapter(blank.deps).read(ref(), "number", context))).toBe("no_values");
    const chart = harness(fresh, [boardAnswer([item("sample_open", null, null)])]);
    expect(await codeOf(createMondayReportAdapter(chart.deps).read(ref({ split: "group" }), "bar", context))).toBe("no_values");
    const empty = harness(fresh, [{ status: 200, body: { data: { boards: [{ id: "1000000001", groups: GROUPS, items_page: { cursor: null, items: [] } }] } } }]);
    expect(await createMondayReportAdapter(empty.deps).read(ref({ combine: "count", column_id: null }), "number", context)).toEqual({ kind: "number", value: 0 });
  });

  it("a deleted board, a deleted or retyped column and a deleted group each read as their own state", async () => {
    const gone = harness(fresh, [{ status: 200, body: { data: { boards: [] } } }]);
    expect(await codeOf(createMondayReportAdapter(gone.deps).read(ref(), "number", context))).toBe("board_not_found");
    const noColumn = harness(fresh, [boardAnswer(ITEMS, null, [])]);
    expect(await codeOf(createMondayReportAdapter(noColumn.deps).read(ref(), "number", context))).toBe("column_not_found");
    const retyped = harness(fresh, [boardAnswer(ITEMS, null, [{ id: "sample_value", title: "Sample value", type: "text" }])]);
    expect(await codeOf(createMondayReportAdapter(retyped.deps).read(ref(), "number", context))).toBe("column_not_found");
    const noSplit = harness(fresh, [boardAnswer(ITEMS, null, [COLUMNS[0]])]);
    expect(await codeOf(createMondayReportAdapter(noSplit.deps).read(ref({ split: "column", split_column_id: "sample_stage" }), "bar", context))).toBe("column_not_found");
    const noGroup = harness(fresh, [boardAnswer(ITEMS)]);
    expect(await codeOf(createMondayReportAdapter(noGroup.deps).read(ref({ group_id: "sample_removed" }), "number", context))).toBe("bad_config");
  });

  it("a refused sign-in, a rate limit, lost access and a fault each read as their own state, never as monday's words", async () => {
    const run = (answer: Answer) => codeOf(createMondayReportAdapter(harness(fresh, [answer]).deps).read(ref(), "number", context));
    expect(await run({ status: 401, body: {} })).toBe("sign_in_expired");
    expect(await run({ status: 429, body: {} })).toBe("rate_limited");
    expect(await run({ status: 500, body: {} })).toBe("no_answer");
    expect(await run({ status: 200, body: { errors: [{ message: "Sample words from the source", extensions: { code: "COMPLEXITY_BUDGET_EXHAUSTED" } }] } })).toBe("rate_limited");
    expect(await run({ status: 200, body: { errors: [{ message: "Sample words from the source", extensions: { code: "USER_UNAUTHORIZED" } }] } })).toBe("board_not_found");
    expect(await run({ status: 200, body: { errors: [{ message: "Sample words from the source" }] } })).toBe("no_answer");
    expect(await run({ status: 200, body: { error_code: "ComplexityException", error_message: "Sample words from the source" } })).toBe("rate_limited");
    expect(await run({ status: 200, body: "not an object" })).toBe("no_answer");
    for (const text of Object.values(REPORT_ERROR_TEXT)) expect(text).not.toContain("Sample words");
  });

  it("refuses a reference it was not checked for, before any call", async () => {
    const h = harness(fresh, []);
    expect(await codeOf(createMondayReportAdapter(h.deps).read({ board_id: "1000000001; drop", combine: "sum", column_id: "sample_value" }, "number", context))).toBe("bad_config");
    expect(await codeOf(createMondayReportAdapter(h.deps).read(ref({ split: "group" }), "number", context))).toBe("bad_config");
    expect(h.fetched).toHaveLength(0);
  });
});

describe("the monday.com sign-in", () => {
  it("a sign-in close to expiry is renewed and saved before anything is read", async () => {
    const h = harness(stale, [{ status: 200, body: { access_token: "sample-access-2", refresh_token: "sample-refresh-2", expires_in: 3600 } }, boardAnswer(ITEMS)]);
    await createMondayReportAdapter(h.deps).read(ref(), "number", context);
    expect(h.log).toEqual(["renew", "save", "read"]);
    expect(h.fetched[0].body).toEqual({ grant_type: "refresh_token", client_id: "sample-client", client_secret: "sample-secret", refresh_token: "sample-refresh" });
    expect(h.saved).toEqual([{ accessToken: "sample-access-2", refreshToken: "sample-refresh-2", accessExpiresAt: inMinutes(60), refreshExpiresAt: null }]);
    expect(h.fetched[1].headers.Authorization).toBe("Bearer sample-access-2");
  });

  it("a refused renewal, no refresh token and an expired one each read as expired, and nothing is read", async () => {
    const refused = harness(stale, [{ status: 400, body: { error: "invalid_grant" } }]);
    expect(await codeOf(createMondayReportAdapter(refused.deps).read(ref(), "number", context))).toBe("sign_in_expired");
    expect(refused.log).toEqual(["renew"]);
    const none = harness({ ...stale, refreshToken: null }, []);
    expect(await codeOf(createMondayReportAdapter(none.deps).read(ref(), "number", context))).toBe("sign_in_expired");
    const expired = harness({ ...stale, refreshExpiresAt: inMinutes(-1) }, []);
    expect(await codeOf(createMondayReportAdapter(expired.deps).read(ref(), "number", context))).toBe("sign_in_expired");
    expect(none.fetched.length + expired.fetched.length).toBe(0);
  });

  it("a renewal monday could not answer is not a lost sign-in, and one that cannot be saved is never read with", async () => {
    const down = harness(stale, [{ status: 503, body: {} }]);
    expect(await codeOf(createMondayReportAdapter(down.deps).read(ref(), "number", context))).toBe("no_answer");
    const renewal: Answer = { status: 200, body: { access_token: "sample-access-2", refresh_token: "sample-refresh-2", expires_in: 3600 } };
    const changed = harness(stale, [renewal], async () => {
      throw new SyncError(CONNECTION_CHANGED);
    });
    expect(await codeOf(createMondayReportAdapter(changed.deps).read(ref(), "number", context))).toBe("connection_changed");
    const unsaved = harness(stale, [renewal], async () => {
      throw new Error("sample failure");
    });
    expect(await codeOf(createMondayReportAdapter(unsaved.deps).read(ref(), "number", context))).toBe("sign_in_expired");
    expect(changed.log).toEqual(["renew"]);
    expect(unsaved.log).toEqual(["renew"]);
  });

  it("reads when a token expires from the token itself, and nothing from anything else", () => {
    const payload = btoa(JSON.stringify({ exp: 1800000000 })).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
    expect(tokenExpiry(`sample.${payload}.sample`)).toBe(new Date(1800000000 * 1000).toISOString());
    expect(tokenExpiry("sample-opaque-token")).toBeNull();
    expect(tokenExpiry("a.b.c")).toBeNull();
    expect(tokenExpiry(null)).toBeNull();
  });

  it("names the account a sign-in is for, or nothing when monday does not say", async () => {
    const named = harness(fresh, [{ status: 200, body: { data: { account: { id: 12345, name: "Sample account" } } } }]);
    expect(await mondayAccount(named.deps.fetch, "sample-access")).toEqual({ id: "12345", name: "Sample account" });
    expect(named.fetched[0].body.query).toBe(MONDAY_QUERIES.account);
    const silent = harness(fresh, [{ status: 200, body: { data: { account: null } } }]);
    expect(await mondayAccount(silent.deps.fetch, "sample-access")).toBeNull();
  });
});

describe("the address a monday.com sign-in starts at", () => {
  // oauth.ts reads the function's environment, so it is read here as text.
  it("sends the space between scopes as %20, and sends an account without the app to install it", async () => {
    // A non-literal specifier keeps node:fs out of the app's type check, which has no Node types.
    const fsModule = "node:fs";
    const fs = (await import(/* @vite-ignore */ fsModule)) as { readFileSync(path: URL, encoding: "utf8"): string };
    const here = import.meta.url;
    const source = fs.readFileSync(new URL("../../../supabase/functions/connections/oauth.ts", here), "utf8");
    const monday = source.slice(source.indexOf("const monday: ProviderDef"), source.indexOf("const PROVIDERS"));
    expect(monday).toContain('.replace(/\\+/g, "%20")');
    expect(monday).toContain('force_install_if_needed: "true"');
    expect(monday).toContain('code_challenge_method: "S256"');
    // What the encoding comes to for the scopes asked for.
    expect(new URLSearchParams({ scope: MONDAY_SCOPES }).toString().replace(/\+/g, "%20")).toBe("scope=boards%3Aread%20account%3Aread");
  });
});

describe("choosing a board", () => {
  it("lists the boards the account can see, leaving out sub-item boards and documents", async () => {
    const h = harness(fresh, [
      {
        status: 200,
        body: {
          data: {
            boards: [
              { id: "1000000001", name: "Sample sales board", type: "board", workspace: { name: "Sample workspace" } },
              { id: "1000000002", name: "Subitems of Sample sales board", type: "sub_items_board", workspace: null },
              { id: "1000000003", name: "Sample notes", type: "document", workspace: null },
              { id: "1000000004", name: "Sample jobs board", type: "board", workspace: null },
            ],
          },
        },
      },
    ]);
    expect(await listMondayBoards(h.deps, "sample-conn")).toEqual([
      { id: "1000000001", name: "Sample sales board", workspace: "Sample workspace" },
      { id: "1000000004", name: "Sample jobs board", workspace: null },
    ]);
    expect(h.fetched[0].body.variables).toEqual({ page: 1 });
  });

  it("describes a board's groups and its columns, leaving out archived ones", async () => {
    const h = harness(fresh, [
      { status: 200, body: { data: { boards: [{ id: "1000000001", name: "Sample sales board", groups: GROUPS, columns: [...COLUMNS.map((c) => ({ ...c, archived: false })), { id: "sample_old", title: "Sample old", type: "numbers", archived: true }] }] } } },
    ]);
    expect(await describeMondayBoard(h.deps, "sample-conn", "1000000001")).toEqual({ id: "1000000001", name: "Sample sales board", groups: GROUPS, columns: COLUMNS });
    const gone = harness(fresh, [{ status: 200, body: { data: { boards: [] } } }]);
    expect(await codeOf(describeMondayBoard(gone.deps, "sample-conn", "1000000001"))).toBe("board_not_found");
  });
});

describe("working items into a figure", () => {
  const cells = (n: number | null) => ({ groupId: "g", cells: { v: { text: null, number: n } } });
  it("a sum and an average skip blanks and are null with no number at all; a count is how many items", () => {
    expect(combineItems([cells(1), cells(null), cells(3)], "sum", "v")).toBe(4);
    expect(combineItems([cells(1), cells(null), cells(3)], "average", "v")).toBe(2);
    expect(combineItems([cells(null)], "sum", "v")).toBeNull();
    expect(combineItems([], "average", "v")).toBeNull();
    expect(combineItems([cells(null), cells(null)], "count", null)).toBe(2);
    expect(combineItems([cells(0)], "sum", "v")).toBe(0);
  });

  it("a count per group names its table plainly", () => {
    const read = { groups: [{ id: "g", title: "Sample group" }], columns: [], items: [cells(null), cells(null)] };
    expect(shapeMondayItems(read, ref({ combine: "count", column_id: null, split: "group" }), true)).toEqual({ kind: "table", headers: ["Group", "Number of items"], rows: [["Sample group", 2]] });
  });
});

describe("checking a stored monday.com reference", () => {
  it("cleans a number, a chart by group and a chart by column", () => {
    expect(cleanMondayRef(ref(), "number")).toEqual(ref());
    expect(cleanMondayRef({ board_id: "1000000001", combine: "count", column_id: "ignored", extra: "dropped" }, "number")).toEqual(ref({ combine: "count", column_id: null }));
    // A split by group reads the whole board.
    expect(cleanMondayRef(ref({ split: "group", group_id: "sample_open" }), "bar")).toEqual(ref({ split: "group" }));
    expect(cleanMondayRef(ref({ split: "column", split_column_id: "sample_stage", group_id: "sample_open" }), "table")).toEqual(ref({ split: "column", split_column_id: "sample_stage", group_id: "sample_open" }));
    expect(cleanSourceRef("monday", "number", ref())).toEqual(ref());
  });

  it("refuses a bad board, a sum with no column, a number that is split, a chart that is not, and ids that are not ids", () => {
    expect(cleanMondayRef(ref({ board_id: "sample" }), "number")).toBeNull();
    expect(cleanMondayRef(ref({ board_id: "" }), "number")).toBeNull();
    expect(cleanMondayRef(ref({ column_id: null }), "number")).toBeNull();
    expect(cleanMondayRef(ref({ combine: "median" as never }), "number")).toBeNull();
    expect(cleanMondayRef(ref({ split: "group" }), "number")).toBeNull();
    expect(cleanMondayRef(ref(), "bar")).toBeNull();
    expect(cleanMondayRef(ref({ split: "column" }), "bar")).toBeNull();
    expect(cleanMondayRef(ref({ split: "column", split_column_id: "sample_value" }), "bar")).toBeNull();
    expect(cleanMondayRef(ref({ column_id: 'x") { delete' }), "number")).toBeNull();
    expect(cleanMondayRef(ref({ group_id: "has space" }), "number")).toBeNull();
    expect(cleanMondayRef(null, "number")).toBeNull();
  });

  it("the builder's draft follows the chosen visualization", () => {
    expect(mondayRefFor("number", ref({ split: "column", split_column_id: "sample_stage" }))).toEqual(ref());
    expect(mondayRefFor("bar", ref({ group_id: "sample_open" }))).toEqual(ref({ split: "group" }));
    expect(mondayRefFor("pie", ref({ split: "column", split_column_id: "sample_stage" }))).toEqual(ref({ split: "column", split_column_id: "sample_stage" }));
    expect(cleanMondayRef(EMPTY_MONDAY, "number")).toBeNull();
  });
});

describe("the sign-in's proof key", () => {
  it("is 43 characters of the unreserved set, the same for the same nonce and secret, and different for any other", async () => {
    const verifier = await pkceVerifier("sample-nonce", "sample-secret");
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await pkceVerifier("sample-nonce", "sample-secret")).toBe(verifier);
    expect(await pkceVerifier("sample-nonce-2", "sample-secret")).not.toBe(verifier);
    expect(await pkceVerifier("sample-nonce", "sample-secret-2")).not.toBe(verifier);
    await expect(pkceVerifier("sample-nonce", "")).rejects.toThrow();
    await expect(pkceVerifier("", "sample-secret")).rejects.toThrow();
  });

  it("its challenge is the S256 of the verifier, as the standard's own example reads", async () => {
    // RFC 7636, appendix B.
    expect(await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
});
