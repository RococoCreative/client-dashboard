// Every score of record on the person's profile, credited to whoever made it, and the screens around
// them honest about what they know: the Overview's latest GSR (a locked month or a GSR on demand
// marked done) beside the latest review score, an average that counts only scored reviews, a GSR
// a Rococo admin marked done read by name when they are on the roster and with no name when they
// are not (never as Rococo), Scorecards that says a failed read rather than "0/N", a cycle's
// not-started count that agrees with its table, no New GSR for someone inactive, the person with
// nobody above them told that their hub administrator closes their GSRs, one busy
// state for every Mark done on a GSR's page, the attention card on the company's date, and an
// impact score with nothing to weigh reading "-". Each test reads the in-memory data layer the way
// the page does, acting as the person the hub was rendered for.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

vi.mock("../services/supabase.ts", () => import("../test/mocks/supabase.ts"));
vi.mock("../services/auth.ts", () => import("../test/mocks/auth.ts"));
vi.mock("../services/profiles.ts", () => import("../test/mocks/profiles.ts"));
vi.mock("../services/companies.ts", () => import("../test/mocks/companies.ts"));
vi.mock("../services/invitations.ts", () => import("../test/mocks/invitations.ts"));
// The reads a test holds open or fails once, wrapped in spies.
vi.mock("../services/gsr.ts", async () => {
  const mock = await import("../test/mocks/gsr.ts");
  return { ...mock, listCycleReviews: vi.fn(mock.listCycleReviews), listGoals: vi.fn(mock.listGoals) };
});
vi.mock("../services/gsrOnDemand.ts", async () => {
  const mock = await import("../test/mocks/gsrOnDemand.ts");
  return { ...mock, listGsrsForLog: vi.fn(mock.listGsrsForLog), listPersonGsrs: vi.fn(mock.listPersonGsrs) };
});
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
vi.mock("../services/focusTopics.ts", () => import("../test/mocks/focusTopics.ts"));
vi.mock("../services/scorecards.ts", () => import("../test/mocks/scorecards.ts"));
vi.mock("../services/divisions.ts", () => import("../test/mocks/divisions.ts"));
vi.mock("../services/directory.ts", () => import("../test/mocks/directory.ts"));
vi.mock("../services/projectAssignments.ts", () => import("../test/mocks/projectAssignments.ts"));
vi.mock("../services/reviewProjectNotes.ts", () => import("../test/mocks/reviewProjectNotes.ts"));
vi.mock("../services/tasks.ts", () => import("../test/mocks/tasks.ts"));
vi.mock("../services/capabilities.ts", () => import("../test/mocks/capabilities.ts"));

import { HubContext, type HubValue } from "../context/HubContext.tsx";
import AttentionCard from "../components/home/AttentionCard.tsx";
import { createCycle, deleteCycle, ensureReview, listCycleReviews, listGoals, updatePillar, updateReview, upsertImpactScore } from "../services/gsr.ts";
import { listGsrsForLog, listPersonGsrs } from "../services/gsrOnDemand.ts";
import { markGsrDone, seedMockGsr, setMockGsrMode } from "../test/mocks/gsrOnDemand.ts";
import { setMockRococoFlag, updateProfile } from "../test/mocks/profiles.ts";
import { setActingPerson } from "../test/actingPerson.ts";
import { KINGDOM, KLASIK, RBA, makeHub } from "../test/fixtures.ts";
import { renderWithHub } from "../test/renderWithHub.tsx";
import { bandClass } from "../components/ui/bandClass.ts";
import type { Company, Gsr, Profile } from "../types/database.ts";
import CyclePage from "./gsr/CyclePage.tsx";
import GsrPage from "./gsr/GsrPage.tsx";
import ScorecardsPage from "./gsr/ScorecardsPage.tsx";
import PersonPage from "./people/PersonPage.tsx";

