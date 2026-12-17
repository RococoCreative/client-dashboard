// The views under the Sales & Finance dashboard, against the mocked data layer: each link the
// company keeps for the section is a card; a card on a trusted host opens the page over the hub in
// a frame that carries no referrer, and any other card opens in its own tab with nothing framed.
// Nothing loads from outside until a card is opened. An admin adds a view by pasting a link,
// changes it, reorders and deletes it, and an open view is named in the address.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("../services/supabase.ts", () => import("../test/mocks/supabase.ts"));
vi.mock("../services/externalLinks.ts", () => import("../test/mocks/externalLinks.ts"));

import ViewCards from "../components/links/ViewCards.tsx";
import { KINGDOM, makeHub } from "../test/fixtures.ts";
import { listExternalLinks } from "../test/mocks/externalLinks.ts";
import { renderWithHub } from "../test/renderWithHub.tsx";

const kingdomAdmin = makeHub("admin", KINGDOM.company);
const kingdom = KINGDOM.company.id;
const SHEET = "https://docs.google.com/spreadsheets/d/sample-spreadsheet-id-0003/edit#gid=7";
const names = () => within(screen.getByRole("list", { name: "Views" })).getAllByRole("listitem").map((li) => li.querySelector("a, button")?.getAttribute("aria-label"));

function renderViews(options: { canManage?: boolean; path?: string } = {}) {
  return renderWithHub(<ViewCards companyId={kingdom} navGroup="sales_finance" canManage={options.canManage ?? true} />, kingdomAdmin, { path: options.path ?? "/" });
}

async function addView(user: ReturnType<typeof userEvent.setup>, name: string, link: string) {
  await user.click(await screen.findByRole("button", { name: "Add view" }));
  const dialog = await screen.findByRole("dialog", { name: "Add a view" });
  await user.type(within(dialog).getByLabelText("Name"), name);
  await user.type(within(dialog).getByLabelText("Link"), link);
  return dialog;
}

