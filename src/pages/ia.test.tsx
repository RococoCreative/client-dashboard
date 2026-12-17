// The information architecture: the Goals, Settings and Resources hubs (one page each, a route per
// tab), the Where the work lives card on Home, the header links from Monthly GSRs and Reviews, and
// the empty states that say who sets a thing and where. Rendered against the mocked data layer the
// way pages.test.tsx renders every page; the redirects from old addresses are proven through the
// real router in App.rococo.test.tsx.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("../services/supabase.ts", () => import("../test/mocks/supabase.ts"));
vi.mock("../services/auth.ts", () => import("../test/mocks/auth.ts"));
vi.mock("../services/profiles.ts", () => import("../test/mocks/profiles.ts"));
vi.mock("../services/companies.ts", () => import("../test/mocks/companies.ts"));
vi.mock("../services/invitations.ts", () => import("../test/mocks/invitations.ts"));
vi.mock("../services/gsr.ts", () => import("../test/mocks/gsr.ts"));
vi.mock("../services/sops.ts", () => import("../test/mocks/sops.ts"));
vi.mock("../services/sopCategories.ts", () => import("../test/mocks/sopCategories.ts"));
vi.mock("../services/sopSignoffs.ts", () => import("../test/mocks/sopSignoffs.ts"));
vi.mock("../services/resources.ts", () => import("../test/mocks/resources.ts"));
vi.mock("../services/storage.ts", () => import("../test/mocks/storage.ts"));
vi.mock("../services/financials.ts", () => import("../test/mocks/financials.ts"));
vi.mock("../services/marketing.ts", () => import("../test/mocks/marketing.ts"));
vi.mock("../services/employees.ts", () => import("../test/mocks/employees.ts"));
vi.mock("../services/deliverables.ts", () => import("../test/mocks/deliverables.ts"));
vi.mock("../services/jobRoles.ts", () => import("../test/mocks/jobRoles.ts"));
vi.mock("../services/connections.ts", () => import("../test/mocks/connections.ts"));
vi.mock("../services/audit.ts", () => import("../test/mocks/audit.ts"));
vi.mock("../services/projects.ts", () => import("../test/mocks/projects.ts"));
vi.mock("../services/wins.ts", () => import("../test/mocks/wins.ts"));
vi.mock("../services/sync.ts", () => import("../test/mocks/sync.ts"));
vi.mock("../services/reports.ts", () => import("../test/mocks/reports.ts"));
vi.mock("../services/externalLinks.ts", () => import("../test/mocks/externalLinks.ts"));
vi.mock("../services/connectorRequests.ts", () => import("../test/mocks/connectorRequests.ts"));
vi.mock("../services/focusTopics.ts", () => import("../test/mocks/focusTopics.ts"));
vi.mock("../services/scorecards.ts", () => import("../test/mocks/scorecards.ts"));
vi.mock("../services/divisions.ts", () => import("../test/mocks/divisions.ts"));
vi.mock("../services/projectAssignments.ts", () => import("../test/mocks/projectAssignments.ts"));
vi.mock("../services/reviewProjectNotes.ts", () => import("../test/mocks/reviewProjectNotes.ts"));
vi.mock("../services/tasks.ts", () => import("../test/mocks/tasks.ts"));
vi.mock("../services/capabilities.ts", () => import("../test/mocks/capabilities.ts"));

import { renderWithHub } from "../test/renderWithHub.tsx";
import { KINGDOM, KLASIK, RBA, makeHub } from "../test/fixtures.ts";
import { listJobRoleGoals } from "../services/jobRoles.ts";
import DashboardPage from "./DashboardPage.tsx";
import CyclesPage from "./gsr/CyclesPage.tsx";
import GoalsPage from "./gsr/GoalsPage.tsx";
import ScorecardsPage from "./gsr/ScorecardsPage.tsx";
import PersonPage from "./people/PersonPage.tsx";
import ResourcesPage from "./resources/ResourcesPage.tsx";
import ReviewsSetupPage from "./gsr/ReviewsSetupPage.tsx";
import SettingsPage from "./settings/SettingsPage.tsx";
import { GOALS_TABS } from "./gsr/goalsTabs.ts";
import { SETTINGS_TABS } from "./settings/settingsTabs.ts";
import RolesPage from "./people/RolesPage.tsx";

