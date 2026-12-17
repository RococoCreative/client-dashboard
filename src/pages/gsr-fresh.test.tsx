// The figure on screen is the figure written, and a signed-off review reads from its record. Signing
// off a scored review on periods, locking a month in and marking a GSR on demand done each read the
// goals and months again on confirm, and ask again when the figure moved. Once a person's review in
// the scored cycle in play is signed off, their Reviews tab and Home read the line item it was signed
// off with, not a live tally. A scored review on demand lists an open GSR only while it can still
// count. An open review's ring is "Score so far", and a month signed off with no score never reads as
// not locked in yet. Same mocked data layer as pages.test.tsx; each test puts back what it changes.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";

vi.mock("../services/supabase.ts", () => import("../test/mocks/supabase.ts"));
vi.mock("../services/auth.ts", () => import("../test/mocks/auth.ts"));
vi.mock("../services/profiles.ts", () => import("../test/mocks/profiles.ts"));
vi.mock("../services/companies.ts", () => import("../test/mocks/companies.ts"));
vi.mock("../services/invitations.ts", () => import("../test/mocks/invitations.ts"));
vi.mock("../services/gsr.ts", () => import("../test/mocks/gsr.ts"));
vi.mock("../services/gsrOnDemand.ts", () => import("../test/mocks/gsrOnDemand.ts"));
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
vi.mock("../services/connectorRequests.ts", () => import("../test/mocks/connectorRequests.ts"));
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

import * as gsrService from "../services/gsr.ts";
import { createCycle, createGoal, createPillar, createScore, deleteCycle, deleteGoal, deletePillar, deleteScore, ensureReview, getReview, listReviewScores, updateGoal, updateReview } from "../services/gsr.ts";
import { listPersonGsrs } from "../services/gsrOnDemand.ts";
import { seedMockGsr, setMockGsrMode } from "../test/mocks/gsrOnDemand.ts";
import MarkGsrDone from "../components/gsr/onDemand/MarkGsrDone.tsx";
import { KLASIK, RBA, makeHub } from "../test/fixtures.ts";
import { renderWithHub } from "../test/renderWithHub.tsx";
import type { Gsr } from "../types/database.ts";
import DashboardPage from "./DashboardPage.tsx";
import CyclePage from "./gsr/CyclePage.tsx";
import ReviewPage from "./gsr/ReviewPage.tsx";
import PersonPage from "./people/PersonPage.tsx";

const rbaAdmin = makeHub("admin", RBA.company);
const onDemandCompany = { ...RBA.company, gsr_mode: "on_demand" as const };
const onDemandAdmin = makeHub("admin", onDemandCompany);
const alex = rbaAdmin.profile;
const [, jamie] = RBA.profiles;
// Q3 2026 (July to September, open) and September 2026 inside it; Jamie's Q3 review is open.
const q3 = RBA.cycles[0];
const september = RBA.cycles[2];
const jamieReview = RBA.reviews.find((r) => r.cycle_id === q3.id && r.employee_id === jamie.id)!;

// A Monthly GSRs pillar for RBA, gone after the test with any line item it left on Jamie's review,
// and Jamie's review open again.
async function scoresGsrs() {
  const pillar = await createPillar({ company_id: RBA.company.id, name: "Monthly GSRs", weight: 20, scoring_type: "gsr_goals", required_goals: 2, sort_order: 4 });
  onTestFinished(async () => {
    await updateReview(jamieReview.id, { status: "in_progress", completed_at: null });
    for (const s of (await listReviewScores(jamieReview.id)).filter((x) => x.pillar_id === pillar.id)) await deleteScore(s.id);
    await deletePillar(pillar.id);
  });
  return pillar;
}
// Jamie's September, locked in (or signed off with no score) by someone else, put back after the test.
async function lockSeptember(score: number | null) {
  const month = await ensureReview(september.id, RBA.company.id, jamie.id);
  await updateReview(month.id, { status: "in_progress", completed_at: null });
  await updateReview(month.id, { status: "complete", completed_at: new Date().toISOString(), gsr_score: score });
  onTestFinished(async () => {
    await updateReview(month.id, { status: "in_progress", completed_at: null });
  });
  return month;
}
const renderQuarter = (hub = rbaAdmin) => renderWithHub(<ReviewPage />, hub, { path: `/reviews/${jamieReview.id}`, pattern: "/reviews/:reviewId" });
const pillarSection = async () => (await screen.findByRole("heading", { name: "Monthly GSRs" })).closest("section") as HTMLElement;
const gsrLines = async (pillarId: string) => (await listReviewScores(jamieReview.id)).filter((s) => s.pillar_id === pillarId);

