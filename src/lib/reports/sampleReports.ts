// QuickBooks summary reports in the shape QuickBooks returns them, with plainly fictional
// accounts and figures, for the report parser's tests and the adapter's. Not real books.
const cols = (...values: string[]) => ({ ColData: values.map((value) => ({ value })) });
const account = (...values: string[]) => ({ ...cols(...values), type: "Data" });
const section = (group: string, title: string, rows: unknown[], ...summary: string[]) => ({
  Header: cols(title, ...summary.slice(1).map(() => "")),
  Rows: { Row: rows },
  Summary: cols(...summary),
  type: "Section",
  group,
});

export const PROFIT_AND_LOSS = {
  Header: { ReportName: "ProfitAndLoss" },
  Columns: { Column: [{ ColTitle: "", ColType: "Account" }, { ColTitle: "Total", ColType: "Money" }] },
  Rows: {
    Row: [
      section("Income", "Income", [account("Sample design income", "18000.00"), account("Sample construction income", "30000.00")], "Total Income", "48000.00"),
      section("COGS", "Cost of Goods Sold", [account("Sample materials", "21000.50")], "Total Cost of Goods Sold", "21000.50"),
      { Summary: cols("Gross Profit", "26999.50"), type: "Section", group: "GrossProfit" },
      section("Expenses", "Expenses", [account("Sample rent", "12000.00"), section("", "Sample vehicles", [account("Sample fuel", "499.50")], "Total Sample vehicles", "499.50")], "Total Expenses", "28499.50"),
      { Summary: cols("Net Income", "-1500.00"), type: "Section", group: "NetIncome" },
    ],
  },
};

export const PROFIT_AND_LOSS_BY_MONTH = {
  Header: { ReportName: "ProfitAndLoss" },
  Columns: {
    Column: [
      { ColTitle: "", ColType: "Account" },
      { ColTitle: "Jan 2026", ColType: "Money" },
      { ColTitle: "Feb 2026", ColType: "Money" },
      { ColTitle: "Mar 2026", ColType: "Money" },
      { ColTitle: "Total", ColType: "Money" },
    ],
  },
  Rows: {
    Row: [section("Income", "Income", [account("Sample design income", "1000.00", "", "3000.00", "4000.00")], "Total Income", "1000.00", "", "3000.00", "4000.00")],
  },
};

export const BALANCE_SHEET = {
  Header: { ReportName: "BalanceSheet" },
  Columns: { Column: [{ ColTitle: "", ColType: "Account" }, { ColTitle: "Total", ColType: "Money" }] },
  Rows: {
    Row: [
      section(
        "TotalAssets",
        "ASSETS",
        [
          section(
            "CurrentAssets",
            "Current Assets",
            [
              section("BankAccounts", "Bank Accounts", [account("Sample checking", "9100.00")], "Total Bank Accounts", "9100.00"),
              section("AR", "Accounts Receivable", [account("Accounts Receivable (A/R)", "4300.00")], "Total Accounts Receivable", "4300.00"),
            ],
            "Total Current Assets",
            "13400.00",
          ),
        ],
        "TOTAL ASSETS",
        "13400.00",
      ),
    ],
  },
};