describe("views", () => {
  it("shows a link that cannot be framed as a card that opens in its own tab", async () => {
    const { container } = renderViews();
    const card = await screen.findByRole("link", { name: "Sample sales board, opens in a new tab" });
    expect(card).toHaveAttribute("href", "https://example.com/monday/sample-sales-board");
    expect(card).toHaveAttribute("target", "_blank");
    expect(within(card).getByText("Monday")).toBeInTheDocument();
    expect(container.querySelector("iframe")).toBeNull();
  });

  it("hides the controls from someone who does not manage links", async () => {
    renderViews({ canManage: false });
    await screen.findByRole("link", { name: "Sample sales board, opens in a new tab" });
    expect(screen.queryByRole("button", { name: "Add view" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete Sample sales board" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit Sample sales board" })).not.toBeInTheDocument();
  });

  it("refuses a view with no name or a link that is not https", async () => {
    const user = userEvent.setup();
    renderViews();
    await user.click(await screen.findByRole("button", { name: "Add view" }));
    const dialog = await screen.findByRole("dialog", { name: "Add a view" });
    await user.click(within(dialog).getByRole("button", { name: "Add view" }));
    expect(within(dialog).getByText("The view needs a name.")).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("Name"), "Sample");
    await user.type(within(dialog).getByLabelText("Link"), "http://example.com/sample");
    await user.click(within(dialog).getByRole("button", { name: "Add view" }));
    expect(within(dialog).getByText("Paste the full link, starting with https://.")).toBeInTheDocument();
    expect((await listExternalLinks(kingdom, { navGroup: "sales_finance" })).map((l) => l.label)).toEqual(["Sample sales board"]);
  });

  it("adds a spreadsheet from its pasted link and opens it over the hub", async () => {
    const user = userEvent.setup();
    const { container } = renderViews();
    const dialog = await addView(user, "Sample pipeline sheet", SHEET);
    expect(within(dialog).getByText("Google Sheets. This page can open inside the hub.")).toBeInTheDocument();
    expect(within(dialog).getByRole("checkbox", { name: "Open inside the hub" })).toBeChecked();
    await user.type(within(dialog).getByLabelText("What it shows"), "Open deals by stage");
    await user.click(within(dialog).getByRole("button", { name: "Add view" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const saved = (await listExternalLinks(kingdom, { navGroup: "sales_finance" })).find((l) => l.label === "Sample pipeline sheet")!;
    expect(saved).toMatchObject({
      url: SHEET,
      provider: "google_sheets",
      embed_url: "https://docs.google.com/spreadsheets/d/sample-spreadsheet-id-0003/preview#gid=7",
      embed_is_public: true,
      audience: "admins",
      destination_note: "Open deals by stage",
      sort_order: 2,
    });

    // Nothing is framed until the card is chosen.
    expect(container.querySelector("iframe")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Sample pipeline sheet, opens here" }));
    const lightbox = await screen.findByRole("dialog", { name: "Sample pipeline sheet" });
    const frame = lightbox.querySelector("iframe")!;
    expect(frame).toHaveAttribute("src", "https://docs.google.com/spreadsheets/d/sample-spreadsheet-id-0003/preview#gid=7");
    expect(frame).toHaveAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-forms");
    expect(frame).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(within(lightbox).getByRole("link", { name: "Sample pipeline sheet, opens in a new tab" })).toHaveAttribute("href", SHEET);
    await user.click(within(lightbox).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(container.ownerDocument.querySelector("iframe")).toBeNull());
  });

  it("opens the view named in the address, and nothing for an id it does not hold", async () => {
    const saved = (await listExternalLinks(kingdom, { navGroup: "sales_finance" })).find((l) => l.label === "Sample pipeline sheet")!;
    const first = renderViews({ path: `/?view=${saved.id}` });
    expect(await screen.findByRole("dialog", { name: "Sample pipeline sheet" })).toBeInTheDocument();
    first.unmount();
    renderViews({ path: "/?view=someone-elses-view" });
    await screen.findByRole("list", { name: "Views" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("keeps a view in its own tab when the admin turns the frame off", async () => {
    const user = userEvent.setup();
    renderViews();
    await user.click(await screen.findByRole("button", { name: "Edit Sample pipeline sheet" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit view" });
    await user.click(within(dialog).getByRole("checkbox", { name: "Open inside the hub" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("link", { name: "Sample pipeline sheet, opens in a new tab" })).toHaveAttribute("href", SHEET);
    expect(screen.queryByRole("button", { name: "Sample pipeline sheet, opens here" })).not.toBeInTheDocument();
  });

  it("reorders with the arrows and saves the new places", async () => {
    const user = userEvent.setup();
    renderViews();
    await screen.findByRole("list", { name: "Views" });
    expect(names()).toEqual(["Sample sales board, opens in a new tab", "Sample pipeline sheet, opens in a new tab"]);
    expect(screen.getByRole("button", { name: "Move Sample sales board earlier" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Move Sample pipeline sheet earlier" }));
    await waitFor(() => expect(names()).toEqual(["Sample pipeline sheet, opens in a new tab", "Sample sales board, opens in a new tab"]));
    expect(screen.getByText("Sample pipeline sheet moved to place 1 of 2.")).toBeInTheDocument();
    await waitFor(async () => expect((await listExternalLinks(kingdom, { navGroup: "sales_finance" })).map((l) => [l.label, l.sort_order])).toEqual([["Sample pipeline sheet", 1], ["Sample sales board", 2]]));
  });

  it("deletes a view after asking", async () => {
    const user = userEvent.setup();
    renderViews();
    await user.click(await screen.findByRole("button", { name: "Delete Sample pipeline sheet" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete Sample pipeline sheet?" });
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText("Sample pipeline sheet")).not.toBeInTheDocument());
    expect((await listExternalLinks(kingdom, { navGroup: "sales_finance" })).map((l) => l.label)).toEqual(["Sample sales board"]);
  });
});
