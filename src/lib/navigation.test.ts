// Pins the sidebar registry. Every company reads the same sections (Home, Sales & Finance,
// Production, People, Resources, then My GSR and Settings at the bottom) and a module adds or hides
// whole items, so the sidebar for each audience is written out here in full: an admin and an
// employee of a company with no modules, of one with every module, a Rococo admin inside each, and
// a manager.
import { describe, expect, it } from "vitest";
import { BookOpen, Building2, CalendarCheck, ChartColumn, CircleDollarSign, ClipboardCheck, ExternalLink, FolderOpen, Gauge, HardHat, History, KeyRound, LayoutDashboard, LayoutGrid, ListChecks, Megaphone, Settings, ShieldCheck, Target, Trophy, UserRound, Users, type LucideIcon } from "lucide-react";
import type { Company } from "../types/database.ts";
import { KINGDOM, KLASIK, RBA } from "../test/fixtures.ts";
import { NAV_GROUP_ORDER, NAV_ITEMS, PORTFOLIO_NAV, alsoActiveFor, navFor, sectionShortcuts, sidebarListsMyPages, type CanFn, type NavItem, type NavLayout } from "./navigation.ts";

// Every capability held: navFor takes can() from the hub and has no default, so these pass one.
const all: CanFn = () => true;

interface Expected { to: string; label: string; icon: LucideIcon; end?: boolean }
type Sections = Array<[string | null, Expected[]]>;

const HOME: Expected = { to: "/", label: "Home", icon: LayoutDashboard, end: true };
const WINS: Expected = { to: "/wins", label: "Wins", icon: Trophy };
const TASKS: Expected = { to: "/tasks", label: "Tasks", icon: ListChecks };
const REPORTING: Expected = { to: "/sales-finance", label: "Dashboards", icon: ChartColumn, end: true };
const CONTROLS: Expected = { to: "/sales-finance/controls", label: "Controls", icon: ShieldCheck };
const FINANCIALS: Expected = { to: "/financials", label: "Financials", icon: CircleDollarSign };
const MARKETING: Expected = { to: "/marketing", label: "Marketing", icon: Megaphone };
const PROJECTS: Expected = { to: "/production", label: "Projects", icon: HardHat };
const PEOPLE: Expected = { to: "/people", label: "People", icon: Users };
const GOALS: Expected = { to: "/goals", label: "Goals", icon: Target };
const GSRS: Expected = { to: "/gsr", label: "GSRs", icon: CalendarCheck };
const REVIEWS: Expected = { to: "/reviews", label: "Reviews", icon: ClipboardCheck };
const SCORECARDS: Expected = { to: "/scorecards", label: "Scorecards", icon: Gauge };
const MY_GSR: Expected = { to: "/my/gsr", label: "My GSR", icon: CalendarCheck };
const MY_REVIEWS: Expected = { to: "/my/reviews", label: "My Reviews", icon: ClipboardCheck };
const MY_GOALS: Expected = { to: "/my/goals", label: "My Goals", icon: Target };
const SOPS: Expected = { to: "/resources/sops", label: "SOPs", icon: BookOpen };
const FILES: Expected = { to: "/resources/files", label: "Files & media", icon: FolderOpen };
const LINKS: Expected = { to: "/resources/links", label: "Links", icon: ExternalLink };
const MY_GSR_ADMIN: Expected = { to: "/my/gsr", label: "My GSR", icon: UserRound };
const SETTINGS: Expected = { to: "/settings", label: "Settings", icon: Settings };

// A company with no modules on (Klasik in the fixtures).
const PLAIN_ADMIN: Sections = [
  [null, [HOME]],
  ["Sales & Finance", [FINANCIALS, MARKETING]],
  ["People", [PEOPLE, GOALS, GSRS, REVIEWS, SCORECARDS]],
  ["Resources", [SOPS, FILES]],
  [null, [MY_GSR_ADMIN, SETTINGS]],
];
const PLAIN_EMPLOYEE: Sections = [
  [null, [HOME]],
  ["My development", [MY_GSR, MY_REVIEWS, MY_GOALS]],
  ["Resources", [SOPS, FILES]],
];
const PLAIN_ROCOCO: Sections = [...PLAIN_ADMIN.slice(0, 4), [null, [SETTINGS]]];

