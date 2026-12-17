// QuickBooks Online as a report source, read-only: a component names a figure from the catalog, a
// period and a breakdown, and this reads the matching summary report with one GET and picks the
// figure out of it. The sign-in is refreshed and saved through the sync's own QuickBooks code
// before anything is read. A figure the report does not carry is an error the component shows,
// never a zero. fetch is injected, so this is unit-tested without the network.
import { fetchQboReport, quickBooksAccess, type QuickBooksDeps } from "../sync/quickbooks.ts";
import { cleanQuickBooksRef } from "./config.ts";
import { ReportError } from "./errors.ts";
import { balanceDate, periodDates } from "./periods.ts";
import { qboMetric } from "./quickbooksCatalog.ts";
import { reportByAccount, reportByMonth, reportTotal } from "./quickbooksReport.ts";
import type { ReportAdapter, ReportData, SeriesPoint } from "./types.ts";

function asData(points: SeriesPoint[], table: boolean, firstHeader: string, label: string): ReportData {
  if (!table) return { kind: "series", points };
  return { kind: "table", headers: [firstHeader, label], rows: points.map((p) => [p.label, p.value]) };
}

export function createQuickBooksReportAdapter(deps: QuickBooksDeps): ReportAdapter {
  return {
    provider: "quickbooks",
    async read(ref, viz, { connection, now, timeZone }) {
      const clean = cleanQuickBooksRef(ref, viz);
      const metric = clean ? qboMetric(clean.metric) : null;
      if (!clean || !metric) throw new ReportError("bad_config");
      const { token, realmId } = await quickBooksAccess(deps, connection.id);
      const span = periodDates(clean.period, now, timeZone);
      // A balance is read as of a day; month by month it is each month's closing balance.
      const params: Record<string, string> = metric.balance && clean.breakdown !== "by_month"
        ? { start_date: span.start, end_date: balanceDate(clean.period, now, timeZone) }
        : { start_date: span.start, end_date: span.end };
      if (clean.breakdown === "by_month") params.summarize_column_by = "Month";
      const report = await fetchQboReport({ fetch: deps.fetch, environment: deps.environment, realmId, accessToken: token }, metric.report, params);
      if (clean.breakdown === "total") {
        const value = reportTotal(report, metric.group);
        if (value === null) throw new ReportError("metric_missing");
        return { kind: "number", value };
      }
      const points = clean.breakdown === "by_month" ? reportByMonth(report, metric.group) : reportByAccount(report, metric.group);
      if (!points || points.every((p) => p.value === null)) throw new ReportError("metric_missing");
      return asData(points, viz === "table", clean.breakdown === "by_month" ? "Month" : "Account", metric.label);
    },
  };
}
