// The custom dashboard on the Dashboards page, against the mocked data layer: an admin sees their
// company's components and nobody else's, builds one from a spreadsheet's cells or a QuickBooks
// figure through Create, and what is saved is exactly what was chosen. Components reorder, rename
// and delete. Every way a source can fail stays inside its own card as a plain line, with the
// last good figures kept beside it, and never breaks the dashboard.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("../services/supabase.ts", () => import("../test/mocks/supabase.ts"));
vi.mock("../services/connections.ts", () => import("../test/mocks/connections.ts"));
vi.mock("../services/sync.ts", () => import("../test/mocks/sync.ts"));
vi.mock("../services/reports.ts", () => import("../test/mocks/reports.ts"));
vi.mock("../services/externalLinks.ts", () => import("../test/mocks/externalLinks.ts"));

import { REPORT_ERROR_CODES, REPORT_ERROR_TEXT } from "../../supabase/functions/_shared/reports/errors.ts";
import ReportBuilder from "../components/reports/ReportBuilder.tsx";
import ReportDashboard from "../components/reports/ReportDashboard.tsx";
import { KINGDOM, KLASIK, makeHub } from "../test/fixtures.ts";
import { failMockReportData, mockReportComponents, reportCalls, setMockMondayBoard, setMockMondayBoards, setMockPreview, setMockReportResult, setMockSheetGrid } from "../test/mocks/reports.ts";
import { renderWithHub } from "../test/renderWithHub.tsx";
import SalesFinancePage from "./salesFinance/SalesFinancePage.tsx";

const kingdomAdmin = makeHub("admin", KINGDOM.company);
const kingdom = KINGDOM.company.id;
const seeded = () => mockReportComponents(kingdom);
const card = (name: string) => screen.findByRole("listitem", { name });
const titles = () => within(screen.getByRole("list", { name: "Dashboard components" })).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
const LINK = "https://docs.google.com/spreadsheets/d/sample-spreadsheet-id-0002/edit#gid=0";

function renderDashboard(hub = kingdomAdmin) {
  return renderWithHub(<ReportDashboard companyId={hub.company!.id} />, hub);
}