// A company with every module on (Kingdom in the fixtures).
const FULL_ADMIN: Sections = [
  [null, [HOME, WINS, TASKS]],
  ["Sales & Finance", [REPORTING, CONTROLS, FINANCIALS, MARKETING]],
  ["Production", [PROJECTS]],
  ["People", [PEOPLE, GOALS, GSRS, REVIEWS, SCORECARDS]],
  ["Resources", [SOPS, FILES, LINKS]],
  [null, [MY_GSR_ADMIN, SETTINGS]],
];
const FULL_EMPLOYEE: Sections = [
  [null, [HOME, WINS, TASKS]],
  ["Production", [PROJECTS]],
  ["My development", [MY_GSR, MY_REVIEWS, MY_GOALS]],
  ["Resources", [SOPS, FILES, LINKS]],
];
const FULL_ROCOCO: Sections = [...FULL_ADMIN.slice(0, 5), [null, [SETTINGS]]];

const PORTFOLIO: Expected[] = [
  { to: "/rococo", label: "Portfolio", icon: LayoutGrid, end: true },
  { to: "/rococo/companies", label: "Companies", icon: Building2 },
  { to: "/rococo/people", label: "People", icon: Users },
  { to: "/rococo/permissions", label: "Permissions", icon: KeyRound },
  { to: "/rococo/activity", label: "Activity", icon: History },
];

function shape(items: readonly (Expected | NavItem)[]) {
  return items.map(({ to, label, icon, end }) => ({ to, label, icon, end: Boolean(end) }));
}

function sectionsOf(layout: NavLayout) {
  if (layout.kind !== "grouped") throw new Error("Expected a grouped layout");
  return layout.sections;
}

function read(layout: NavLayout) {
  return sectionsOf(layout).map((s) => [s.heading, shape(s.items)]);
}

function expected(sections: Sections) {
  return sections.map(([heading, items]) => [heading, shape(items)]);
}

const klasik: Company = KLASIK.company;
const rba: Company = RBA.company;
const kingdom: Company = KINGDOM.company;

describe("navFor for a company with no modules", () => {
  it("gives a Klasik admin the sections with the standard items", () => {
    expect(read(navFor(klasik, true, false, true, all))).toEqual(expected(PLAIN_ADMIN));
  });

  it("gives a Klasik employee Home, their own pages and Resources", () => {
    expect(read(navFor(klasik, false, false, false, all))).toEqual(expected(PLAIN_EMPLOYEE));
  });

  it("gives a Rococo admin inside Klasik the admin sidebar without My GSR", () => {
    expect(read(navFor(klasik, true, true, true, all))).toEqual(expected(PLAIN_ROCOCO));
  });

  it("gives RBA the same three sidebars plus Tasks, the one module it has on", () => {
    const withTasks = (sections: Sections): Sections => [[null, [HOME, TASKS]], ...sections.slice(1)];
    expect(read(navFor(rba, true, false, true, all))).toEqual(expected(withTasks(PLAIN_ADMIN)));
    expect(read(navFor(rba, false, false, false, all))).toEqual(expected(withTasks(PLAIN_EMPLOYEE)));
    expect(read(navFor(rba, true, true, true, all))).toEqual(expected(withTasks(PLAIN_ROCOCO)));
  });

  it("ignores an unknown module key entirely", () => {
    const future = { ...klasik, modules: ["future"] };
    expect(read(navFor(future, true, false, true, all))).toEqual(expected(PLAIN_ADMIN));
    expect(read(navFor(future, false, false, false, all))).toEqual(expected(PLAIN_EMPLOYEE));
  });
});

describe("navFor for a company with every module", () => {
  it("gives a Kingdom admin every section", () => {
    expect(read(navFor(kingdom, true, false, true, all))).toEqual(expected(FULL_ADMIN));
  });

  it("gives a Kingdom employee no Sales & Finance", () => {
    expect(read(navFor(kingdom, false, false, false, all))).toEqual(expected(FULL_EMPLOYEE));
  });

  it("drops My GSR for a Rococo admin inside Kingdom", () => {
    expect(read(navFor(kingdom, true, true, true, all))).toEqual(expected(FULL_ROCOCO));
  });
});

