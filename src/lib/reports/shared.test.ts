// The pure rules behind custom reports, shared by the app and the connections function: A1 ranges,
// shaping cells into a number, a series or a table, QuickBooks periods and report parsing, and the
// check every stored configuration goes through. No network and no database.
import { describe, expect, it } from "vitest";
import { columnLetters, columnNumber, formatRange, isLine, normalizeRange, parseRange, rectBetween } from "../../../supabase/functions/_shared/reports/a1.ts";
import { cleanQuickBooksRef, cleanSheetsRef, cleanSourceRef } from "../../../supabase/functions/_shared/reports/config.ts";
import { REPORT_ERROR_TEXT, ReportError, reportErrorCode } from "../../../supabase/functions/_shared/reports/errors.ts";
import { balanceDate, periodDates } from "../../../supabase/functions/_shared/reports/periods.ts";
import { breakdownsFor, QBO_METRICS, qboMetric } from "../../../supabase/functions/_shared/reports/quickbooksCatalog.ts";
import { reportByAccount, reportByMonth, reportTotal } from "../../../supabase/functions/_shared/reports/quickbooksReport.ts";
import { numberFromCells, seriesFromCells, tableFromCells } from "../../../supabase/functions/_shared/reports/shape.ts";
import { SyncError } from "../../../supabase/functions/_shared/sync/errors.ts";
import { GOOGLE_LINES } from "../../../supabase/functions/_shared/sync/googleSheets.ts";
import { QBO_LINES } from "../../../supabase/functions/_shared/sync/quickbooks.ts";
import { PROFIT_AND_LOSS, PROFIT_AND_LOSS_BY_MONTH, BALANCE_SHEET } from "./sampleReports.ts";

const code = (run: () => unknown) => {
  try {
    run();
  } catch (err) {
    return err instanceof ReportError ? err.code : "threw something else";
  }
  return "did not throw";
};

describe("A1 ranges", () => {
  it("reads a cell and a range, in either corner order, with or without $ signs", () => {
    expect(parseRange("B2")).toEqual({ col1: 2, row1: 2, col2: 2, row2: 2 });
    expect(parseRange(" $d$10:b2 ")).toEqual({ col1: 2, row1: 2, col2: 4, row2: 10 });
    expect(normalizeRange("d10:b2")).toBe("B2:D10");
    expect(formatRange({ col1: 27, row1: 1, col2: 27, row2: 1 })).toBe("AA1");
  });

  it("refuses anything open-ended, tab-qualified, malformed or too large", () => {
    for (const bad of ["", "B:B", "2:2", "Sheet1!B2", "B2:C3:D4", "B0", "hello", "A1:ZZ5000"]) expect(parseRange(bad), bad).toBeNull();
  });

  it("converts column letters both ways and spans two clicked cells", () => {
    expect(columnLetters(1)).toBe("A");
    expect(columnLetters(28)).toBe("AB");
    expect(columnNumber("ab")).toBe(28);
    expect(rectBetween({ col: 4, row: 9 }, { col: 2, row: 3 })).toEqual({ col1: 2, row1: 3, col2: 4, row2: 9 });
    expect(isLine(parseRange("B2:B9")!)).toBe(true);
    expect(isLine(parseRange("B2:C9")!)).toBe(false);
  });
});

describe("shaping cells", () => {
  it("a number is the cell, or the sum of a range, skipping blanks", () => {
    expect(numberFromCells([[1250.5]])).toEqual({ kind: "number", value: 1250.5 });
    expect(numberFromCells([[10, null], ["", 5], [2.5]])).toEqual({ kind: "number", value: 17.5 });
  });

  it("an empty cell is an error, never a zero, and text is never read as a number", () => {
    expect(code(() => numberFromCells([]))).toBe("empty");
    expect(code(() => numberFromCells([[" "], [null]]))).toBe("empty");
    expect(code(() => numberFromCells([["$1,200"]]))).toBe("not_a_number");
    expect(code(() => numberFromCells([[10], ["n/a"]]))).toBe("not_a_number");
  });

  it("a series pairs labels with values and keeps a bad point as a blank", () => {
    expect(seriesFromCells([["Jan"], ["Feb"], ["Mar"]], [[100], ["pending"], [300]], 3)).toEqual({
      kind: "series",
      points: [{ label: "Jan", value: 100 }, { label: "Feb", value: null }, { label: "Mar", value: 300 }],
    });
  });

  it("a series reads a row as well as a column, names unlabelled points by place, and drops the empty tail", () => {
    expect(seriesFromCells(null, [[5, 6]], 4)).toEqual({ kind: "series", points: [{ label: "1", value: 5 }, { label: "2", value: 6 }] });
  });

  it("a series with no number at all is an error", () => {
    expect(code(() => seriesFromCells([["Jan"]], [], 3))).toBe("empty");
    expect(code(() => seriesFromCells(null, [], 3))).toBe("empty");
    expect(code(() => seriesFromCells([["Jan"], ["Feb"]], [["x"], ["y"]], 2))).toBe("not_a_number");
  });

  it("a table takes its first row as headers and keeps blanks blank", () => {
    expect(tableFromCells([["Job", "Value"], ["Sample job 101", 1200], [null, null], ["Sample job 102"]])).toEqual({
      kind: "table",
      headers: ["Job", "Value"],
      rows: [["Sample job 101", 1200], ["Sample job 102", null]],
    });
    expect(code(() => tableFromCells([]))).toBe("empty");
  });
});