const rbaOnDemand = { ...RBA.company, gsr_mode: "on_demand" as const };
const kingdomOnDemand = { ...KINGDOM.company, gsr_mode: "on_demand" as const };
const byName = (people: Profile[], name: string) => people.find((p) => p.full_name === name)!;
const alex = byName(RBA.profiles, "Alex Morgan");
const jamie = byName(RBA.profiles, "Jamie Fox");
const noor = byName(RBA.profiles, "Noor Haddad");
const rowan = byName(RBA.profiles, "Rowan Ellis");
const marcus = byName(KINGDOM.profiles, "Marcus Lee");
const dana = byName(KINGDOM.profiles, "Dana Whitfield");
const theo = byName(KINGDOM.profiles, "Theo Brandt");
const sam = byName(KLASIK.profiles, "Sam Ortega");
const ROCOCO_ID = makeHub("rococo", null).profile.id;

function renderPerson(hub: HubValue, path: string) {
  setActingPerson(hub.profile);
  return render(
    <HubContext value={hub}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/people/:profileId/:tab?" element={<PersonPage />} />
          <Route path="*" element={<div>elsewhere</div>} />
        </Routes>
      </MemoryRouter>
    </HubContext>,
  );
}
const renderGsr = (gsr: Gsr, hub: HubValue) => renderWithHub(<GsrPage />, hub, { path: `/gsr/reviews/${gsr.id}`, pattern: "/gsr/reviews/:reviewId" });
// A stat tile on the Overview, by its label: the label, the figure and its line.
const tile = async (label: string) => (await screen.findByText(label)).parentElement as HTMLElement;

function seed(company: Company, employeeId: string, row: Partial<Gsr> = {}): Gsr {
  return seedMockGsr({ company_id: company.id, employee_id: employeeId, started_on: "2026-09-08", status: "in_progress", ...row });
}
const done = (company: Company, employeeId: string, startedOn: string, doneOn: string, score: number, reviewerId: string | null) =>
  seed(company, employeeId, { started_on: startedOn, status: "complete", done_on: doneOn, completed_at: `${doneOn}T15:00:00.000Z`, gsr_score: score, reviewer_id: reviewerId });

// Flags someone placed with a company as a Rococo admin for one test: Rococo staff on a company's
// roster, whom the company's admins can read.
function flagRococo(person: Profile) {
  setMockRococoFlag(person.id, true);
  onTestFinished(() => setMockRococoFlag(person.id, false));
}

// Locks a person's month in on RBA's September GSR cycle at a score, put back after the test.
async function lockSeptember(person: Profile, score: number) {
  const september = RBA.cycles.find((c) => c.cadence === "monthly" && c.period_start === "2026-09-01")!;
  const review = await ensureReview(september.id, RBA.company.id, person.id);
  const was = { status: review.status, gsr_score: review.gsr_score, completed_at: review.completed_at };
  const locked = await updateReview(review.id, { status: "complete", gsr_score: score, completed_at: "2026-09-30T15:00:00.000Z" });
  onTestFinished(async () => {
    await updateReview(review.id, was);
  });
  return locked;
}