describe("each module adds only its own items", () => {
  const without = (sections: Sections, drop: Expected[]) =>
    sections.map(([h, items]): [string | null, Expected[]] => [h, items.filter((i) => !drop.includes(i))]).filter(([, items]) => items.length > 0);

  it.each([
    ["wins", [WINS]],
    ["production", [PROJECTS]],
    ["data_sources", [REPORTING, CONTROLS]],
    ["external_links", [LINKS]],
    ["tasks", [TASKS]],
  ] as const)("%s adds %j and nothing else", (module, items) => {
    const company = { ...klasik, modules: [module] };
    const others = [WINS, TASKS, PROJECTS, REPORTING, CONTROLS, LINKS].filter((i) => !(items as readonly Expected[]).includes(i));
    expect(read(navFor(company, true, false, true, all))).toEqual(expected(without(FULL_ADMIN, others)));
    expect(read(navFor(company, false, false, false, all))).toEqual(expected(without(FULL_EMPLOYEE, others)));
  });

  it("switchboard changes nothing in the sidebar: every company has the sections", () => {
    const company = { ...klasik, modules: ["switchboard"] };
    expect(read(navFor(company, true, false, true, all))).toEqual(expected(PLAIN_ADMIN));
    expect(read(navFor(company, false, false, false, all))).toEqual(expected(PLAIN_EMPLOYEE));
  });
});

describe("the Tasks item", () => {
  const labels = (layout: NavLayout) => sectionsOf(layout).flatMap((s) => s.items.map((i) => i.label));

  it("shows for an admin and an employee of a company with the module, and for neither without it", () => {
    const on = { ...klasik, modules: ["tasks"] };
    expect(labels(navFor(on, true, false, true, all))).toContain("Tasks");
    expect(labels(navFor(on, false, false, false, all))).toContain("Tasks");
    expect(labels(navFor(klasik, true, false, true, all))).not.toContain("Tasks");
    expect(labels(navFor(klasik, false, false, false, all))).not.toContain("Tasks");
  });

  it("sits in the Home group, right after Wins", () => {
    const home = sectionsOf(navFor(kingdom, false, false, false, all))[0];
    expect(home.items.map((i) => i.id)).toEqual(["dashboard", "wins", "tasks"]);
  });
});

describe("navFor for a manager", () => {
  // A manager leads people but is not an admin: People joins their own pages, and nothing an admin
  // alone runs (Goals, GSRs, Reviews, Scorecards, Settings) appears.
  const PLAIN_MANAGER: Sections = [
    [null, [HOME]],
    ["People", [PEOPLE, MY_GSR, MY_REVIEWS, MY_GOALS]],
    ["Resources", [SOPS, FILES]],
  ];

  it("gives a Klasik manager People beside their own pages, under the People heading", () => {
    expect(read(navFor(klasik, false, false, true, all))).toEqual(expected(PLAIN_MANAGER));
  });

  it("gives an RBA manager Tasks as well, and a shortcut to People", () => {
    const layout = navFor(rba, false, false, true, all);
    expect(read(layout)).toEqual(expected([[null, [HOME, TASKS]], ...PLAIN_MANAGER.slice(1)]));
    expect(sectionShortcuts(layout)).toContainEqual({ group: "people_hr", heading: "People", to: "/people" });
  });

  it("leaves an admin's sidebar as it is whether or not lead is passed", () => {
    expect(read(navFor(klasik, true, false, true, all))).toEqual(expected(PLAIN_ADMIN));
    expect(read(navFor(kingdom, true, false, true, all))).toEqual(expected(FULL_ADMIN));
  });

  it("keeps People from an employee", () => {
    expect(read(navFor(kingdom, false, false, false, all))).toEqual(expected(FULL_EMPLOYEE));
  });
});

describe("PORTFOLIO_NAV", () => {
  it("is the portfolio, companies, people and activity", () => {
    expect(shape(PORTFOLIO_NAV)).toEqual(shape(PORTFOLIO));
  });
});

describe("alsoActiveFor", () => {
  const sops = NAV_ITEMS.find((i) => i.id === "sops")!;
  const files = NAV_ITEMS.find((i) => i.id === "files")!;

  it("keeps SOPs marked on an SOP's own pages, and nothing else", () => {
    expect(alsoActiveFor(sops, "/sops/sop-1")).toBe(true);
    expect(alsoActiveFor(sops, "/sops/sop-1/edit")).toBe(true);
    expect(alsoActiveFor(sops, "/sops/new")).toBe(true);
    expect(alsoActiveFor(sops, "/sopsx")).toBe(false);
    expect(alsoActiveFor(files, "/sops/sop-1")).toBe(false);
  });
});