describe("QuickBooks periods", () => {
  const at = new Date("2026-02-10T03:00:00Z"); // still February 9 in Chicago

  it("uses the company's own calendar day", () => {
    expect(periodDates("this_month", at, "America/Chicago")).toEqual({ start: "2026-02-01", end: "2026-02-28" });
    expect(periodDates("last_month", at, "America/Chicago")).toEqual({ start: "2026-01-01", end: "2026-01-31" });
    expect(periodDates("this_month", new Date("2026-03-01T03:00:00Z"), "America/Chicago").start).toBe("2026-02-01");
  });

  it("steps across a year for quarters, years and the last twelve months", () => {
    expect(periodDates("this_quarter", at, "UTC")).toEqual({ start: "2026-01-01", end: "2026-03-31" });
    expect(periodDates("last_quarter", at, "UTC")).toEqual({ start: "2025-10-01", end: "2025-12-31" });
    expect(periodDates("this_year", at, "UTC")).toEqual({ start: "2026-01-01", end: "2026-12-31" });
    expect(periodDates("last_year", at, "UTC")).toEqual({ start: "2025-01-01", end: "2025-12-31" });
    expect(periodDates("last_12_months", at, "UTC")).toEqual({ start: "2025-03-01", end: "2026-02-28" });
    expect(periodDates("this_month", new Date("2028-02-15T12:00:00Z"), "UTC").end).toBe("2028-02-29");
  });

  it("a balance is as of today while the period runs, and its last day once it is over", () => {
    expect(balanceDate("this_month", at, "America/Chicago")).toBe("2026-02-09");
    expect(balanceDate("last_month", at, "America/Chicago")).toBe("2026-01-31");
  });
});

describe("reading a QuickBooks report", () => {
  it("reads each section's total", () => {
    expect(reportTotal(PROFIT_AND_LOSS, "Income")).toBe(48000);
    expect(reportTotal(PROFIT_AND_LOSS, "COGS")).toBe(21000.5);
    expect(reportTotal(PROFIT_AND_LOSS, "GrossProfit")).toBe(26999.5);
    expect(reportTotal(PROFIT_AND_LOSS, "NetIncome")).toBe(-1500);
    expect(reportTotal(BALANCE_SHEET, "BankAccounts")).toBe(9100);
    expect(reportTotal(BALANCE_SHEET, "AR")).toBe(4300);
  });

  it("a figure the report does not carry is null, never zero", () => {
    expect(reportTotal(PROFIT_AND_LOSS, "AP")).toBeNull();
    expect(reportTotal({ Header: {}, Rows: {} }, "Income")).toBeNull();
    expect(reportByMonth({}, "Income")).toBeNull();
    expect(reportByAccount(PROFIT_AND_LOSS, "NetIncome")).toBeNull();
  });

  it("reads one point per month and leaves the Total column off", () => {
    expect(reportByMonth(PROFIT_AND_LOSS_BY_MONTH, "Income")).toEqual([
      { label: "Jan 2026", value: 1000 },
      { label: "Feb 2026", value: null },
      { label: "Mar 2026", value: 3000 },
    ]);
  });

  it("reads one point per account, a sub-section by its own total", () => {
    expect(reportByAccount(PROFIT_AND_LOSS, "Income")).toEqual([
      { label: "Sample design income", value: 18000 },
      { label: "Sample construction income", value: 30000 },
    ]);
    expect(reportByAccount(BALANCE_SHEET, "BankAccounts")).toEqual([{ label: "Sample checking", value: 9100 }]);
  });
});