describe("scores of record on the person's Overview", () => {
  beforeEach(() => setMockGsrMode(RBA.company.id, "on_demand"));

  it("shows the latest GSR on demand marked done, linked to it, for someone with no scored review", async () => {
    done(RBA.company, rowan.id, "2026-08-25", "2026-08-27", 64, alex.id);
    const latest = done(RBA.company, rowan.id, "2026-09-08", "2026-09-10", 76, alex.id);
    seed(RBA.company, rowan.id, { started_on: "2026-09-14" });
    renderPerson(makeHub("admin", rbaOnDemand), `/people/${rowan.id}`);
    const gsr = await tile("Latest GSR");
    expect(await within(gsr).findByText("76")).toBeInTheDocument();
    expect(within(gsr).getByRole("link", { name: "GSR · Sep 8, 2026" })).toHaveAttribute("href", `/gsr/reviews/${latest.id}`);
    // No scored review: the review score still says so, and the average counts nothing.
    expect(within(await tile("Latest score")).getByText("Not scored yet")).toBeInTheDocument();
    expect(within(await tile("Average")).getByText("0 scored reviews")).toBeInTheDocument();
  });

  it("holds the GSR tile's place while the GSRs load, so nothing moves when they land", async () => {
    done(RBA.company, rowan.id, "2026-09-08", "2026-09-10", 76, alex.id);
    let release: () => void = () => undefined;
    vi.mocked(listPersonGsrs).mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (release = resolve));
      return (await vi.importActual<typeof import("../test/mocks/gsrOnDemand.ts")>("../test/mocks/gsrOnDemand.ts")).listPersonGsrs(...args);
    });
    renderPerson(makeHub("admin", rbaOnDemand), `/people/${rowan.id}`);
    const gsr = await tile("Latest GSR");
    expect(gsr).toHaveAttribute("aria-busy", "true");
    expect(within(gsr).queryByText("76")).not.toBeInTheDocument();
    release();
    expect(await within(gsr).findByText("76")).toBeInTheDocument();
    expect(gsr).not.toHaveAttribute("aria-busy");
  });

  it("reads the GSR figure as the review score beside it reads: a score in its band, no percent sign", async () => {
    done(RBA.company, rowan.id, "2026-09-08", "2026-09-10", 76, alex.id);
    renderPerson(makeHub("admin", rbaOnDemand), `/people/${rowan.id}`);
    const figure = await within(await tile("Latest GSR")).findByText("76");
    for (const name of bandClass(76).split(" ").filter(Boolean)) expect(figure).toHaveClass(name);
  });

  it("on demand, reads only GSRs on demand, never a month left on record", async () => {
    // A month Rowan has locked in on RBA's September cycle, newer than their last GSR on demand: the
    // tile must not link it, since a GSR's page reads only GSRs on demand.
    const gsr = done(RBA.company, rowan.id, "2026-09-01", "2026-09-03", 76, alex.id);
    await lockSeptember(rowan, 90);
    renderPerson(makeHub("admin", rbaOnDemand), `/people/${rowan.id}`);
    const tileEl = await tile("Latest GSR");
    expect(await within(tileEl).findByText("76")).toBeInTheDocument();
    expect(within(tileEl).getByRole("link", { name: "GSR · Sep 1, 2026" })).toHaveAttribute("href", `/gsr/reviews/${gsr.id}`);
    expect(within(tileEl).queryByText("90")).not.toBeInTheDocument();
  });

  it("on periods, reads only months, never a GSR on demand", async () => {
    setMockGsrMode(RBA.company.id, "periods");
    const month = await lockSeptember(rowan, 90);
    done(RBA.company, rowan.id, "2026-09-12", "2026-09-14", 76, alex.id);
    renderPerson(makeHub("admin", RBA.company), `/people/${rowan.id}`);
    const tileEl = await tile("Latest GSR");
    expect(await within(tileEl).findByText("90")).toBeInTheDocument();
    expect(within(tileEl).getByRole("link", { name: "September 2026 GSR" })).toHaveAttribute("href", `/gsr/reviews/${month.id}`);
  });

  it("says a failed read of the GSRs on the tile, never falling back to a month", async () => {
    await lockSeptember(rowan, 90);
    vi.mocked(listPersonGsrs).mockRejectedValueOnce(new Error("The GSRs could not be read."));
    renderPerson(makeHub("admin", rbaOnDemand), `/people/${rowan.id}`);
    const tileEl = await tile("Latest GSR");
    expect(await within(tileEl).findByText("The GSRs could not be read.")).toBeInTheDocument();
    expect(within(tileEl).getByText("-")).toBeInTheDocument();
    expect(within(tileEl).queryByText("90")).not.toBeInTheDocument();
  });

  it("shows a Klasik person's locked month, linked to it", async () => {
    const august = KLASIK.cycles.find((c) => c.cadence === "monthly" && c.period_start === "2026-08-01")!;
    const review = KLASIK.reviews.find((r) => r.cycle_id === august.id && r.employee_id === sam.id)!;
    const was = { status: review.status, gsr_score: review.gsr_score, completed_at: review.completed_at };
    await updateReview(review.id, { status: "complete", gsr_score: 80, completed_at: "2026-09-02T15:00:00.000Z" });
    onTestFinished(async () => {
      await updateReview(review.id, was);
    });
    renderPerson(makeHub("admin"), `/people/${sam.id}`);
    const gsr = await tile("Latest GSR");
    expect(await within(gsr).findByText("80")).toBeInTheDocument();
    expect(within(gsr).getByRole("link", { name: "August 2026 GSR" })).toHaveAttribute("href", `/gsr/reviews/${review.id}`);
  });

  it("links the latest score to its review and counts only scored reviews in the average", async () => {
    // Jamie: Q2 signed off at 83, Q3 open.
    renderPerson(makeHub("admin", RBA.company), `/people/${jamie.id}`);
    const latest = await tile("Latest score");
    expect(await within(latest).findByText("83")).toBeInTheDocument();
    const q2 = RBA.cycles.find((c) => c.name === "Q2 2026")!;
    const signedOff = RBA.reviews.find((r) => r.cycle_id === q2.id && r.employee_id === jamie.id)!;
    expect(within(latest).getByRole("link", { name: "Q2 2026" })).toHaveAttribute("href", `/reviews/${signedOff.id}`);
    const average = await tile("Average");
    expect(within(average).getByText("83")).toBeInTheDocument();
    expect(within(average).getByText("1 scored review")).toBeInTheDocument();
  });

  it("leaves the GSR tile off for a company that neither scores GSRs nor has one on record", async () => {
    renderPerson(makeHub("admin", RBA.company), `/people/${jamie.id}`);
    expect(await tile("Latest score")).toBeInTheDocument();
    expect(screen.queryByText("Latest GSR")).not.toBeInTheDocument();
  });
});