const admin = makeHub("admin");
const rbaAdmin = makeHub("admin", RBA.company);
const kingdomAdmin = makeHub("admin", KINGDOM.company);
const klasikWithLinks = makeHub("admin", { ...KLASIK.company, modules: ["external_links"] });
const klasikEmployeeWithLinks = makeHub("employee", { ...KLASIK.company, modules: ["external_links"] });

function tabsOf(name: string) {
  const nav = screen.getByRole("navigation", { name });
  return {
    labels: within(nav).getAllByRole("link").map((link) => link.textContent),
    current: within(nav).getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page").map((link) => link.textContent),
    hrefs: within(nav).getAllByRole("link").map((link) => link.getAttribute("href")),
  };
}

describe("Goals hub", () => {
  it("has a route per tab, in the order Company, People", () => {
    expect(GOALS_TABS.map((t) => [t.label, t.to])).toEqual([
      ["Company", "/goals/company"],
      ["People", "/goals/people"],
    ]);
  });

  it("opens Company on its route with the year's company goals", async () => {
    renderWithHub(<GoalsPage tab="company" />, admin, { path: "/goals/company", pattern: "/goals/company" });
    expect(screen.getByRole("heading", { level: 1, name: "Goals" })).toBeInTheDocument();
    expect(tabsOf("Goals")).toEqual({
      labels: ["Company", "People"],
      current: ["Company"],
      hrefs: ["/goals/company", "/goals/people"],
    });
    expect(await screen.findByRole("heading", { name: "Company goals 2026" })).toBeInTheDocument();
    expect(await screen.findByText("Gross margin")).toBeInTheDocument();
  });

  it("edits each job role's goals on People, Roles, the ones Add role goals files into a month", async () => {
    const user = userEvent.setup();
    renderWithHub(<RolesPage />, admin, { path: "/people/roles", pattern: "/people/roles/:roleId?" });
    expect(tabsOf("People").current).toEqual(["Roles"]);
    const role = KLASIK.jobRoles[0];
    expect(await screen.findByRole("heading", { level: 2, name: role.name })).toBeInTheDocument();
    const card = screen.getByRole("heading", { name: "Role goals" }).closest("section") as HTMLElement;
    await user.click(within(card).getByRole("button", { name: "Edit role goal Walk every active site once a week" }));
    expect(within(card).getByLabelText("Role goal Walk every active site once a week")).toHaveValue("Walk every active site once a week");
    await user.click(within(card).getByRole("button", { name: "Done" }));

    await user.click(within(card).getByRole("button", { name: /Add role goal/ }));
    await user.type(within(card).getByLabelText(`Add a goal for ${role.name}`), "Close every punch list in five days");
    await user.click(within(card).getByRole("button", { name: /Add role goal/ }));
    expect(await within(card).findByText("Close every punch list in five days")).toBeInTheDocument();
    expect((await listJobRoleGoals(KLASIK.company.id, role.id)).map((g) => g.title)).toContain("Close every punch list in five days");

    await user.click(within(card).getByRole("button", { name: "Edit role goal Close every punch list in five days" }));
    await user.click(within(card).getByRole("button", { name: "Remove role goal Close every punch list in five days" }));
    await waitFor(() => expect(within(card).queryByText("Close every punch list in five days")).not.toBeInTheDocument());
  });

  it("says a role with no goals yet what goes there", async () => {
    renderWithHub(<RolesPage />, rbaAdmin, { path: "/people/roles/rba-role-pm", pattern: "/people/roles/:roleId?" });
    await screen.findByRole("heading", { level: 2, name: "Project Manager" });
    const card = screen.getByRole("heading", { name: "Role goals" }).closest("section") as HTMLElement;
    expect(within(card).getByText(/No role goals yet\. Add the goals everyone in Project Manager works on every month/)).toBeInTheDocument();
    const list = screen.getByRole("region", { name: "Job roles" });
    expect(within(list).getByRole("link", { name: /Project Manager/ })).toHaveTextContent("1 person");
  });

  it("tells a company with no job roles so on People, Roles", async () => {
    const empty = makeHub("admin", { ...KLASIK.company, id: "co-without-roles" });
    renderWithHub(<RolesPage />, empty, { path: "/people/roles", pattern: "/people/roles/:roleId?" });
    expect(await screen.findByText(/No job roles yet\. Add one, then put people in it/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add role" })).toBeInTheDocument();
  });

  it("lists each person's goals for the year on People", async () => {
    renderWithHub(<GoalsPage tab="people" />, admin, { path: "/goals/people", pattern: "/goals/people" });
    expect(tabsOf("Goals").current).toEqual(["People"]);
    expect(await screen.findByRole("heading", { name: "People's goals" })).toBeInTheDocument();
    expect(await screen.findByText("Get the OSHA 30 certification")).toBeInTheDocument();
  });
});

describe("Settings hub", () => {
  it("has a route per tab, in the order Company, Connections, Activity", () => {
    expect(SETTINGS_TABS.map((t) => [t.label, t.to])).toEqual([
      ["Company", "/settings/company"],
      ["Connections", "/settings/connections"],
      ["Activity", "/settings/activity"],
    ]);
  });

  it("keeps the company's name, logo, theme and sign-in domains on Company", async () => {
    renderWithHub(<SettingsPage tab="company" />, admin, { path: "/settings/company", pattern: "/settings/company" });
    expect(tabsOf("Settings").current).toEqual(["Company"]);
    expect(await screen.findByRole("button", { name: "Edit" })).toBeInTheDocument();
    // The Company card reads the name as the value under its Name label.
    expect(screen.getByText("Name", { selector: "dt" }).nextElementSibling).toHaveTextContent("Klasik Construction");
    expect(screen.getByRole("heading", { name: "Theme and sign-in" })).toBeInTheDocument();
    expect(await screen.findByText("beklasik.com")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Job roles" })).not.toBeInTheDocument();
  });

  it("keeps job roles and their scorecard metrics on People, Roles", async () => {
    renderWithHub(<RolesPage />, rbaAdmin, { path: "/people/roles/rba-role-pm", pattern: "/people/roles/:roleId?" });
    expect(tabsOf("People").current).toEqual(["Roles"]);
    expect(await screen.findByRole("region", { name: "Job roles" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { level: 2, name: "Project Manager" })).toBeInTheDocument();
    const metrics = screen.getByRole("heading", { name: "Scorecard metrics" }).closest("section") as HTMLElement;
    expect(await within(metrics).findByText("Optimization rate")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Role goals" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Pillars and weights" })).not.toBeInTheDocument();
  });

  it("keeps pillars, the Monthly GSRs rule and deliverable categories on Reviews, Setup", async () => {
    renderWithHub(<ReviewsSetupPage />, admin, { path: "/reviews/setup", pattern: "/reviews/setup" });
    expect(tabsOf("Reviews").current).toEqual(["Setup"]);
    expect(await screen.findByRole("heading", { name: "Pillars and weights" })).toBeInTheDocument();
    expect(await screen.findByText("Weights total 100%")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Deliverable categories" })).toBeInTheDocument();
    // The focus topics live on GSRs, Setup; Reviews does not carry the calendar.
    expect(screen.queryByRole("heading", { name: "Focus topic calendar" })).not.toBeInTheDocument();
  });

  it("keeps connections and data sources on Connections, with Monday's links on its own card", async () => {
    renderWithHub(<SettingsPage tab="connections" />, kingdomAdmin, { path: "/settings/connections", pattern: "/settings/connections" });
    expect(tabsOf("Settings").current).toEqual(["Connections"]);
    expect(await screen.findByRole("heading", { name: "Connections" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Data sources" })).toBeInTheDocument();
    const monday = await screen.findByRole("article", { name: "Monday.com" });
    expect(within(monday).getByText("Linked")).toBeInTheDocument();
    // The old pointer to Resources is gone; the links themselves are still kept there.
    expect(screen.queryByRole("link", { name: "Open Links" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Links to outside tools" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Label for Sample sales board")).not.toBeInTheDocument();
  });

  it("shows Monday as not on for a company without the module", async () => {
    renderWithHub(<SettingsPage tab="connections" />, admin, { path: "/settings/connections", pattern: "/settings/connections" });
    const monday = await screen.findByRole("article", { name: "Monday.com" });
    expect(within(monday).getByText("Not on for this company")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open Links" })).not.toBeInTheDocument();
  });
});

describe("Resources hub", () => {
  it("opens the SOP library on SOPs, with no Links tab for a company without the module", async () => {
    renderWithHub(<ResourcesPage tab="sops" />, admin, { path: "/resources/sops", pattern: "/resources/sops" });
    // Setup, where the library's categories are kept, is an admin's tab (0053).
    expect(tabsOf("Resources")).toEqual({ labels: ["SOPs", "Files & media", "Setup"], current: ["SOPs"], hrefs: ["/resources/sops", "/resources/files", "/resources/setup"] });
    expect(await screen.findByRole("heading", { name: "SOP library" })).toBeInTheDocument();
    expect(await screen.findByText("Jobsite safety walk")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /New SOP/ })).toHaveAttribute("href", "/sops/new");
  });

  it("opens the files and media library on Files & media", async () => {
    renderWithHub(<ResourcesPage tab="files" />, admin, { path: "/resources/files", pattern: "/resources/files" });
    expect(tabsOf("Resources").current).toEqual(["Files & media"]);
    expect(await screen.findByRole("heading", { name: "Files & media" })).toBeInTheDocument();
    expect(await screen.findByText("Change order template")).toBeInTheDocument();
  });

  it("adds the Links tab once the company carries the module", async () => {
    renderWithHub(<ResourcesPage tab="links" />, klasikWithLinks, { path: "/resources/links", pattern: "/resources/links" });
    expect(tabsOf("Resources")).toEqual({
      labels: ["SOPs", "Files & media", "Links", "Setup"],
      current: ["Links"],
      hrefs: ["/resources/sops", "/resources/files", "/resources/links", "/resources/setup"],
    });
    // An admin manages the links here; Klasik has none yet.
    expect(await screen.findByRole("heading", { name: "Links to outside tools" })).toBeInTheDocument();
    expect(await screen.findByText(/No links yet\. Add the programs the team works in below/)).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "Add a link" })).toBeInTheDocument();
  });

  it("tells an employee who adds links when there are none", async () => {
    renderWithHub(<ResourcesPage tab="links" />, klasikEmployeeWithLinks, { path: "/resources/links", pattern: "/resources/links" });
    expect(await screen.findByRole("heading", { name: "No links yet" })).toBeInTheDocument();
    expect(screen.getByText(/Your admins add links to the programs the team works in/)).toBeInTheDocument();
  });
});

describe("Where the work lives on Home", () => {
  // With no links yet the card steps aside for one line at the end of the page (home-audience.test
  // pins where); the line still tells an admin where links are added.
  it("tells an admin of any company with the module where links are added", async () => {
    renderWithHub(<DashboardPage />, klasikWithLinks);
    const line = await screen.findByText(/No links yet\. Add the programs the team works in/);
    expect(within(line).getByRole("link", { name: "Resources, Links" })).toHaveAttribute("href", "/resources/links");
  });

  it("tells an employee too", async () => {
    renderWithHub(<DashboardPage />, klasikEmployeeWithLinks);
    expect(await screen.findByText(/Your admins add the programs the team works in/)).toBeInTheDocument();
  });

  it("is not there without the module", async () => {
    renderWithHub(<DashboardPage />, admin);
    expect(await screen.findByText("Closed sales")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Where the work lives" })).not.toBeInTheDocument();
    expect(screen.queryByText(/No links yet/)).not.toBeInTheDocument();
  });
});

describe("header links from GSRs and Reviews", () => {
  it("links GSRs to its own Setup tab and Reviews > Setup", async () => {
    renderWithHub(<CyclesPage section="gsr" />, admin);
    expect(await screen.findByRole("link", { name: "Setup" })).toHaveAttribute("href", "/gsr/setup");
    expect(screen.getByRole("link", { name: /Review settings/ })).toHaveAttribute("href", "/reviews/setup");
  });

  it("links Reviews to Goals > Company and its own Setup tab", async () => {
    renderWithHub(<CyclesPage section="reviews" />, admin);
    expect(await screen.findByRole("link", { name: /Company goals/ })).toHaveAttribute("href", "/goals/company");
    expect(screen.getByRole("link", { name: "Setup" })).toHaveAttribute("href", "/reviews/setup");
  });
});

describe("person page", () => {
  // Each tab holds its own sections, in this order. Headings found by name; projects by their count.
  const holds: Array<[string, string, Array<string | RegExp>]> = [
    ["Overview", "", ["Details", "This month's GSR", "Tasks"]],
    ["GSR and goals", "gsr", ["This month's GSR", "This year, next year and the BHAG"]],
    ["Scorecard", "scorecard", [/^On \d+ projects?$|^Projects$/, "Personal KPIs", "Financial figures"]],
    ["Reviews", "reviews", ["Deliverables", "Review history"]],
    ["Setup", "setup", ["Details", "Role and divisions", "Account", "Compensation"]],
  ];

  it("reads as tabs: Overview, GSR and goals, Scorecard, Tasks, Reviews, Setup", async () => {
    const noor = RBA.profiles.find((p) => p.id === "rba-user-3")!;
    renderWithHub(<PersonPage />, rbaAdmin, { path: `/people/${noor.id}`, pattern: "/people/:profileId/:tab?" });
    expect(await screen.findByRole("heading", { name: "Noor Haddad" })).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Person" });
    expect(within(nav).getAllByRole("link").map((l) => l.textContent)).toEqual(["Overview", "GSR and goals", "Scorecard", "Tasks", "Reviews", "Setup"]);
  });

  it.each(holds)("holds its sections in order on %s", async (_label, tab, order) => {
    const noor = RBA.profiles.find((p) => p.id === "rba-user-3")!;
    renderWithHub(<PersonPage />, rbaAdmin, { path: `/people/${noor.id}${tab ? `/${tab}` : ""}`, pattern: "/people/:profileId/:tab?" });
    expect(await screen.findByRole("heading", { name: "Noor Haddad" })).toBeInTheDocument();
    const at = (name: string | RegExp) => screen.getAllByRole("heading").map((h) => h.textContent ?? "").findIndex((h) => (typeof name === "string" ? h === name : name.test(h)));
    await waitFor(() => order.forEach((name) => expect(at(name)).toBeGreaterThan(-1)));
    order.slice(1).forEach((name, i) => expect(at(order[i])).toBeLessThan(at(name)));
    if (tab === "reviews") {
      const history = screen.getByRole("heading", { name: "Review history" }).closest("section") as HTMLElement;
      expect(within(history).getByRole("link", { name: "Review cycles" })).toHaveAttribute("href", "/reviews");
    }
  });
});

describe("empty states point to where a thing is set", () => {
  it("sends the Scorecards report to People > Roles when no role has metrics", async () => {
    renderWithHub(<ScorecardsPage />, admin, { path: "/scorecards", pattern: "/scorecards" });
    expect(await screen.findByRole("heading", { name: "No scorecard metrics yet" })).toBeInTheDocument();
    expect(screen.getByText(/An admin adds the metrics each job role is scored on in People, Roles/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open People, Roles" })).toHaveAttribute("href", "/people/roles");
  });
});