describe("checking a stored configuration", () => {
  const sheet = { spreadsheet_id: "sample-spreadsheet-id-0001", sheet_gid: 0 };

  it("cleans a Google Sheets reference", () => {
    expect(cleanSheetsRef({ ...sheet, values_range: "c5", labels_range: "A1:A9", extra: "dropped" }, "number")).toEqual({ ...sheet, values_range: "C5", labels_range: null });
    expect(cleanSheetsRef({ ...sheet, values_range: "b2:b7", labels_range: "a2:a7" }, "bar")).toEqual({ ...sheet, values_range: "B2:B7", labels_range: "A2:A7" });
    expect(cleanSheetsRef({ ...sheet, values_range: "B2:G2", labels_range: null }, "pie")).toEqual({ ...sheet, values_range: "B2:G2", labels_range: null });
    expect(cleanSheetsRef({ ...sheet, values_range: "A1:D20" }, "table")).toEqual({ ...sheet, values_range: "A1:D20", labels_range: null });
  });

  it("refuses a chart that is not one row or column, labels of another length, and a bad id or tab", () => {
    expect(cleanSheetsRef({ ...sheet, values_range: "B2:C7" }, "line")).toBeNull();
    expect(cleanSheetsRef({ ...sheet, values_range: "B2:B7", labels_range: "A2:A9" }, "bar")).toBeNull();
    expect(cleanSheetsRef({ ...sheet, values_range: "B:B" }, "number")).toBeNull();
    expect(cleanSheetsRef({ ...sheet, spreadsheet_id: "../../etc", values_range: "B2" }, "number")).toBeNull();
    expect(cleanSheetsRef({ ...sheet, sheet_gid: -1, values_range: "B2" }, "number")).toBeNull();
    expect(cleanSheetsRef("B2", "number")).toBeNull();
  });

  it("a QuickBooks reference names a catalog figure, a known period and a breakdown its chart can draw", () => {
    expect(cleanQuickBooksRef({ metric: "revenue", period: "this_year", breakdown: "total", query: "select *" }, "number")).toEqual({ metric: "revenue", period: "this_year", breakdown: "total" });
    expect(cleanQuickBooksRef({ metric: "revenue", period: "this_year", breakdown: "by_account" }, "pie")).not.toBeNull();
    expect(cleanQuickBooksRef({ metric: "revenue", period: "this_year", breakdown: "by_month" }, "number")).toBeNull();
    expect(cleanQuickBooksRef({ metric: "net_income", period: "this_year", breakdown: "by_account" }, "pie")).toBeNull();
    expect(cleanQuickBooksRef({ metric: "select * from Invoice", period: "this_year", breakdown: "total" }, "number")).toBeNull();
    expect(cleanQuickBooksRef({ metric: "revenue", period: "forever", breakdown: "total" }, "number")).toBeNull();
    expect(cleanSourceRef("quickbooks", "number", { metric: "cash", period: "this_month", breakdown: "total" })).not.toBeNull();
  });

  it("every catalog figure can be drawn as a number and month by month", () => {
    for (const metric of QBO_METRICS) {
      expect(breakdownsFor("number", metric)).toEqual(["total"]);
      expect(breakdownsFor("line", metric)).toContain("by_month");
      expect(qboMetric(metric.key)).toBe(metric);
    }
  });
});

describe("report errors", () => {
  it("every line the sync's Google and QuickBooks code throws reads as a code of its own, never as text", () => {
    expect(reportErrorCode(new SyncError(GOOGLE_LINES.tabNotFound))).toBe("tab_not_found");
    expect(reportErrorCode(new SyncError(GOOGLE_LINES.notFound))).toBe("spreadsheet_not_found");
    expect(reportErrorCode(new SyncError(GOOGLE_LINES.refused))).toBe("no_access");
    expect(reportErrorCode(new SyncError(GOOGLE_LINES.expired))).toBe("sign_in_expired");
    expect(reportErrorCode(new SyncError(GOOGLE_LINES.slowDown))).toBe("rate_limited");
    expect(reportErrorCode(new SyncError(QBO_LINES.expired))).toBe("sign_in_expired");
    expect(reportErrorCode(new SyncError(QBO_LINES.slowDown))).toBe("rate_limited");
    for (const line of [...Object.values(GOOGLE_LINES), ...Object.values(QBO_LINES)]) {
      expect(Object.hasOwn(REPORT_ERROR_TEXT, reportErrorCode(new SyncError(line)))).toBe(true);
    }
  });

  it("anything it cannot name reads as no answer, and a report error keeps its code", () => {
    expect(reportErrorCode(new Error("relation \"connection_tokens\" does not exist"))).toBe("no_answer");
    expect(reportErrorCode(new SyncError("some new line"))).toBe("no_answer");
    expect(reportErrorCode(new ReportError("empty"))).toBe("empty");
    expect(new ReportError("empty").message).toBe(REPORT_ERROR_TEXT.empty);
  });

  it("no line names Rococo or uses an em dash", () => {
    for (const line of Object.values(REPORT_ERROR_TEXT)) expect(line).not.toMatch(/rococo|\u2014/i);
  });
});