describe("who marked a GSR done", () => {
  beforeEach(() => {
    setMockGsrMode(RBA.company.id, "on_demand");
    setMockGsrMode(KINGDOM.company.id, "on_demand");
  });

  // A client screen never names Rococo (CLAUDE.md rule 10): someone the company knows reads by
  // name, a Rococo admin on the roster included, and anyone outside it reads with no name at all.
  it("names nobody to the Rococo admin who marked it from outside the roster, on the GSR and in the person's list", async () => {
    const rococo = makeHub("rococo", rbaOnDemand);
    const gsr = done(RBA.company, rowan.id, "2026-09-08", "2026-09-10", 76, ROCOCO_ID);
    const page = renderGsr(gsr, rococo);
    expect(await screen.findByText("76% · Marked done")).toBeInTheDocument();
    page.unmount();
    renderPerson(rococo, `/people/${rowan.id}/gsr`);
    const list = await screen.findByRole("list", { name: "GSRs" });
    expect(await within(list).findByText("Marked done")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/rococo/i);
  });

  it("names a Rococo admin on the roster by name to an admin and to an owner, never as Rococo", async () => {
    flagRococo(noor);
    const rba = done(RBA.company, rowan.id, "2026-09-08", "2026-09-10", 76, noor.id);
    const page = renderGsr(rba, makeHub("admin", rbaOnDemand));
    expect(await screen.findByText(`76% · Marked done by ${noor.full_name}`)).toBeInTheDocument();
    page.unmount();
    const person = renderPerson(makeHub("admin", rbaOnDemand), `/people/${rowan.id}/gsr`);
    expect(await within(await screen.findByRole("list", { name: "GSRs" })).findByText(`Marked done by ${noor.full_name}`)).toBeInTheDocument();
    person.unmount();

    flagRococo(theo);
    const kingdom = done(KINGDOM.company, dana.id, "2026-09-08", "2026-09-10", 81, theo.id);
    const owner = makeHub("owner", kingdomOnDemand);
    expect(owner.profile.id).toBe(marcus.id);
    renderGsr(kingdom, owner);
    expect(await screen.findByText(`81% · Marked done by ${theo.full_name}`)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/rococo/i);
  });

  it("says only Marked done to an admin and an owner for a reviewer in neither the directory nor the roster", async () => {
    const rba = done(RBA.company, rowan.id, "2026-09-08", "2026-09-10", 76, ROCOCO_ID);
    const page = renderGsr(rba, makeHub("admin", rbaOnDemand));
    expect(await screen.findByText("76% · Marked done")).toBeInTheDocument();
    page.unmount();
    const list = renderPerson(makeHub("admin", rbaOnDemand), `/people/${rowan.id}/gsr`);
    expect(await within(await screen.findByRole("list", { name: "GSRs" })).findByText("Marked done")).toBeInTheDocument();
    list.unmount();

    const kingdom = done(KINGDOM.company, dana.id, "2026-09-08", "2026-09-10", 81, ROCOCO_ID);
    const owner = makeHub("owner", kingdomOnDemand);
    const ownerPage = renderGsr(kingdom, owner);
    expect(await screen.findByText("81% · Marked done")).toBeInTheDocument();
    ownerPage.unmount();
    renderPerson(owner, `/people/${dana.id}/gsr`);
    expect(await within(await screen.findByRole("list", { name: "GSRs" })).findByText("Marked done")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/rococo/i);
  });

  it("says nobody did it when the reviewer was cleared, as deleting a person clears it", async () => {
    done(RBA.company, rowan.id, "2026-09-01", "2026-09-03", 76, null);
    renderPerson(makeHub("admin", rbaOnDemand), `/people/${rowan.id}/gsr`);
    const list = await screen.findByRole("list", { name: "GSRs" });
    const row = (await within(list).findByRole("link", { name: "Sep 1, 2026" })).closest("li") as HTMLElement;
    expect(within(row).getByText("76%")).toBeInTheDocument();
    expect(within(row).queryByText(/Marked done/)).not.toBeInTheDocument();
  });

  it("names a colleague from the directory in the list as on the page", async () => {
    done(RBA.company, rowan.id, "2026-09-08", "2026-09-10", 76, alex.id);
    renderPerson(makeHub("admin", rbaOnDemand), `/people/${rowan.id}/gsr`);
    expect(await within(await screen.findByRole("list", { name: "GSRs" })).findByText("Marked done by Alex Morgan")).toBeInTheDocument();
  });
});