describe("signing off a scored review on periods reads the months again", () => {
  it("asks again with the fresh figure when a month was locked in after the page loaded", async () => {
    const user = userEvent.setup();
    const pillar = await scoresGsrs();
    renderQuarter();
    expect(await within(await pillarSection()).findByText("Left out of this review")).toBeInTheDocument();
    // September is locked in elsewhere while this page stays open.
    await lockSeptember(88);
    await user.click(screen.getByRole("button", { name: "Mark complete" }));
    const leftOut = await screen.findByRole("dialog");
    expect(within(leftOut).getByRole("heading", { name: "Sign off without Monthly GSRs?" })).toBeInTheDocument();
    await user.click(within(leftOut).getByRole("button", { name: "Mark complete" }));
    // The figure moved: the dialog says so with the figure now on record, and nothing is written yet.
    const moved = await screen.findByRole("heading", { name: "Sign off with Monthly GSRs at 88%?" });
    expect(within(moved.closest("[role=dialog]") as HTMLElement).getByText(/changed since this page loaded/)).toBeInTheDocument();
    expect((await getReview(jamieReview.id)).status).not.toBe("complete");
    expect(await gsrLines(pillar.id)).toHaveLength(0);
    await user.click(within(moved.closest("[role=dialog]") as HTMLElement).getByRole("button", { name: "Mark complete" }));
    expect(await screen.findByRole("button", { name: "Reopen" })).toBeInTheDocument();
    const lines = await gsrLines(pillar.id);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ target: 100, actual: 88 });
  });

  it("asks again when a locked month's score changed since the page loaded, and writes the new one", async () => {
    const user = userEvent.setup();
    const pillar = await scoresGsrs();
    await lockSeptember(88);
    renderQuarter();
    expect(await within(await pillarSection()).findByText(/^88% across 1 locked-in month/)).toBeInTheDocument();
    // Reopened and locked in again at 60 elsewhere.
    await lockSeptember(60);
    await user.click(screen.getByRole("button", { name: "Mark complete" }));
    const moved = (await screen.findByRole("heading", { name: "Sign off with Monthly GSRs at 60%?" })).closest("[role=dialog]") as HTMLElement;
    expect((await getReview(jamieReview.id)).status).not.toBe("complete");
    await user.click(within(moved).getByRole("button", { name: "Mark complete" }));
    expect(await screen.findByRole("button", { name: "Reopen" })).toBeInTheDocument();
    expect((await gsrLines(pillar.id))[0]).toMatchObject({ target: 100, actual: 60 });
  });

  it("counts a month started and locked in after the page loaded", async () => {
    const user = userEvent.setup();
    const pillar = await scoresGsrs();
    renderQuarter();
    expect(await within(await pillarSection()).findByText("Left out of this review")).toBeInTheDocument();
    // A July GSR month is started inside Q3 and Jamie's is locked in at 70, all elsewhere.
    const july = await createCycle({ company_id: RBA.company.id, name: "July 2026", cadence: "monthly", period_start: "2026-07-01", period_end: "2026-07-31" });
    const month = await ensureReview(july.id, RBA.company.id, jamie.id);
    await updateReview(month.id, { status: "complete", completed_at: new Date().toISOString(), gsr_score: 70 });
    onTestFinished(async () => {
      await updateReview(month.id, { status: "in_progress", completed_at: null });
      await deleteCycle(july.id);
    });
    await user.click(screen.getByRole("button", { name: "Mark complete" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Mark complete" }));
    const moved = (await screen.findByRole("heading", { name: "Sign off with Monthly GSRs at 70%?" })).closest("[role=dialog]") as HTMLElement;
    await user.click(within(moved).getByRole("button", { name: "Mark complete" }));
    expect(await screen.findByRole("button", { name: "Reopen" })).toBeInTheDocument();
    expect((await gsrLines(pillar.id))[0]).toMatchObject({ target: 100, actual: 70 });
  });

  it("writes nothing and says so when the months cannot be read again", async () => {
    const user = userEvent.setup();
    const pillar = await scoresGsrs();
    await lockSeptember(88);
    renderQuarter();
    await within(await pillarSection()).findByText(/^88% across 1 locked-in month/);
    const spy = vi.spyOn(gsrService, "listEmployeeReviews").mockRejectedValueOnce(new Error("Failed to fetch"));
    onTestFinished(() => spy.mockRestore());
    await user.click(screen.getByRole("button", { name: "Mark complete" }));
    expect(await screen.findByText("The connection dropped. Check your signal and try again.")).toBeInTheDocument();
    expect((await getReview(jamieReview.id)).status).not.toBe("complete");
    expect(await gsrLines(pillar.id)).toHaveLength(0);
  });
});

describe("locking a month in reads its goals again on confirm", () => {
  it("shows the new score and asks again when a goal moved after the dialog opened, then locks in that score", async () => {
    const user = userEvent.setup();
    const klasikAdmin = makeHub("admin", KLASIK.company);
    const month = KLASIK.cycles[0];
    const casey = KLASIK.profiles.find((p) => p.full_name === "Casey Nguyen")!;
    const review = KLASIK.reviews.find((r) => r.cycle_id === month.id && r.employee_id === casey.id)!;
    const pillar = await createPillar({ company_id: KLASIK.company.id, name: "Monthly GSRs", weight: 20, scoring_type: "gsr_goals", required_goals: 2, sort_order: 4 });
    const role = await createGoal({ company_id: KLASIK.company.id, employee_id: casey.id, title: "Price change orders inside a day", kind: "role", progress: 50, scope: "cycle", cycle_id: month.id, sort_order: 1 });
    const pro = await createGoal({ company_id: KLASIK.company.id, employee_id: casey.id, title: "Learn the new estimate template", kind: "professional", progress: 30, scope: "cycle", cycle_id: month.id, sort_order: 2 });
    onTestFinished(async () => {
      await updateReview(review.id, { status: "in_progress", completed_at: null });
      await deleteGoal(role.id);
      await deleteGoal(pro.id);
      await deletePillar(pillar.id);
    });
    renderWithHub(<ReviewPage />, klasikAdmin, { path: `/gsr/reviews/${review.id}`, pattern: "/gsr/reviews/:reviewId" });
    await user.click(await screen.findByRole("button", { name: /Mark complete/ }));
    // 50 and 30 of two mandatory GSRs: 80% of 200%.
    expect(await screen.findByRole("heading", { name: "Lock in Casey's September 2026 GSR at 40%?" })).toBeInTheDocument();
    // Casey moves a slider in her own session while the dialog is open.
    await updateGoal(pro.id, { progress: 80 });
    await user.click(screen.getByRole("button", { name: "Mark complete and lock in" }));
    const dialog = (await screen.findByRole("heading", { name: "Lock in Casey's September 2026 GSR at 65%?" })).closest("[role=dialog]") as HTMLElement;
    expect(within(dialog).getByText(/changed since this opened/)).toBeInTheDocument();
    expect((await getReview(review.id)).status).not.toBe("complete");
    await user.click(within(dialog).getByRole("button", { name: "Mark complete and lock in" }));
    expect(await screen.findByText("Locked in at 65%")).toBeInTheDocument();
    expect(await getReview(review.id)).toMatchObject({ status: "complete", gsr_score: 65 });
  });
});

describe("marking a GSR on demand done reads its goals again on confirm", () => {
  it("shows the new score and asks again when a goal moved after the dialog opened, and writes only that score", async () => {
    const user = userEvent.setup();
    setMockGsrMode(RBA.company.id, "on_demand");
    const gsr = seedMockGsr({ company_id: RBA.company.id, employee_id: jamie.id, started_on: "2026-09-14", status: "in_progress" });
    const role = await createGoal({ company_id: RBA.company.id, employee_id: jamie.id, title: "Walk two jobs a week", kind: "role", progress: 50, scope: "cycle", review_id: gsr.id, sort_order: 1 });
    const pro = await createGoal({ company_id: RBA.company.id, employee_id: jamie.id, title: "Price change orders inside a day", kind: "professional", progress: 30, scope: "cycle", review_id: gsr.id, sort_order: 2 });
    onTestFinished(async () => {
      await deleteGoal(role.id);
      await deleteGoal(pro.id);
    });
    const onDone = vi.fn<(next: Gsr) => void>();
    renderWithHub(<MarkGsrDone gsr={gsr} required={2} onGoals={() => undefined} onDone={onDone} onError={() => undefined} />, onDemandAdmin);
    await user.click(screen.getByRole("button", { name: "Mark done" }));
    expect(await screen.findByRole("heading", { name: "Mark this GSR done at 40%?" })).toBeInTheDocument();
    await updateGoal(pro.id, { progress: 80 });
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Mark done" }));
    const dialog = (await screen.findByRole("heading", { name: "Mark this GSR done at 65%?" })).closest("[role=dialog]") as HTMLElement;
    expect(within(dialog).getByText(/changed since this opened/)).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
    expect((await listPersonGsrs(RBA.company.id, jamie.id)).find((g) => g.id === gsr.id)?.status).not.toBe("complete");
    await user.click(within(dialog).getByRole("button", { name: "Mark done" }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(onDone.mock.calls[0][0]).toMatchObject({ status: "complete", gsr_score: 65 });
  });
});

describe("a signed-off review reads from its record on the Reviews tab and Home", () => {
  // Jamie's Q3 signed off at 70 for Monthly GSRs, with September now reading 88 live.
  async function signedOffAt70() {
    const pillar = await scoresGsrs();
    await lockSeptember(88);
    await createScore({ review_id: jamieReview.id, company_id: RBA.company.id, pillar_id: pillar.id, label: "Monthly GSRs, Q3 2026", target: 100, actual: 70 });
    await updateReview(jamieReview.id, { status: "complete", completed_at: new Date().toISOString(), reviewer_id: alex.id });
  }

  it("shows the signed-off figure on the person's Reviews tab, not a live tally", async () => {
    await signedOffAt70();
    renderWithHub(<PersonPage />, rbaAdmin, { path: `/people/${jamie.id}/reviews`, pattern: "/people/:profileId/:tab?" });
    const line = (await screen.findByText(`Monthly GSRs, ${q3.name}`)).parentElement!.parentElement as HTMLElement;
    expect(within(line).getByText("70%")).toBeInTheDocument();
    expect(within(line).getByText(`Across 1 locked-in month, as ${q3.name} was signed off.`)).toBeInTheDocument();
    expect(within(line).queryByText("88%")).not.toBeInTheDocument();
    expect(within(line).queryByText(/written into the review/)).not.toBeInTheDocument();
  });

  it("shows the signed-off figure on the person's Home", async () => {
    await signedOffAt70();
    const employee = makeHub("employee", RBA.company);
    expect(employee.profile.id).toBe(jamie.id);
    renderWithHub(<DashboardPage />, employee);
    const line = (await screen.findByText(`Monthly GSRs, ${q3.name}`)).parentElement!.parentElement as HTMLElement;
    expect(within(line).getByText("70%")).toBeInTheDocument();
    expect(within(line).getByText(`Across 1 locked-in month, as ${q3.name} was signed off.`)).toBeInTheDocument();
    expect(within(line).queryByText(/written into the review/)).not.toBeInTheDocument();
  });

  it("shows no GSR line for a review signed off before the company scored its GSRs", async () => {
    // Signed off with the pillars of the day, then the company adds Monthly GSRs and locks a month.
    await updateReview(jamieReview.id, { status: "complete", completed_at: new Date().toISOString(), reviewer_id: alex.id });
    await scoresGsrs();
    await lockSeptember(88);
    renderWithHub(<PersonPage />, rbaAdmin, { path: `/people/${jamie.id}/reviews`, pattern: "/people/:profileId/:tab?" });
    expect(await screen.findByText("Impact score")).toBeInTheDocument();
    expect(screen.queryByText(`Monthly GSRs, ${q3.name}`)).not.toBeInTheDocument();
    expect(screen.queryByText(/was signed off, so it was left out/)).not.toBeInTheDocument();
    expect(screen.queryByText("88%")).not.toBeInTheDocument();
  });

  it("shows the signed-off figure for a company on demand", async () => {
    setMockGsrMode(RBA.company.id, "on_demand");
    const pillar = await scoresGsrs();
    for (const [day, score] of [["2026-08-10", 70], ["2026-09-03", 90]] as const) {
      seedMockGsr({ company_id: RBA.company.id, employee_id: jamie.id, started_on: day, status: "complete", done_on: day, completed_at: `${day}T15:00:00.000Z`, gsr_score: score, reviewer_id: alex.id });
    }
    await createScore({ review_id: jamieReview.id, company_id: RBA.company.id, pillar_id: pillar.id, label: "GSRs, Q3 2026", target: 200, actual: 100 });
    await updateReview(jamieReview.id, { status: "complete", completed_at: new Date().toISOString(), reviewer_id: alex.id });
    renderWithHub(<PersonPage />, onDemandAdmin, { path: `/people/${jamie.id}/reviews`, pattern: "/people/:profileId/:tab?" });
    const line = (await screen.findByText(`GSRs, ${q3.name}`)).parentElement!.parentElement as HTMLElement;
    expect(within(line).getByText("50%")).toBeInTheDocument();
    expect(within(line).getByText(`Across 2 GSRs, as ${q3.name} was signed off.`)).toBeInTheDocument();
    expect(within(line).queryByText("80%")).not.toBeInTheDocument();
  });
});

describe("a scored review on demand lists only the GSRs that can still count", () => {
  it("lists no open GSR as not counted yet once the review is signed off", async () => {
    setMockGsrMode(RBA.company.id, "on_demand");
    const pillar = await scoresGsrs();
    seedMockGsr({ company_id: RBA.company.id, employee_id: jamie.id, started_on: "2026-08-10", status: "complete", done_on: "2026-08-10", completed_at: "2026-08-10T15:00:00.000Z", gsr_score: 70, reviewer_id: alex.id });
    seedMockGsr({ company_id: RBA.company.id, employee_id: jamie.id, started_on: "2026-09-14", status: "in_progress" });
    await createScore({ review_id: jamieReview.id, company_id: RBA.company.id, pillar_id: pillar.id, label: "GSRs, Q3 2026", target: 100, actual: 70 });
    await updateReview(jamieReview.id, { status: "complete", completed_at: new Date().toISOString(), reviewer_id: alex.id });
    renderQuarter(onDemandAdmin);
    const list = (await screen.findByRole("heading", { name: "The GSRs in this period" })).closest("section") as HTMLElement;
    expect(within(list).getByText("Done Aug 10, 2026")).toBeInTheDocument();
    expect(within(list).queryByText("Not counted yet")).not.toBeInTheDocument();
  });
});

describe("honest headings and month lines", () => {
  it("titles an open review's ring Score so far", async () => {
    renderQuarter();
    expect(await screen.findByRole("heading", { name: "Score so far" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Score" })).not.toBeInTheDocument();
  });

  it("reads a month signed off with no score as signed off, never as not locked in yet", async () => {
    await scoresGsrs();
    await lockSeptember(null);
    renderQuarter();
    const pillar = await pillarSection();
    expect(within(pillar).getByText("Signed off with no GSR score recorded")).toBeInTheDocument();
    expect(within(pillar).queryByText(/Not locked in yet/)).not.toBeInTheDocument();
    const months = screen.getByRole("heading", { name: "The months in this period" }).closest("section") as HTMLElement;
    expect(within(months).getByText(/Signed off, no GSR score recorded/)).toBeInTheDocument();
    expect(within(months).queryByText(/not locked in/)).not.toBeInTheDocument();
  });

  it("reads a month signed off with no score as signed off on the cycle page", async () => {
    await scoresGsrs();
    await lockSeptember(null);
    renderWithHub(<CyclePage />, rbaAdmin, { path: `/gsr/cycles/${september.id}`, pattern: "/gsr/cycles/:cycleId" });
    const row = (await screen.findByText("Jamie Fox")).closest("tr") as HTMLElement;
    expect(within(row).getByText("Signed off, no GSR score")).toBeInTheDocument();
    expect(within(row).queryByText("Not locked in")).not.toBeInTheDocument();
  });
});
