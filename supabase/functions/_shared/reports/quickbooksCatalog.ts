// The QuickBooks figures a component may show, as a fixed list: each names the QuickBooks report
// it comes from and the section of that report it reads. A person picks from this list and never
// types a query, so nothing they enter reaches QuickBooks. The app shows the labels; the function
// reads by the same entries. A new figure is a new entry here.
import type { QboReportName } from "../sync/quickbooks.ts";
import type { QboBreakdown, QboMetric, QboPeriod, VizType } from "./types.ts";

export interface QboMetricDef {
  key: QboMetric;
  label: string;
  description: string;
  report: QboReportName;
  // The value of a report row's `group` that marks this figure's section.
  group: string;
  // Whether the section lists accounts under it, so it can be broken down by account.
  byAccount: boolean;
  // A balance on a day (cash, what is owed) rather than a total over a span.
  balance: boolean;
}

export const QBO_METRICS: readonly QboMetricDef[] = [
  { key: "revenue", label: "Revenue", description: "Total income for the period.", report: "ProfitAndLoss", group: "Income", byAccount: true, balance: false },
  { key: "cost_of_goods", label: "Cost of goods sold", description: "Direct job costs for the period.", report: "ProfitAndLoss", group: "COGS", byAccount: true, balance: false },
  { key: "gross_profit", label: "Gross profit", description: "Revenue less cost of goods sold.", report: "ProfitAndLoss", group: "GrossProfit", byAccount: false, balance: false },
  { key: "expenses", label: "Expenses", description: "Operating expenses for the period.", report: "ProfitAndLoss", group: "Expenses", byAccount: true, balance: false },
  { key: "net_income", label: "Net income", description: "What is left after every cost.", report: "ProfitAndLoss", group: "NetIncome", byAccount: false, balance: false },
  { key: "cash", label: "Cash in bank", description: "The balance across bank accounts.", report: "BalanceSheet", group: "BankAccounts", byAccount: true, balance: true },
  { key: "receivables", label: "Accounts receivable", description: "What customers owe.", report: "BalanceSheet", group: "AR", byAccount: true, balance: true },
  { key: "payables", label: "Accounts payable", description: "What is owed to vendors.", report: "BalanceSheet", group: "AP", byAccount: true, balance: true },
];

export function qboMetric(key: unknown): QboMetricDef | null {
  return QBO_METRICS.find((m) => m.key === key) ?? null;
}

export const QBO_PERIODS: ReadonlyArray<{ key: QboPeriod; label: string }> = [
  { key: "this_month", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "this_quarter", label: "This quarter" },
  { key: "last_quarter", label: "Last quarter" },
  { key: "this_year", label: "This year" },
  { key: "last_year", label: "Last year" },
  { key: "last_12_months", label: "Last 12 months" },
];

export const QBO_BREAKDOWN_LABELS: Record<QboBreakdown, string> = { total: "One total", by_month: "Month by month", by_account: "By account" };

// The breakdowns a visualization can draw for a figure: a number is one total, and a chart or a
// table is month by month, or by account where the figure has accounts under it.
export function breakdownsFor(viz: VizType, metric: QboMetricDef): QboBreakdown[] {
  if (viz === "number") return ["total"];
  return metric.byAccount ? ["by_month", "by_account"] : ["by_month"];
}
