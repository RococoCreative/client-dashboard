// Proves the two report adapters and the reader against a fake fetch and a fake token store: each
// source is only ever read with GET, a tab is found by its id, every failure a person can meet
// (expired or revoked sign-in, a deleted spreadsheet or tab, empty or non-numeric cells, a rate
// limit, a source that does not answer) reads as its own code, and a failed read keeps the last
// good figures. No network and no database.
import { describe, expect, it, vi } from "vitest";
import { createQuickBooksReportAdapter } from "../../../supabase/functions/_shared/reports/quickbooksAdapter.ts";
import { FRESH_MS, REFRESH_FLOOR_MS, RETRY_AFTER_MS, readComponents, readLive, type ComponentSpec, type ConnectionState, type KeptRead, type ReportStore } from "../../../supabase/functions/_shared/reports/reader.ts";
import { createSheetsReportAdapter } from "../../../supabase/functions/_shared/reports/sheetsAdapter.ts";
import { reportErrorCode } from "../../../supabase/functions/_shared/reports/errors.ts";
import type { ReportAdapter, ReportData, ReportErrorCode, VizType } from "../../../supabase/functions/_shared/reports/types.ts";
import type { ProviderTokens } from "../../../supabase/functions/_shared/sync/types.ts";
import { BALANCE_SHEET, PROFIT_AND_LOSS, PROFIT_AND_LOSS_BY_MONTH } from "./sampleReports.ts";

const NOW = new Date("2026-11-09T14:00:00Z");
const inMinutes = (minutes: number) => new Date(NOW.getTime() + minutes * 60000).toISOString();
const context = { connection: { id: "sample-conn" }, now: NOW, timeZone: "America/Chicago" };
type Answer = { status: number; body: unknown };
interface Fetched { url: string; method: string; body: string | null }

function harness(tokens: ProviderTokens & { accountId?: string | null }, answers: Answer[]) {
  const fetched: Fetched[] = [];
  const saved: ProviderTokens[] = [];
  const queue = [...answers];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    fetched.push({ url: String(input), method: init?.method ?? "GET", body: init?.body == null ? null : String(init.body) });
    const next = queue.shift();
    if (!next) throw new Error("no answer queued");
    return new Response(JSON.stringify(next.body), { status: next.status });
  }) as unknown as typeof globalThis.fetch;
  const store = {
    load: async () => ({ accountId: null, ...tokens }),
    save: async (_id: string, next: ProviderTokens) => {
      saved.push(next);
    },
  };
  return {
    fetched,
    saved,
    google: { clientId: "sample-client", clientSecret: "sample-secret", tokens: store, fetch, now: () => NOW },
    quickbooks: { clientId: "sample-client", clientSecret: "sample-secret", tokens: store, fetch, environment: "production" as const, now: () => NOW },
  };
}

const fresh: ProviderTokens = { accessToken: "sample-access", refreshToken: "sample-refresh", accessExpiresAt: inMinutes(60), refreshExpiresAt: null };
const META: Answer = {
  status: 200,
  body: { properties: { title: "Sample reporting workbook" }, sheets: [{ properties: { sheetId: 0, title: "Sample sales", index: 0 } }, { properties: { sheetId: 42, title: "Sample 'finance'", index: 1 } }] },
};
const cells = (...ranges: unknown[][][]): Answer => ({ status: 200, body: { valueRanges: ranges.map((values) => ({ values })) } });
const sheet = (values_range: string, labels_range: string | null = null, sheet_gid = 42) => ({ spreadsheet_id: "sample-spreadsheet-id-0001", sheet_gid, values_range, labels_range });
const codeOf = async (run: Promise<unknown>): Promise<ReportErrorCode | "resolved"> => run.then(() => "resolved" as const, (err) => reportErrorCode(err));