describe("sectionShortcuts", () => {
  it("points at each working section's first page, except Home and the bottom group", () => {
    expect(sectionShortcuts(navFor(kingdom, true, false, true, all))).toEqual([
      { group: "sales_finance", heading: "Sales & Finance", to: "/sales-finance" },
      { group: "production", heading: "Production", to: "/production" },
      { group: "people_hr", heading: "People", to: "/people" },
      { group: "resources", heading: "Resources", to: "/resources/sops" },
    ]);
    expect(sectionShortcuts(navFor(kingdom, false, false, false, all))).toEqual([
      { group: "production", heading: "Production", to: "/production" },
      { group: "people_hr", heading: "My development", to: "/my/gsr" },
      { group: "resources", heading: "Resources", to: "/resources/sops" },
    ]);
  });

  it("is empty for the flat portfolio layout", () => {
    expect(sectionShortcuts({ kind: "flat", items: [...PORTFOLIO_NAV] })).toEqual([]);
  });
});

describe("NAV_ITEMS", () => {
  it("has unique ids and only known groups", () => {
    const ids = NAV_ITEMS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of NAV_ITEMS) expect(NAV_GROUP_ORDER).toContain(item.group);
  });
});

describe("the Projects item and the production_view capability", () => {
  const labels = (layout: NavLayout) => sectionsOf(layout).flatMap((s) => s.items.map((i) => i.label));
  const lacking = (capability: string) => (asked: string) => asked !== capability;

  it("carries production_view", () => {
    expect(NAV_ITEMS.find((i) => i.id === "projects")?.capability).toBe("production_view");
  });

  it("hides Projects from someone who lacks it, for an employee and an admin alike", () => {
    expect(labels(navFor(kingdom, false, false, false, lacking("production_view")))).not.toContain("Projects");
    expect(labels(navFor(kingdom, true, false, true, lacking("production_view")))).not.toContain("Projects");
  });

  it("keeps Projects for someone who holds it, and leaves every other item alone", () => {
    expect(labels(navFor(kingdom, false, false, false, () => true))).toContain("Projects");
    expect(labels(navFor(kingdom, false, false, false, lacking("production_view")))).toEqual(labels(navFor(kingdom, false, false, false, all)).filter((l) => l !== "Projects"));
  });
});

describe("the Financials item and the manual_financials setting", () => {
  const labels = (layout: NavLayout) => sectionsOf(layout).flatMap((s) => s.items.map((i) => i.label));
  const off = { ...kingdom, manual_financials: false };

  it("carries the setting", () => {
    expect(NAV_ITEMS.find((i) => i.id === "financials")?.setting).toBe("manual_financials");
  });

  it("is hidden for a company with it off, and nothing else moves", () => {
    expect(labels(navFor(off, true, false, true, all))).not.toContain("Financials");
    expect(labels(navFor(off, true, false, true, all))).toEqual(labels(navFor(kingdom, true, false, true, all)).filter((l) => l !== "Financials"));
  });

  it("is shown for a company with it on", () => {
    expect(labels(navFor(kingdom, true, false, true, all))).toContain("Financials");
  });

  it("moves the Sales & Finance shortcut off /financials when it is the first page", () => {
    const klasikOff = { ...klasik, manual_financials: false };
    expect(sectionShortcuts(navFor(klasik, true, false, true, all)).find((s) => s.group === "sales_finance")?.to).toBe("/financials");
    expect(sectionShortcuts(navFor(klasikOff, true, false, true, all)).find((s) => s.group === "sales_finance")?.to).toBe("/marketing");
  });
});

describe("sidebarListsMyPages", () => {
  it("is true for an employee and a manager, false for an admin and a flat layout", () => {
    expect(sidebarListsMyPages(navFor(KLASIK.company, false, false, false, all))).toBe(true);
    expect(sidebarListsMyPages(navFor(KLASIK.company, false, false, true, all))).toBe(true);
    expect(sidebarListsMyPages(navFor(KLASIK.company, true, false, true, all))).toBe(false);
    expect(sidebarListsMyPages({ kind: "flat", items: [] })).toBe(false);
  });
});
