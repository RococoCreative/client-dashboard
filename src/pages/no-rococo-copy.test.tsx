// The guard for CLAUDE.md rule 10's standing rule: client screens never name Rococo. It signs in
// through the real app as each company's own people (owner, admin, manager, employee: whoever the
// sample company has) and walks the screens they reach, with the sample data set up for the two
// cases that used to say Rococo: a Rococo admin placed on the company's roster, and a GSR and a
// review marked done or signed off by a Rococo admin who is not on it, plus text stored by an
// earlier run (a connection's last error, a source's last error, a sync run's message) still in the
// old wording. On every screen the page's text, every aria-label and every title must not contain
// "rococo" in any case. The one thing taken out first is the exact address of each Rococo admin on
// the company's roster: the owner allows their own address to show there, as anyone's does. A screen
// someone may not open redirects, and the screen it lands on is checked.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";

vi.mock("../services/supabase.ts", () => import("../test/mocks/supabase.ts"));
vi.mock("../services/auth.ts", () => import("../test/mocks/auth.ts"));
vi.mock("../services/audit.ts", () => import("../test/mocks/audit.ts"));
vi.mock("../services/capabilities.ts", () => import("../test/mocks/capabilities.ts"));
vi.mock("../services/companies.ts", () => import("../test/mocks/companies.ts"));
vi.mock("../services/connections.ts", () => import("../test/mocks/connections.ts"));
vi.mock("../services/connectorRequests.ts", () => import("../test/mocks/connectorRequests.ts"));
vi.mock("../services/deliverables.ts", () => import("../test/mocks/deliverables.ts"));
vi.mock("../services/directory.ts", () => import("../test/mocks/directory.ts"));
vi.mock("../services/divisions.ts", () => import("../test/mocks/divisions.ts"));
vi.mock("../services/employees.ts", () => import("../test/mocks/employees.ts"));
vi.mock("../services/externalLinks.ts", () => import("../test/mocks/externalLinks.ts"));
vi.mock("../services/financials.ts", () => import("../test/mocks/financials.ts"));
vi.mock("../services/focusTopics.ts", () => import("../test/mocks/focusTopics.ts"));
vi.mock("../services/gsr.ts", () => import("../test/mocks/gsr.ts"));
vi.mock("../services/gsrOnDemand.ts", () => import("../test/mocks/gsrOnDemand.ts"));
vi.mock("../services/invitations.ts", () => import("../test/mocks/invitations.ts"));
vi.mock("../services/jobRoles.ts", () => import("../test/mocks/jobRoles.ts"));
vi.mock("../services/marketing.ts", () => import("../test/mocks/marketing.ts"));
vi.mock("../services/milestoneTemplates.ts", () => import("../test/mocks/milestoneTemplates.ts"));
vi.mock("../services/profiles.ts", () => import("../test/mocks/profiles.ts"));
vi.mock("../services/projectAssignments.ts", () => import("../test/mocks/projectAssignments.ts"));
vi.mock("../services/projects.ts", () => import("../test/mocks/projects.ts"));
vi.mock("../services/resources.ts", () => import("../test/mocks/resources.ts"));
vi.mock("../services/reviewProjectNotes.ts", () => import("../test/mocks/reviewProjectNotes.ts"));
vi.mock("../services/rococoAdmins.ts", () => import("../test/mocks/rococoAdmins.ts"));
vi.mock("../services/scorecards.ts", () => import("../test/mocks/scorecards.ts"));
vi.mock("../services/sopCategories.ts", () => import("../test/mocks/sopCategories.ts"));
vi.mock("../services/sopSignoffs.ts", () => import("../test/mocks/sopSignoffs.ts"));
vi.mock("../services/sops.ts", () => import("../test/mocks/sops.ts"));
vi.mock("../services/storage.ts", () => import("../test/mocks/storage.ts"));
vi.mock("../services/sync.ts", () => import("../test/mocks/sync.ts"));
vi.mock("../services/reports.ts", () => import("../test/mocks/reports.ts"));
vi.mock("../services/tasks.ts", () => import("../test/mocks/tasks.ts"));
vi.mock("../services/wins.ts", () => import("../test/mocks/wins.ts"));