describe("the Google Sheets report adapter", () => {
  it("reads one cell from the tab with that id, with two GETs and nothing else", async () => {
    const h = harness(fresh, [META, cells([[1250.5]])]);
    const data = await createSheetsReportAdapter(h.google).read(sheet("C5"), "number", context);
    expect(data).toEqual({ kind: "number", value: 1250.5 });
    expect(h.fetched.map((f) => f.method)).toEqual(["GET", "GET"]);
    expect(h.fetched.every((f) => f.url.startsWith("https://sheets.googleapis.com/"))).toBe(true);
    // The tab is named by the title it has today, quoted, and the values come back unformatted.
    const url = new URL(h.fetched[1].url);
    expect(url.searchParams.getAll("ranges")).toEqual(["'Sample ''finance'''!C5"]);
    expect(url.searchParams.get("valueRenderOption")).toBe("UNFORMATTED_VALUE");
    expect(h.saved).toEqual([]);
  });

  it("reads labels and values for a chart in one call", async () => {
    const h = harness(fresh, [META, cells([[100], [250]], [["Jan"], ["Feb"]])]);
    const data = await createSheetsReportAdapter(h.google).read(sheet("B2:B4", "A2:A4"), "bar", context);
    expect(data).toEqual({ kind: "series", points: [{ label: "Jan", value: 100 }, { label: "Feb", value: 250 }] });
    expect(h.fetched).toHaveLength(2);
  });

  it("reads a table", async () => {
    const h = harness(fresh, [META, cells([["Job", "Value"], ["Sample job 101", 1200]])]);
    expect(await createSheetsReportAdapter(h.google).read(sheet("A1:B9"), "table", context)).toEqual({ kind: "table", headers: ["Job", "Value"], rows: [["Sample job 101", 1200]] });
  });

  it("a deleted tab, a deleted spreadsheet and lost access each read as their own state", async () => {
    const adapter = (answers: Answer[]) => createSheetsReportAdapter(harness(fresh, answers).google);
    expect(await codeOf(adapter([META]).read(sheet("C5", null, 777), "number", context))).toBe("tab_not_found");
    expect(await codeOf(adapter([{ status: 404, body: {} }]).read(sheet("C5"), "number", context))).toBe("spreadsheet_not_found");
    expect(await codeOf(adapter([{ status: 403, body: {} }]).read(sheet("C5"), "number", context))).toBe("no_access");
  });

  it("an empty cell and a cell of text each read as their own state", async () => {
    const adapter = (answers: Answer[]) => createSheetsReportAdapter(harness(fresh, answers).google);
    expect(await codeOf(adapter([META, cells([])]).read(sheet("C5"), "number", context))).toBe("empty");
    expect(await codeOf(adapter([META, cells([["TBD"]])]).read(sheet("C5"), "number", context))).toBe("not_a_number");
  });

  it("a rate limit and a server error each read as their own state", async () => {
    const adapter = (answers: Answer[]) => createSheetsReportAdapter(harness(fresh, answers).google);
    expect(await codeOf(adapter([META, { status: 429, body: {} }]).read(sheet("C5"), "number", context))).toBe("rate_limited");
    expect(await codeOf(adapter([{ status: 500, body: {} }]).read(sheet("C5"), "number", context))).toBe("no_answer");
  });

  it("a revoked sign-in reads as expired, and nothing is read", async () => {
    const stale = { ...fresh, accessExpiresAt: inMinutes(-5) };
    const h = harness(stale, [{ status: 400, body: { error: "invalid_grant" } }]);
    expect(await codeOf(createSheetsReportAdapter(h.google).read(sheet("C5"), "number", context))).toBe("sign_in_expired");
    expect(h.fetched).toHaveLength(1);
    expect(h.fetched[0].url).not.toContain("sheets.googleapis.com");
  });

  it("refuses a reference it was not checked for, before any call", async () => {
    const h = harness(fresh, []);
    expect(await codeOf(createSheetsReportAdapter(h.google).read(sheet("B:B"), "number", context))).toBe("bad_config");
    expect(await codeOf(createSheetsReportAdapter(h.google).read({ metric: "revenue" }, "number", context))).toBe("bad_config");
    expect(h.fetched).toEqual([]);
  });
});