describe("the person with nobody above them", () => {
  beforeEach(() => setMockGsrMode(RBA.company.id, "on_demand"));

  it("is told their hub administrator marks their GSR done, not their manager", async () => {
    // Alex runs RBA: nobody in the company leads them.
    const gsr = seed(RBA.company, alex.id);
    renderGsr(gsr, makeHub("admin", rbaOnDemand));
    expect(await screen.findByText("Your hub administrator marks this GSR done.")).toBeInTheDocument();
    expect(screen.queryByText("Your manager marks this GSR done.")).not.toBeInTheDocument();
  });

  it("keeps the manager line for someone who has one", async () => {
    const gsr = seed(RBA.company, jamie.id);
    renderGsr(gsr, makeHub("employee", rbaOnDemand));
    expect(await screen.findByText("Your manager marks this GSR done.")).toBeInTheDocument();
  });
});

describe("New GSR on someone inactive", () => {
  beforeEach(() => setMockGsrMode(RBA.company.id, "on_demand"));

  it("is not offered, and the tab says why", async () => {
    setActingPerson(alex);
    await updateProfile(noor.id, { is_active: false });
    onTestFinished(async () => {
      setActingPerson(alex);
      await updateProfile(noor.id, { is_active: true });
    });
    renderPerson(makeHub("admin", rbaOnDemand), `/people/${noor.id}/gsr`);
    expect(await screen.findByText("Noor is inactive, so no new GSR starts for them.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New GSR" })).not.toBeInTheDocument();
  });

  it("is offered on someone active", async () => {
    renderPerson(makeHub("admin", rbaOnDemand), `/people/${noor.id}/gsr`);
    expect(await screen.findByRole("button", { name: "New GSR" })).toBeInTheDocument();
  });
});