import App from "../App.tsx";
import { ensureReview, updateReview } from "../services/gsr.ts";
import * as connectionsService from "../services/connections.ts";
import * as syncService from "../services/sync.ts";
import { listCompanyProfiles } from "../services/profiles.ts";
import { setMockCapabilities } from "../test/mocks/capabilities.ts";
import { seedMockGsr, setMockGsrMode } from "../test/mocks/gsrOnDemand.ts";
import { setMockRococoFlag } from "../test/mocks/profiles.ts";
import { setActingPerson } from "../test/actingPerson.ts";
import { KINGDOM, KLASIK, RBA, makeHub, type CompanyBundle, type Persona } from "../test/fixtures.ts";
import type { Review } from "../types/database.ts";

const PERSONAS: Persona[] = ["owner", "admin", "manager", "employee"];
// The Rococo admin with no company: on no roster and in no directory.
const OUTSIDE_ROCOCO_ID = makeHub("rococo", null).profile.id;
const RULE = /rococo/i;
// The placed Rococo admin's own address, real-shaped.
const PLACED_EMAIL = "placed@rocococreative.io";
// What a connection, a source and a sync run stored before the reworded messages shipped.
const OLD_STORED = "Google Sheets is not set up yet. Ask Rococo Creative to add the app keys.";
const NEW_STORED = "Google Sheets is not set up yet. Ask your hub administrator to add the app keys.";

// The text with each allowed address taken out, exactly as written, in any case.
function without(text: string, allowed: readonly string[]): string {
  return allowed.reduce((rest, email) => rest.replace(new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), ""), text);
}

// Everything on screen that says Rococo: the text, every aria-label and title, the tab's title,
// once the roster's own Rococo admin addresses are taken out.
function leaks(allowed: readonly string[]): string[] {
  const found: string[] = [];
  const text = without(document.body.textContent ?? "", allowed);
  const at = text.search(RULE);
  if (at >= 0) found.push(`text: "${text.slice(Math.max(0, at - 60), at + 60)}"`);
  for (const el of document.body.querySelectorAll("[aria-label], [title]")) {
    for (const name of ["aria-label", "title"]) {
      const value = el.getAttribute(name);
      if (value && RULE.test(without(value, allowed))) found.push(`${name}: "${value}"`);
    }
  }
  if (RULE.test(document.title)) found.push(`document title: "${document.title}"`);
  return found;
}

// The exact addresses of the Rococo admins on a company's roster: the only Rococo text allowed.
async function rosterRococoEmails(companyId: string): Promise<string[]> {
  return (await listCompanyProfiles(companyId)).filter((p) => p.is_rococo_admin).map((p) => p.email);
}

// Text stored by an earlier run in the old wording: GoHighLevel's connection in error, every
// source's last error, and every failed run's message. Read through the mocks, rewritten on the way.
function storedOldWording() {
  const listConnections = connectionsService.listConnections;
  const connections = vi.spyOn(connectionsService, "listConnections").mockImplementation(async (companyId) =>
    (await listConnections(companyId)).map((r) => (r.provider === "gohighlevel" ? { ...r, status: "error" as const, last_error: OLD_STORED } : r)),
  );
  const listSources = syncService.listSyncSources;
  const sources = vi.spyOn(syncService, "listSyncSources").mockImplementation(async (companyId) =>
    (await listSources(companyId)).map((s) => (s.last_error ? { ...s, last_error: OLD_STORED } : s)),
  );
  const listRuns = syncService.listSyncRuns;
  const runs = vi.spyOn(syncService, "listSyncRuns").mockImplementation(async (sourceId, limit) =>
    (await listRuns(sourceId, limit)).map((r) => (r.status === "failed" ? { ...r, error_detail: [{ code: "not_set_up", message: OLD_STORED, row: null, field: null }] } : r)),
  );
  onTestFinished(() => {
    connections.mockRestore();
    sources.mockRestore();
    runs.mockRestore();
  });
}

// Done loading: no skeleton, loading spinner or busy region left on the page. A sync that is
// running keeps its own spinning icon, which is not a page still loading.
async function settled() {
  await waitFor(() => expect(document.body.querySelector("[aria-label='Loading'], [role='status'] .animate-spin, .animate-pulse, [aria-busy='true']")).toBeNull(), { timeout: 4000 });
}