describe("the QuickBooks report adapter", () => {
  const books = { ...fresh, accountId: "9130000000000001" };
  const ok = (body: unknown): Answer => ({ status: 200, body });
  const ref = (metric: string, period: string, breakdown: string) => ({ metric, period, breakdown });

  it("reads a total from the profit and loss report with one GET, over the company's own month", async () => {
    const h = harness(books, [ok(PROFIT_AND_LOSS)]);
    const data = await createQuickBooksReportAdapter(h.quickbooks).read(ref("revenue", "this_month", "total"), "number", context);
    expect(data).toEqual({ kind: "number", value: 48000 });
    expect(h.fetched).toHaveLength(1);
    expect(h.fetched[0].method).toBe("GET");
    const url = new URL(h.fetched[0].url);
    expect(url.pathname).toBe("/v3/company/9130000000000001/reports/ProfitAndLoss");
    expect(url.searchParams.get("start_date")).toBe("2026-11-01");
    expect(url.searchParams.get("end_date")).toBe("2026-11-30");
    expect(url.searchParams.has("summarize_column_by")).toBe(false);
  });

  it("reads a balance as of today from the balance sheet", async () => {
    const h = harness(books, [ok(BALANCE_SHEET)]);
    expect(await createQuickBooksReportAdapter(h.quickbooks).read(ref("cash", "this_year", "total"), "number", context)).toEqual({ kind: "number", value: 9100 });
    const url = new URL(h.fetched[0].url);
    expect(url.pathname).toContain("/reports/BalanceSheet");
    expect(url.searchParams.get("end_date")).toBe("2026-11-09");
  });

  it("reads month by month and by account, as a series or a table", async () => {
    const adapter = (body: unknown) => createQuickBooksReportAdapter(harness(books, [ok(body)]).quickbooks);
    const h = harness(books, [ok(PROFIT_AND_LOSS_BY_MONTH)]);
    const monthly = await createQuickBooksReportAdapter(h.quickbooks).read(ref("revenue", "this_quarter", "by_month"), "line", context);
    expect(monthly).toMatchObject({ kind: "series", points: [{ label: "Jan 2026", value: 1000 }, { label: "Feb 2026", value: null }, { label: "Mar 2026", value: 3000 }] });
    expect(new URL(h.fetched[0].url).searchParams.get("summarize_column_by")).toBe("Month");
    expect(await adapter(PROFIT_AND_LOSS).read(ref("revenue", "this_year", "by_account"), "table", context)).toEqual({
      kind: "table",
      headers: ["Account", "Revenue"],
      rows: [["Sample design income", 18000], ["Sample construction income", 30000]],
    });
  });

  it("a figure the books do not report is its own state, never a zero", async () => {
    const h = harness(books, [ok({ Header: {}, Rows: {} })]);
    expect(await codeOf(createQuickBooksReportAdapter(h.quickbooks).read(ref("revenue", "this_month", "total"), "number", context))).toBe("metric_missing");
  });

  it("a refused sign-in, lost access, a rate limit and a fault each read as their own state", async () => {
    const adapter = (answer: Answer) => createQuickBooksReportAdapter(harness(books, [answer]).quickbooks);
    const read = (answer: Answer) => codeOf(adapter(answer).read(ref("revenue", "this_month", "total"), "number", context));
    expect(await read({ status: 401, body: {} })).toBe("sign_in_expired");
    expect(await read({ status: 403, body: {} })).toBe("no_access");
    expect(await read({ status: 429, body: {} })).toBe("rate_limited");
    expect(await read({ status: 500, body: {} })).toBe("no_answer");
    expect(await read(ok({ Fault: { Error: [{ Message: "sample" }] } }))).toBe("no_answer");
  });

  it("an expired sign-in with no way to renew it reads as expired, and nothing is read", async () => {
    const h = harness({ ...books, accessExpiresAt: inMinutes(-5), refreshToken: null }, []);
    expect(await codeOf(createQuickBooksReportAdapter(h.quickbooks).read(ref("revenue", "this_month", "total"), "number", context))).toBe("sign_in_expired");
    expect(h.fetched).toEqual([]);
  });

  it("saves a renewed sign-in before it reads", async () => {
    const h = harness({ ...books, accessExpiresAt: inMinutes(1) }, [ok({ access_token: "sample-access-2", refresh_token: "sample-refresh-2", expires_in: 3600, x_refresh_token_expires_in: 8640000 }), ok(PROFIT_AND_LOSS)]);
    await createQuickBooksReportAdapter(h.quickbooks).read(ref("net_income", "last_year", "total"), "number", context);
    expect(h.saved).toHaveLength(1);
    expect(h.fetched.map((f) => f.method)).toEqual(["POST", "GET"]);
    expect(h.fetched[0].url).not.toContain("/v3/company/");
  });

  it("only a catalog figure is ever read: text is refused before any call", async () => {
    const h = harness(books, []);
    expect(await codeOf(createQuickBooksReportAdapter(h.quickbooks).read(ref("select * from Customer", "this_month", "total"), "number", context))).toBe("bad_config");
    expect(h.fetched).toEqual([]);
  });
});