describe("one busy state for every Mark done on a GSR's page", () => {
  beforeEach(() => setMockGsrMode(RBA.company.id, "on_demand"));

  // Holds the next goals read open until released, as a slow network would.
  function holdGoalsRead(): () => void {
    let release: () => void = () => undefined;
    vi.mocked(listGoals).mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (release = resolve));
      return (await vi.importActual<typeof import("../test/mocks/gsr.ts")>("../test/mocks/gsr.ts")).listGoals(...args);
    });
    return () => release();
  }
  const markDoneButtons = () => screen.getAllByRole("button", { name: "Mark done" });

  it("holds the header's Mark done and Delete still while the Last GSR panel marks done, and the reverse", async () => {
    seed(RBA.company, rowan.id, { started_on: "2026-09-08" });
    const current = seed(RBA.company, rowan.id, { started_on: "2026-09-14" });
    renderGsr(current, makeHub("admin", rbaOnDemand));
    await screen.findByRole("heading", { name: "Last GSR" });
    await waitFor(() => expect(markDoneButtons()).toHaveLength(2));
    const [header, panel] = markDoneButtons();

    let release = holdGoalsRead();
    await userEvent.click(panel);
    expect(header).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete GSR" })).toBeDisabled();
    release();
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(header).toBeEnabled();

    release = holdGoalsRead();
    await userEvent.click(header);
    expect(panel).toBeDisabled();
    release();
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(panel).toBeEnabled();
  });

  it("holds Reopen still while the panel marks the earlier GSR done", async () => {
    seed(RBA.company, rowan.id, { started_on: "2026-09-08" });
    const current = seed(RBA.company, rowan.id, { started_on: "2026-09-14" });
    setActingPerson(alex);
    await markGsrDone(current.id, null, alex.id);
    renderGsr(current, makeHub("admin", rbaOnDemand));
    const reopen = await screen.findByRole("button", { name: /Reopen/ });
    const release = holdGoalsRead();
    await userEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    expect(reopen).toBeDisabled();
    release();
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(reopen).toBeEnabled();
  });
});

describe("Scorecards' division strip", () => {
  const admin = makeHub("admin", RBA.company);
  const strip = async () => screen.findByRole("region", { name: "Division compare" });
  const combined = async (term: string) => within(within(await strip()).getByRole("listitem", { name: "Combined" })).getByText(term).nextElementSibling;

  it("reads - while the month's reviews load, never 0 of everyone", async () => {
    let release: () => void = () => undefined;
    vi.mocked(listCycleReviews).mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (release = resolve));
      return (await vi.importActual<typeof import("../test/mocks/gsr.ts")>("../test/mocks/gsr.ts")).listCycleReviews(...args);
    });
    renderWithHub(<ScorecardsPage />, admin);
    expect(await combined("Reviews complete")).toHaveTextContent(/^-$/);
    release();
    await waitFor(async () => expect(await combined("Reviews complete")).toHaveTextContent(/^\d+\/\d+$/));
  });

  it("says so when the month's reviews cannot be read, and shows - rather than a count", async () => {
    vi.mocked(listCycleReviews).mockRejectedValueOnce(new Error("The reviews could not be read."));
    renderWithHub(<ScorecardsPage />, admin);
    expect(await screen.findByText("The reviews could not be read.")).toBeInTheDocument();
    expect(await combined("Reviews complete")).toHaveTextContent(/^-$/);
  });

  it("says so when the month's GSRs cannot be read in a company on demand", async () => {
    setMockGsrMode(RBA.company.id, "on_demand");
    vi.mocked(listGsrsForLog).mockRejectedValueOnce(new Error("The GSRs could not be read."));
    renderWithHub(<ScorecardsPage />, makeHub("admin", rbaOnDemand));
    expect(await screen.findByText("The GSRs could not be read.")).toBeInTheDocument();
    expect(await combined("GSRs done")).toHaveTextContent(/^-$/);
  });
});