describe("the dashboard", () => {
  it("sits on the Dashboards page with a Create button", async () => {
    renderWithHub(<SalesFinancePage />, kingdomAdmin);
    expect(await screen.findByRole("heading", { name: "Your dashboard" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Create" })).toBeInTheDocument();
  });

  it("shows each saved component with its figures, in saved order", async () => {
    renderDashboard();
    const number = await card("Sample open pipeline");
    expect(await within(number).findByText("$482,000")).toBeInTheDocument();
    expect(titles()).toEqual(["Sample open pipeline", "Sample revenue by month", "Sample margin"]);
    // A chart's figures are always there as a table too.
    const chart = await card("Sample revenue by month");
    const table = await within(chart).findByRole("table", { name: "Sample revenue by month" });
    expect(within(table).getByRole("cell", { name: "Sep" })).toBeInTheDocument();
    expect(within(table).getByRole("cell", { name: "$251,000" })).toBeInTheDocument();
    expect(within(chart).getByText(/Google Sheets, read/)).toBeInTheDocument();
  });

  it("shows only the signed-in person's company", async () => {
    renderDashboard(makeHub("admin", KLASIK.company));
    expect(await screen.findByText("Nothing here yet")).toBeInTheDocument();
    expect(screen.queryByText("Sample open pipeline")).not.toBeInTheDocument();
    expect(reportCalls.data).toEqual([]);
  });

  it("reads again, past what is kept, on Refresh", async () => {
    const user = userEvent.setup();
    renderDashboard();
    await card("Sample open pipeline");
    await user.click(await screen.findByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(reportCalls.data.at(-1)).toEqual({ refresh: true, componentId: null }));
  });
});

describe("a component whose source fails", () => {
  it("says why inside its own card and leaves the others alone", async () => {
    renderDashboard();
    const broken = await card("Sample margin");
    expect(await within(broken).findByText(REPORT_ERROR_TEXT.empty)).toBeInTheDocument();
    expect(within(broken).getByRole("button", { name: "Choose the data again" })).toBeInTheDocument();
    expect(await within(await card("Sample open pipeline")).findByText("$482,000")).toBeInTheDocument();
  });

  it.each(REPORT_ERROR_CODES)("shows the line for %s", async (code) => {
    const [first] = seeded();
    setMockReportResult(first.id, { data: null, fetched_at: null, error: code });
    renderDashboard();
    const broken = await card(first.title);
    expect(await within(broken).findByText(REPORT_ERROR_TEXT[code])).toBeInTheDocument();
    expect(within(broken).queryByText("$482,000")).not.toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("keeps the last good figures on screen beside the reason", async () => {
    const [first] = seeded();
    setMockReportResult(first.id, { data: { kind: "number", value: 12500 }, fetched_at: "2026-11-01T09:00:00.000Z", error: "sign_in_expired" });
    renderDashboard();
    const stale = await card(first.title);
    expect(await within(stale).findByText("$12,500")).toBeInTheDocument();
    expect(within(stale).getByText(/Showing figures from .*expired or was removed/)).toBeInTheDocument();
  });

  it("tries one component again without reading the rest", async () => {
    const user = userEvent.setup();
    const [first] = seeded();
    setMockReportResult(first.id, { data: null, fetched_at: null, error: "rate_limited" });
    renderDashboard();
    const broken = await card(first.title);
    await within(broken).findByText(REPORT_ERROR_TEXT.rate_limited);
    setMockReportResult(first.id, { data: { kind: "number", value: 99 }, fetched_at: "2026-11-09T15:00:00.000Z", error: null });
    await user.click(within(broken).getByRole("button", { name: "Try again" }));
    expect(await within(broken).findByText("$99")).toBeInTheDocument();
    expect(reportCalls.data.at(-1)).toEqual({ refresh: true, componentId: first.id });
  });

  it("still lists the components when no figures can be read at all", async () => {
    failMockReportData(new Error("The connection service did not answer. Try again in a moment."));
    renderDashboard();
    expect(await screen.findByText("The connection service did not answer. Try again in a moment.")).toBeInTheDocument();
    expect(titles()).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Create" })).toBeEnabled();
  });
});

describe("Create", () => {
  it("builds a number from one spreadsheet cell and saves exactly that", async () => {
    const user = userEvent.setup();
    renderDashboard();
    await card("Sample open pipeline");
    await user.click(screen.getByRole("button", { name: "Create" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("radio", { name: /Single number/ })).toBeChecked();
    for (const name of [/Bar chart/, /Line chart/, /Pie chart/, /Table/]) expect(within(dialog).getByRole("radio", { name })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Next" }));

    // The one connected account is chosen; QuickBooks is listed, and cannot be picked until connected.
    expect(within(dialog).getByRole("radio", { name: /Google Sheets/ })).toBeChecked();
    expect(within(dialog).getByRole("radio", { name: /QuickBooks Online/ })).toBeDisabled();
    await user.click(within(dialog).getByRole("button", { name: "Next" }));

    await user.type(within(dialog).getByLabelText("Google Sheets link"), LINK);
    await user.click(within(dialog).getByRole("button", { name: "Open sheet" }));
    await user.click(await within(dialog).findByRole("button", { name: "B8: $482,000" }));
    expect(within(dialog).getByLabelText("Values")).toHaveValue("B8");
    await user.click(within(dialog).getByRole("button", { name: "Next" }));

    expect(await within(dialog).findByText("482,000")).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("Name"), "Sample pipeline total");
    await user.selectOptions(within(dialog).getByLabelText("Show values as"), "currency");
    await user.click(within(dialog).getByRole("button", { name: "Add to dashboard" }));

    expect(await card("Sample pipeline total")).toBeInTheDocument();
    const saved = seeded().at(-1)!;
    expect(saved).toMatchObject({
      company_id: kingdom,
      title: "Sample pipeline total",
      viz_type: "number",
      provider: "google_sheets",
      connection_id: seeded()[0].connection_id,
      source_ref: { spreadsheet_id: "sample-spreadsheet-id-0002", sheet_gid: 0, values_range: "B8", labels_range: null },
      options: { format: "currency" },
      position: 3,
    });
    expect(reportCalls.preview.at(-1)).toMatchObject({ company_id: kingdom, viz_type: "number", source_ref: { values_range: "B8" } });
    expect(reportCalls.data.at(-1)).toEqual({ refresh: false, componentId: saved.id });
  });

  it("builds a chart from a range of values and a range of labels", async () => {
    const user = userEvent.setup();
    renderDashboard();
    await card("Sample open pipeline");
    await user.click(screen.getByRole("button", { name: "Create" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("radio", { name: /Bar chart/ }));
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    await user.type(within(dialog).getByLabelText("Google Sheets link"), LINK);
    await user.click(within(dialog).getByRole("button", { name: "Open sheet" }));

    await user.click(await within(dialog).findByRole("button", { name: "B2: $182,000" }));
    await user.keyboard("{Shift>}");
    await user.click(within(dialog).getByRole("button", { name: "B6: $236,400" }));
    await user.keyboard("{/Shift}");
    expect(within(dialog).getByLabelText("Values")).toHaveValue("B2:B6");

    // Labels of another length are refused before anything is read.
    await user.click(within(dialog).getByRole("button", { name: "Picking labels" }));
    await user.click(within(dialog).getByRole("button", { name: "A2: Jun" }));
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Labels, if any, must be the same length.");
    await user.keyboard("{Shift>}");
    await user.click(within(dialog).getByRole("button", { name: "A6: Oct" }));
    await user.keyboard("{/Shift}");
    expect(within(dialog).getByLabelText("Labels (optional)")).toHaveValue("A2:A6");
    await user.click(within(dialog).getByRole("button", { name: "Next" }));

    await user.type(await within(dialog).findByLabelText("Name"), "Sample monthly revenue");
    await user.click(within(dialog).getByRole("button", { name: "Add to dashboard" }));
    await card("Sample monthly revenue");
    expect(seeded().at(-1)).toMatchObject({ viz_type: "bar", source_ref: { values_range: "B2:B6", labels_range: "A2:A6" } });
  });

  it("shows a sheet that cannot be opened, and a preview that cannot be read, as plain lines", async () => {
    const user = userEvent.setup();
    renderDashboard();
    await card("Sample open pipeline");
    await user.click(screen.getByRole("button", { name: "Create" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    await user.click(within(dialog).getByRole("button", { name: "Next" }));

    await user.type(within(dialog).getByLabelText("Google Sheets link"), "https://example.com/not-a-sheet");
    await user.click(within(dialog).getByRole("button", { name: "Open sheet" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("That does not look like a Google Sheets link.");
    expect(reportCalls.grid).toEqual([]);

    setMockSheetGrid({ grid: null, error: "no_access" });
    await user.clear(within(dialog).getByLabelText("Google Sheets link"));
    await user.type(within(dialog).getByLabelText("Google Sheets link"), LINK);
    await user.click(within(dialog).getByRole("button", { name: "Open sheet" }));
    expect(await within(dialog).findByText(REPORT_ERROR_TEXT.no_access)).toBeInTheDocument();

    setMockSheetGrid(null);
    await user.click(within(dialog).getByRole("button", { name: "Open sheet" }));
    await user.click(await within(dialog).findByRole("button", { name: "A1: Month" }));
    setMockPreview({ data: null, error: "not_a_number" });
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    expect(await within(dialog).findByText(REPORT_ERROR_TEXT.not_a_number)).toBeInTheDocument();
  });

  it("will not move on without a source's data, or save without a name", async () => {
    const user = userEvent.setup();
    renderDashboard();
    await card("Sample open pipeline");
    await user.click(screen.getByRole("button", { name: "Create" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Open a sheet and pick the cells to read.");
    await user.type(within(dialog).getByLabelText("Google Sheets link"), LINK);
    await user.click(within(dialog).getByRole("button", { name: "Open sheet" }));
    await user.click(await within(dialog).findByRole("button", { name: "B8: $482,000" }));
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    await within(dialog).findByText("482,000");
    await user.click(within(dialog).getByRole("button", { name: "Add to dashboard" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Give the component a name.");
    expect(seeded()).toHaveLength(3);
  });
});

describe("Create from QuickBooks", () => {
  const qbo = { ...KINGDOM.connections.find((c) => c.provider === "quickbooks")!, status: "connected" as const, external_account_name: "Sample books" };

  it("picks a figure, a period and a breakdown from fixed lists, and never free text", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    renderWithHub(<ReportBuilder companyId={kingdom} connections={[qbo]} component={null} saving={false} saveError="" onSave={onSave} onClose={() => {}} />, kingdomAdmin);
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("radio", { name: /Line chart/ }));
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    expect(within(dialog).getByRole("radio", { name: /QuickBooks Online/ })).toBeChecked();
    await user.click(within(dialog).getByRole("button", { name: "Next" }));

    expect(within(dialog).queryByRole("textbox")).not.toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText("Figure"), "Net income");
    await user.selectOptions(within(dialog).getByLabelText("Period"), "Last 12 months");
    // Net income has no accounts under it, so a chart of it is month by month.
    expect(within(dialog).queryByLabelText("Broken down")).not.toBeInTheDocument();
    expect(within(dialog).getByText("Month by month")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Next" }));

    expect(await within(dialog).findByLabelText("Name")).toHaveValue("Net income");
    expect(within(dialog).getByLabelText("Show values as")).toHaveValue("currency");
    await user.click(within(dialog).getByRole("button", { name: "Add to dashboard" }));
    expect(onSave).toHaveBeenCalledWith({
      title: "Net income",
      viz_type: "line",
      provider: "quickbooks",
      connection_id: qbo.id,
      source_ref: { metric: "net_income", period: "last_12_months", breakdown: "by_month" },
      options: { format: "currency" },
    });
    expect(reportCalls.preview.at(-1)).toMatchObject({ provider: "quickbooks", connection_id: qbo.id });
  });

  it("offers a breakdown by account where the figure has accounts", async () => {
    const user = userEvent.setup();
    renderWithHub(<ReportBuilder companyId={kingdom} connections={[qbo]} component={null} saving={false} saveError="" onSave={() => {}} onClose={() => {}} />, kingdomAdmin);
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("radio", { name: /Pie chart/ }));
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    expect(within(within(dialog).getByLabelText("Broken down")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Month by month", "By account"]);
  });
});

describe("Create from monday.com", () => {
  // No fixture company is connected to monday.com, so the connection is made up here from one that exists.
  const monday = { ...KINGDOM.connections.find((c) => c.provider === "quickbooks")!, id: "sample-monday-connection", provider: "monday" as const, status: "connected" as const, external_account_name: "Sample account" };
  const open = async (viz: RegExp) => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    renderWithHub(<ReportBuilder companyId={kingdom} connections={[monday]} component={null} saving={false} saveError="" onSave={onSave} onClose={() => {}} />, kingdomAdmin);
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("radio", { name: viz }));
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    expect(within(dialog).getByRole("radio", { name: /Monday\.com/ })).toBeChecked();
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    return { user, onSave, dialog };
  };

  it("totals one column of a board, chosen from lists read from the board and never free text", async () => {
    const { user, onSave, dialog } = await open(/Single number/);
    const boardSelect = await within(dialog).findByLabelText("Board");
    expect(within(dialog).queryByRole("textbox")).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Choose a board.");
    await user.selectOptions(boardSelect, "Sample sales board (Sample workspace)");
    // Only columns that hold a number can be added up.
    const column = await within(dialog).findByLabelText("Column");
    expect(within(column).getAllByRole("option").map((o) => o.textContent)).toEqual(["Choose a column", "Sample value", "Sample margin"]);
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Choose the column to read, or count the board's items instead.");
    await user.selectOptions(column, "Sample value");
    await user.selectOptions(within(dialog).getByLabelText("Items from"), "Sample won");
    await user.click(within(dialog).getByRole("button", { name: "Next" }));

    expect(await within(dialog).findByLabelText("Name")).toHaveValue("Total of Sample value");
    await user.click(within(dialog).getByRole("button", { name: "Add to dashboard" }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Total of Sample value",
        viz_type: "number",
        provider: "monday",
        connection_id: monday.id,
        source_ref: { board_id: "1000000001", combine: "sum", column_id: "sample_value", group_id: "sample_won", split: "none", split_column_id: null },
      }),
    );
    expect(reportCalls.boards).toEqual([monday.id]);
    expect(reportCalls.board).toEqual(["1000000001"]);
    expect(reportCalls.preview.at(-1)).toMatchObject({ provider: "monday", connection_id: monday.id });
  });

  it("draws a chart with one bar for each group, or for each value of a status, dropdown or people column", async () => {
    const { user, onSave, dialog } = await open(/Bar chart/);
    await user.selectOptions(await within(dialog).findByLabelText("Board"), "Sample jobs board");
    await user.selectOptions(await within(dialog).findByLabelText("Figure"), "Number of items");
    // A count reads no column.
    expect(within(dialog).queryByLabelText("Column")).not.toBeInTheDocument();
    const split = within(dialog).getByLabelText("One bar for each");
    expect(within(split).getAllByRole("option").map((o) => o.textContent)).toEqual(["Group", "Sample stage", "Sample owner"]);
    // By group reads the whole board, so there is no group to narrow to.
    expect(within(dialog).queryByLabelText("Items from")).not.toBeInTheDocument();
    await user.selectOptions(split, "Sample stage");
    expect(within(dialog).getByLabelText("Items from")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    expect(await within(dialog).findByLabelText("Name")).toHaveValue("Items on Sample jobs board");
    await user.click(within(dialog).getByRole("button", { name: "Add to dashboard" }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ viz_type: "bar", provider: "monday", source_ref: { board_id: "1000000002", combine: "count", column_id: null, group_id: null, split: "column", split_column_id: "sample_stage" } }),
    );
  });

  it("says plainly when the boards, or one board, cannot be read", async () => {
    setMockMondayBoards({ boards: null, error: "sign_in_expired" });
    const first = await open(/Single number/);
    expect(await within(first.dialog).findByText(REPORT_ERROR_TEXT.sign_in_expired)).toBeInTheDocument();
    expect(within(first.dialog).queryByLabelText("Board")).not.toBeInTheDocument();
    await first.user.click(within(first.dialog).getByRole("button", { name: "Next" }));
    expect(within(first.dialog).getByText("Choose a board.")).toBeInTheDocument();
    expect(within(first.dialog).queryByLabelText("Name")).not.toBeInTheDocument();
  });

  it("says plainly when the chosen board has gone", async () => {
    setMockMondayBoard({ board: null, error: "board_not_found" });
    const { user, dialog } = await open(/Single number/);
    await user.selectOptions(await within(dialog).findByLabelText("Board"), "Sample jobs board");
    expect(await within(dialog).findByText(REPORT_ERROR_TEXT.board_not_found)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText("Figure")).not.toBeInTheDocument();
  });
});

describe("changing what is there", () => {
  it("moves a component and saves the new order", async () => {
    const user = userEvent.setup();
    renderDashboard();
    await card("Sample open pipeline");
    expect(screen.getByRole("button", { name: "Move Sample open pipeline earlier" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Move Sample open pipeline later" }));
    expect(titles()).toEqual(["Sample revenue by month", "Sample open pipeline", "Sample margin"]);
    await waitFor(() => expect(seeded().map((c) => c.title)).toEqual(["Sample revenue by month", "Sample open pipeline", "Sample margin"]));
    expect(seeded().map((c) => c.position)).toEqual([0, 1, 2]);
    expect(screen.getByRole("button", { name: "Reorder Sample open pipeline" })).toBeInTheDocument();
  });

  it("edits a component, opening on its data with its sheet already read", async () => {
    const user = userEvent.setup();
    renderDashboard();
    await card("Sample open pipeline");
    await user.click(screen.getByRole("button", { name: "Edit Sample open pipeline" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Sample open pipeline" });
    expect(await within(dialog).findByLabelText("Values")).toHaveValue("B8");
    expect(await within(dialog).findByRole("button", { name: "B8: $482,000" })).toHaveAttribute("aria-pressed", "true");
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    const name = await within(dialog).findByLabelText("Name");
    await user.clear(name);
    await user.type(name, "Sample pipeline, renamed");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await card("Sample pipeline, renamed")).toBeInTheDocument();
    expect(seeded()[0]).toMatchObject({ title: "Sample pipeline, renamed", source_ref: { values_range: "B8" }, position: 0 });
  });

  it("deletes a component after asking", async () => {
    const user = userEvent.setup();
    renderDashboard();
    await card("Sample margin");
    await user.click(screen.getByRole("button", { name: "Delete Sample margin" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Nothing in the source it reads is changed.");
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(titles()).toEqual(["Sample open pipeline", "Sample revenue by month"]));
    expect(seeded()).toHaveLength(2);
  });
});