describe("the reader", () => {
  const spec = (id: string, over: Partial<ComponentSpec> = {}): ComponentSpec => ({ id, connection_id: "conn-1", provider: "google_sheets", viz_type: "number", source_ref: sheet("C5"), ...over });
  const connected: ConnectionState = { id: "conn-1", provider: "google_sheets", status: "connected" };
  const number = (value: number): ReportData => ({ kind: "number", value });

  function setup(kept: Record<string, KeptRead>, read: (viz: VizType) => Promise<ReportData>, connection: ConnectionState | null = connected) {
    const successes: Array<{ id: string; data: ReportData }> = [];
    const failures: Array<{ id: string; code: ReportErrorCode }> = [];
    const store: ReportStore = {
      load: async (ids) => new Map(ids.filter((id) => kept[id]).map((id) => [id, kept[id]])),
      saveSuccess: async (id, data) => void successes.push({ id, data }),
      saveFailure: async (id, code) => void failures.push({ id, code }),
    };
    const adapter: ReportAdapter = { provider: "google_sheets", read: vi.fn(async (_ref, viz) => read(viz)) };
    const run = (specs: ComponentSpec[], refresh = false, budgetMs = 20_000, now: () => Date = () => NOW) =>
      readComponents({ specs, connections: new Map(connection ? [[connection.id, connection]] : []), adapters: { google_sheets: adapter }, store, now, timeZone: "UTC", refresh, budgetMs });
    return { run, adapter, successes, failures };
  }
  const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

  it("reads a component with nothing kept and keeps what it read", async () => {
    const s = setup({}, async () => number(7));
    expect(await s.run([spec("a")])).toEqual([{ component_id: "a", data: number(7), fetched_at: NOW.toISOString(), error: null }]);
    expect(s.successes).toEqual([{ id: "a", data: number(7) }]);
  });

  it("answers fresh figures from what is kept, without calling the source", async () => {
    const s = setup({ a: { payload: number(5), fetched_at: ago(FRESH_MS - 1000), error_code: null, error_at: null } }, async () => number(7));
    expect(await s.run([spec("a")])).toEqual([{ component_id: "a", data: number(5), fetched_at: ago(FRESH_MS - 1000), error: null }]);
    expect(s.adapter.read).not.toHaveBeenCalled();
  });

  it("reads again once the figures are stale, or when asked to refresh", async () => {
    const stale = setup({ a: { payload: number(5), fetched_at: ago(FRESH_MS + 1000), error_code: null, error_at: null } }, async () => number(7));
    expect((await stale.run([spec("a")]))[0].data).toEqual(number(7));
    const asked = setup({ a: { payload: number(5), fetched_at: ago(REFRESH_FLOOR_MS + 1000), error_code: null, error_at: null } }, async () => number(7));
    expect((await asked.run([spec("a")], true))[0].data).toEqual(number(7));
    // Refresh pressed twice in a row does not call the source twice.
    const again = setup({ a: { payload: number(5), fetched_at: ago(1000), error_code: null, error_at: null } }, async () => number(7));
    expect((await again.run([spec("a")], true))[0].data).toEqual(number(5));
    expect(again.adapter.read).not.toHaveBeenCalled();
  });

  it("a failed read keeps the last good figures beside the reason", async () => {
    const s = setup({ a: { payload: number(5), fetched_at: ago(FRESH_MS + 1000), error_code: null, error_at: null } }, async () => {
      throw new Error("socket hang up");
    });
    expect(await s.run([spec("a")])).toEqual([{ component_id: "a", data: number(5), fetched_at: ago(FRESH_MS + 1000), error: "no_answer" }]);
    expect(s.failures).toEqual([{ id: "a", code: "no_answer" }]);
    expect(s.successes).toEqual([]);
  });

  it("leaves a source alone for a while after it failed, unless asked to refresh", async () => {
    const kept = { a: { payload: null, fetched_at: null, error_code: "rate_limited", error_at: ago(RETRY_AFTER_MS - 1000) } };
    const s = setup(kept, async () => number(7));
    expect(await s.run([spec("a")])).toEqual([{ component_id: "a", data: null, fetched_at: null, error: "rate_limited" }]);
    expect(s.adapter.read).not.toHaveBeenCalled();
    expect((await s.run([spec("a")], true))[0]).toMatchObject({ data: number(7), error: null });
    const later = setup({ a: { ...kept.a, error_at: ago(RETRY_AFTER_MS + 1000) } }, async () => number(7));
    expect((await later.run([spec("a")]))[0].error).toBeNull();
  });

  it("an old failure does not shadow figures read after it", async () => {
    const s = setup({ a: { payload: number(5), fetched_at: ago(1000), error_code: "no_answer", error_at: ago(5000) } }, async () => number(7));
    expect(await s.run([spec("a")])).toEqual([{ component_id: "a", data: number(5), fetched_at: ago(1000), error: null }]);
  });

  it("one failing component never stops the others", async () => {
    const s = setup({}, async (viz) => {
      if (viz === "bar") throw new Error("boom");
      return number(7);
    });
    const out = await s.run([spec("a"), spec("b", { viz_type: "bar", source_ref: sheet("B2:B5") }), spec("c")]);
    expect(out.map((r) => r.error)).toEqual([null, "no_answer", null]);
  });

  it("names a disconnected connection, a missing one, and a source that is not set up, without calling anything", async () => {
    const off = setup({}, async () => number(7), { ...connected, status: "disconnected" });
    expect((await off.run([spec("a")]))[0].error).toBe("not_connected");
    expect(off.adapter.read).not.toHaveBeenCalled();
    const gone = setup({}, async () => number(7), null);
    expect((await gone.run([spec("a")]))[0].error).toBe("bad_config");
    const other = setup({}, async () => number(7));
    expect((await other.run([spec("a", { provider: "quickbooks", source_ref: { metric: "revenue", period: "this_year", breakdown: "total" } })]))[0].error).toBe("bad_config");
    await expect(readLive({ connection_id: "c", provider: "quickbooks", viz_type: "number", source_ref: { metric: "revenue", period: "this_year", breakdown: "total" } }, { id: "c", provider: "quickbooks", status: "connected" }, {}, NOW, "UTC")).rejects.toMatchObject({ code: "not_set_up" });
  });

  it("refuses a stored configuration that does not check out, and a provider or chart it does not know", async () => {
    const s = setup({}, async () => number(7));
    const out = await s.run([spec("a", { source_ref: sheet("B:B") }), spec("b", { viz_type: "gauge" }), spec("c", { provider: "airtable" })]);
    expect(out.map((r) => r.error)).toEqual(["bad_config", "bad_config", "bad_config"]);
    expect(s.adapter.read).not.toHaveBeenCalled();
  });

  it("past its time budget, answers the rest from what is kept", async () => {
    let clock = NOW.getTime();
    const s = setup({ b: { payload: number(5), fetched_at: ago(FRESH_MS + 1000), error_code: null, error_at: null } }, async () => {
      clock += 30_000;
      return number(7);
    });
    const out = await s.run([spec("a"), spec("b")], false, 20_000, () => new Date(clock));
    expect(out[0].data).toEqual(number(7));
    expect(out[1]).toEqual({ component_id: "b", data: number(5), fetched_at: ago(FRESH_MS + 1000), error: null });
    expect(s.adapter.read).toHaveBeenCalledTimes(1);
  });
});