describe("a cycle's not-started count", () => {
  it("agrees with the Not started badges in its table", async () => {
    // Kingdom's September has a review row not started yet as well as people with no row at all.
    const september = KINGDOM.cycles.find((c) => c.cadence === "monthly" && c.status === "open")!;
    renderWithHub(<CyclePage />, makeHub("admin", KINGDOM.company), { path: `/gsr/cycles/${september.id}`, pattern: "/gsr/cycles/:cycleId" });
    const table = await screen.findByRole("table");
    const badges = within(table).getAllByText("Not started");
    expect(badges.length).toBeGreaterThan(0);
    expect(screen.getByText(`${badges.length} not started`)).toBeInTheDocument();
    // Start all starts only those with no review yet; one already has one set up, and the button
    // says it starts the rest rather than a number that disagrees with the count above.
    const startable = within(table).getAllByRole("button", { name: "Start review" }).length;
    expect(startable).toBe(badges.length - 1);
    expect(screen.getByRole("button", { name: `Start the ${startable} GSRs not set up yet` })).toBeInTheDocument();
  });

  it("says Start all when everyone not started has nothing set up yet", async () => {
    const q3 = KINGDOM.cycles.find((c) => c.cadence === "quarterly")!;
    renderWithHub(<CyclePage />, makeHub("admin", KINGDOM.company), { path: `/reviews/cycles/${q3.id}`, pattern: "/reviews/cycles/:cycleId" });
    const table = await screen.findByRole("table");
    const startable = within(table).getAllByRole("button", { name: "Start review" }).length;
    expect(screen.getByText(`${startable} not started`)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Start all ${startable} reviews` })).toBeInTheDocument();
  });
});

describe("the attention card", () => {
  it("judges a cycle's period over by the company's date, not the device's", async () => {
    // At noon UTC on September 15 it is already the 16th in Kiritimati: a cycle that ended on the
    // 15th is over there, whatever the device clock says.
    const company = { ...KLASIK.company, time_zone: "Pacific/Kiritimati" };
    const cycle = await createCycle({ company_id: company.id, name: "Ends today", cadence: "quarterly", period_start: "2026-07-01", period_end: "2026-09-15", theme: null, theme_description: null });
    onTestFinished(() => deleteCycle(cycle.id));
    renderWithHub(<AttentionCard company={company} />, makeHub("admin", company));
    expect(await screen.findByText("Ends today is still open")).toBeInTheDocument();
  });
});

describe("the impact score on the Reviews tab", () => {
  it("reads - for someone rated when every rating pillar weighs nothing", async () => {
    const ratingPillars = RBA.pillars.filter((p) => p.scoring_type === "rating");
    for (const pillar of ratingPillars) {
      await updatePillar(pillar.id, { weight: 0 });
      onTestFinished(async () => {
        await updatePillar(pillar.id, { weight: pillar.weight });
      });
    }
    const criterion = RBA.criteria.find((c) => c.pillar_id === ratingPillars[0].id)!;
    await upsertImpactScore({ employee_id: noor.id, criterion_id: criterion.id, rating: 4 });
    renderPerson(makeHub("admin", RBA.company), `/people/${noor.id}/reviews`);
    const section = (await screen.findByText("Impact score")).closest("section") as HTMLElement;
    expect(within(section).getByRole("heading", { level: 2 })).toHaveTextContent(/^-$/);
    expect(within(section).queryByText("Not rated yet")).not.toBeInTheDocument();
  });
});