async function visit(path: string) {
  act(() => {
    window.history.pushState({}, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await settled();
}

// Puts a review into a signed-off state for one test, put back after it, as the company's admin
// (the mocks judge who may write, as the database does).
async function signedOffBy(bundle: CompanyBundle, review: Review, reviewerId: string, extra: Partial<Review> = {}) {
  const admin = makeHub("admin", bundle.company).profile;
  const was = { status: review.status, completed_at: review.completed_at, reviewer_id: review.reviewer_id, gsr_score: review.gsr_score };
  await updateReview(review.id, { status: "complete", completed_at: "2026-09-12T15:00:00.000Z", reviewer_id: reviewerId, ...extra });
  onTestFinished(async () => {
    setActingPerson(admin);
    await updateReview(review.id, was);
    setActingPerson(null);
  });
}

// The sample company set up for the guard, and the screens to walk in it.
async function scene(bundle: CompanyBundle, onDemand: boolean): Promise<{ paths: string[]; placedId: string }> {
  const { company } = bundle;
  const personaIds = new Set(PERSONAS.map((p) => makeHub(p, company).profile.id));
  const subject = makeHub("employee", company).profile;
  const owner = makeHub("owner", company).profile;
  // A Rococo admin placed on the roster: someone no persona is.
  const placed = bundle.profiles.filter((p) => p.is_active && !personaIds.has(p.id)).at(-1)!;
  setMockRococoFlag(placed.id, true, PLACED_EMAIL);
  onTestFinished(() => setMockRococoFlag(placed.id, false, placed.email));
  storedOldWording();
  // The company's own Activity tab, open to its admins.
  setMockCapabilities(company.id, { audit_log: "admin" });
  setActingPerson(makeHub("admin", company).profile);

  // A scored review signed off by the Rococo admin with no company.
  const scoredCycle = bundle.cycles.find((c) => c.cadence !== "monthly") ?? bundle.cycles[0];
  const scored = await ensureReview(scoredCycle.id, company.id, subject.id);
  await signedOffBy(bundle, scored, OUTSIDE_ROCOCO_ID);

  let gsrPath: string;
  if (onDemand) {
    // GSRs on demand: one marked done by the Rococo admin outside the roster, one by the one on it.
    setMockGsrMode(company.id, "on_demand");
    const outside = seedMockGsr({ company_id: company.id, employee_id: subject.id, started_on: "2026-09-01", status: "complete", done_on: "2026-09-03", completed_at: "2026-09-03T15:00:00.000Z", gsr_score: 76, reviewer_id: OUTSIDE_ROCOCO_ID });
    seedMockGsr({ company_id: company.id, employee_id: subject.id, started_on: "2026-09-08", status: "complete", done_on: "2026-09-10", completed_at: "2026-09-10T15:00:00.000Z", gsr_score: 81, reviewer_id: placed.id });
    gsrPath = `/gsr/reviews/${outside.id}`;
  } else {
    // A monthly GSR locked in by the Rococo admin outside the roster.
    const month = bundle.cycles.find((c) => c.cadence === "monthly" && c.period_start === "2026-08-01") ?? bundle.cycles.find((c) => c.cadence === "monthly");
    if (month) {
      const monthly = await ensureReview(month.id, company.id, subject.id);
      await signedOffBy(bundle, monthly, OUTSIDE_ROCOCO_ID, { gsr_score: 70 });
      gsrPath = `/gsr/reviews/${monthly.id}`;
    } else {
      gsrPath = "/gsr";
    }
  }

  // A data source with a failed run, where the company has data sources.
  const failed = (await syncService.listSyncSources(company.id)).find((s) => s.last_status === "failed");
  setActingPerson(null);
  const paths = [
    "/",
    "/people",
    `/people/${placed.id}`,
    `/people/${placed.id}/setup`,
    `/people/${subject.id}`,
    `/people/${subject.id}/gsr`,
    `/people/${subject.id}/reviews`,
    `/people/${subject.id}/setup`,
    `/people/${owner.id}/setup`,
    "/people/divisions",
    "/my/gsr",
    "/my/reviews",
    "/gsr",
    gsrPath,
    "/reviews",
    `/reviews/${scored.id}`,
    "/scorecards",
    "/settings/company",
    "/settings/connections",
    ...(failed ? [`/settings/connections/sources/${failed.id}`] : []),
    "/settings/activity",
    "/tasks",
    "/resources/sops",
  ];
  return { paths, placedId: placed.id };
}

const CASES: Array<{ bundle: CompanyBundle; onDemand: boolean }> = [
  { bundle: KLASIK, onDemand: false },
  { bundle: RBA, onDemand: true },
  { bundle: KINGDOM, onDemand: false },
];

describe("no client screen names Rococo", () => {
  for (const { bundle, onDemand } of CASES) {
    // Each persona once: a company without an owner or a manager hands that persona to someone it
    // already has, and the same person is not walked twice.
    const seen = new Set<string>();
    for (const persona of PERSONAS) {
      const id = makeHub(persona, bundle.company).profile.id;
      if (seen.has(id)) continue;
      seen.add(id);
      it(`for the ${persona} at ${bundle.company.name}`, async () => {
        const { paths, placedId } = await scene(bundle, onDemand);
        const allowed = await rosterRococoEmails(bundle.company.id);
        expect(allowed).toEqual([PLACED_EMAIL]);
        window.history.pushState({}, "", `/?persona=${persona}&company=${bundle.company.slug}`);
        render(<App />);
        await waitFor(() => expect(document.body.querySelector("nav")).not.toBeNull(), { timeout: 4000 });
        await settled();
        const found: string[] = [];
        for (const path of paths) {
          await visit(path);
          for (const leak of leaks(allowed)) found.push(`${path} -> ${window.location.pathname}: ${leak}`);
          // The owner's own address shows on their page, for anyone who may open it.
          if (path === `/people/${placedId}` && window.location.pathname === path) {
            expect(document.body.textContent).toContain(PLACED_EMAIL);
          }
        }
        expect(found).toEqual([]);
      }, 60000);
    }
  }
});

// Text stored or answered in the old wording reads neutral where it shows: a connection's card and
// panel, a source's line and its recent runs, and a Sync now that answered with a failed message.
describe("stored and answered text reads neutral", () => {
  it("on Kingdom's connections and data sources, for its admin", async () => {
    storedOldWording();
    const source = (await syncService.listSyncSources(KINGDOM.company.id)).find((s) => s.last_status === "failed")!;
    window.history.pushState({}, "", `/settings/connections/sources/${source.id}?persona=admin&company=kingdom`);
    render(<App />);
    const ghl = (await screen.findByRole("button", { name: "Manage GoHighLevel" })).closest("li, article, div[class*='rounded']") as HTMLElement;
    await settled();
    expect(within(ghl).getByText(NEW_STORED)).toBeInTheDocument();
    // The failed run, under Recent runs.
    const runs = screen.getAllByText(NEW_STORED).filter((el) => el.closest("li")?.textContent?.includes("Failed"));
    expect(runs.length).toBeGreaterThanOrEqual(1);
    expect(leaks([])).toEqual([]);

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Manage GoHighLevel" }));
    const panel = await screen.findByRole("dialog", { name: "GoHighLevel" });
    expect(within(panel).getByText(NEW_STORED)).toBeInTheDocument();
    expect(leaks([])).toEqual([]);
    await user.keyboard("{Escape}");

    const before = screen.getAllByText(NEW_STORED).length;
    const request = vi.spyOn(syncService, "requestSync").mockResolvedValue({ status: "failed", message: OLD_STORED, rows_applied: 0 });
    onTestFinished(() => request.mockRestore());
    await user.click(await screen.findByRole("button", { name: `Sync ${source.name} now` }));
    await waitFor(() => expect(request).toHaveBeenCalled());
    await settled();
    expect(leaks([])).toEqual([]);
    // The answer's own message, as a notice, beside the lines already there.
    await waitFor(() => expect(screen.getAllByText(NEW_STORED).length).toBeGreaterThan(before));
  }, 30000);
});
