// One score of record on every screen that averages a team, and the company's own date on the
// cycle cards. Home's team score, the Reviews list's team column and the Rococo portfolio's team
// figure each read a review's number through scoreOfRecord, so a locked month that carries frozen
// rows is never averaged in as a review. And a cycle reads as ended by the company's date, not the
// viewer's device clock. A review whose pillars carry no weight has no score and says so, never
// that it was normalized. Same mocked data layer as pages.test.tsx; the file puts back what it changes.
import { screen, within } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("../services/directory.ts", () => import("../test/mocks/directory.ts"));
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
vi.mock("../services/projects.ts", () => import("../test/mocks/projects.ts"));
vi.mock("../services/scorecards.ts", () => import("../test/mocks/scorecards.ts"));
vi.mock("../services/projectAssignments.ts", () => import("../test/mocks/projectAssignments.ts"));
vi.mock("../services/reviewProjectNotes.ts", () => import("../test/mocks/reviewProjectNotes.ts"));
vi.mock("../services/connections.ts", () => import("../test/mocks/connections.ts"));
vi.mock("../services/connectorRequests.ts", () => import("../test/mocks/connectorRequests.ts"));
vi.mock("../services/externalLinks.ts", () => import("../test/mocks/externalLinks.ts"));
vi.mock("../services/focusTopics.ts", () => import("../test/mocks/focusTopics.ts"));
vi.mock("../services/divisions.ts", () => import("../test/mocks/divisions.ts"));
vi.mock("../services/tasks.ts", () => import("../test/mocks/tasks.ts"));
vi.mock("../services/capabilities.ts", () => import("../test/mocks/capabilities.ts"));
vi.mock("../services/wins.ts", () => import("../test/mocks/wins.ts"));
vi.mock("../services/sync.ts", () => import("../test/mocks/sync.ts"));
vi.mock("../services/reports.ts", () => import("../test/mocks/reports.ts"));
vi.mock("../services/audit.ts", () => import("../test/mocks/audit.ts"));

import { renderWithHub } from "../test/renderWithHub.tsx";
import { createScore, deleteScore, ensureReview, listPillars, updatePillar, updateReview } from "../services/gsr.ts";
import { COMPANIES, KLASIK, makeHub } from "../test/fixtures.ts";
import type { ReviewScore } from "../types/database.ts";
import DashboardPage from "./DashboardPage.tsx";
import CyclesPage from "./gsr/CyclesPage.tsx";
import PortfolioPage from "./rococo/PortfolioPage.tsx";
import ReviewPage from "./gsr/ReviewPage.tsx";

const admin = makeHub("admin");
const september = KLASIK.cycles.find((c) => c.cadence === "monthly" && c.status === "open")!;
const q3 = KLASIK.cycles.find((c) => c.cadence === "quarterly" && c.status === "open")!;
const sam = KLASIK.profiles.find((p) => p.full_name === "Sam Ortega")!;
const riley = KLASIK.profiles.find((p) => p.full_name === "Riley Park")!;
const samsMonth = KLASIK.reviews.find((r) => r.cycle_id === september.id && r.employee_id === sam.id)!;
const FIXTURE_NOW = new Date("2026-09-15T12:00:00.000Z");

const added: ReviewScore[] = [];
let rileysQuarterId = "";

// Riley's Q3 review signed off at 70 (Deliverables 70, Brand Impact 80, Character & Values 60, on
// Klasik's 50/25/25), and Sam's September locked in at 43 with frozen rows that would read 100 as a
// review. Counted as a review, the month would lift the team to 85; the team score is 70.
beforeAll(async () => {
  const pillars = await listPillars(KLASIK.company.id);
  const pillar = (name: string) => pillars.find((p) => p.name === name)!.id;
  const rows = async (reviewId: string, deliv: number, brand: number, values: number) => {
    added.push(await createScore({ review_id: reviewId, company_id: KLASIK.company.id, pillar_id: pillar("Deliverables"), label: "Jobs closed", target: 10, actual: deliv }));
    added.push(await createScore({ review_id: reviewId, company_id: KLASIK.company.id, pillar_id: pillar("Brand Impact"), criterion_id: "c-brand", rating: brand }));
    added.push(await createScore({ review_id: reviewId, company_id: KLASIK.company.id, pillar_id: pillar("Character & Values"), criterion_id: "c-values", rating: values }));
  };
  const quarter = await ensureReview(q3.id, KLASIK.company.id, riley.id);
  rileysQuarterId = quarter.id;
  await rows(quarter.id, 7, 4, 3);
  await updateReview(quarter.id, { status: "complete", completed_at: FIXTURE_NOW.toISOString() });
  await rows(samsMonth.id, 10, 5, 5);
  await updateReview(samsMonth.id, { status: "complete", completed_at: FIXTURE_NOW.toISOString(), gsr_score: 43 });
});

afterAll(async () => {
  await updateReview(samsMonth.id, { status: samsMonth.status, completed_at: null });
  await updateReview(rileysQuarterId, { status: "not_started", completed_at: null });
  for (const row of added) await deleteScore(row.id);
});

describe("a team score never counts a locked month", () => {
  it("on an admin's Home", async () => {
    renderWithHub(<DashboardPage />, admin);
    const tile = (await screen.findByText("Team score")).parentElement as HTMLElement;
    expect(await within(tile).findByText("70")).toBeInTheDocument();
  });

  it("on the Reviews list", async () => {
    renderWithHub(<CyclesPage section="reviews" />, admin, { path: "/reviews", pattern: "/reviews" });
    const row = (await screen.findByRole("heading", { name: q3.name })).closest("a") as HTMLElement;
    expect(within(row).getByText("Team").nextElementSibling).toHaveTextContent(/^70$/);
  });

  it("on the Rococo portfolio", async () => {
    renderWithHub(<PortfolioPage />, { ...makeHub("rococo", null), companies: COMPANIES }, { path: "/rococo", pattern: "/rococo" });
    const card = (await screen.findByRole("heading", { name: KLASIK.company.name })).closest("li") as HTMLElement;
    expect(await within(card).findByText(/ · team 70$/)).toBeInTheDocument();
  });
});

describe("a cycle card on an admin's Home", () => {
  it("reads the period as over by the company's date, not the device clock", async () => {
    // 02:00 UTC on October 1 is still September 30 in New York, where Klasik keeps its time.
    vi.setSystemTime(new Date("2026-10-01T02:00:00.000Z"));
    try {
      renderWithHub(<DashboardPage />, admin);
      const card = (await screen.findByRole("heading", { name: september.name })).closest("section") as HTMLElement;
      expect(within(card).getByText(/complete/)).not.toHaveTextContent("Period ended");
    } finally {
      vi.setSystemTime(FIXTURE_NOW);
    }
  });
});

describe("a review whose pillars carry no weight", () => {
  it("shows no score and makes no claim that scores are normalized", async () => {
    const casey = KLASIK.profiles.find((p) => p.full_name === "Casey Nguyen")!;
    const review = await ensureReview(q3.id, KLASIK.company.id, casey.id);
    const pillars = await listPillars(KLASIK.company.id);
    for (const p of pillars) await updatePillar(p.id, { weight: 0 });
    try {
      renderWithHub(<ReviewPage />, admin, { path: `/reviews/${review.id}`, pattern: "/reviews/:reviewId" });
      expect(await screen.findByText("No pillar carries any weight, so this review has no score. Set the pillar weights in GSR settings.")).toBeInTheDocument();
      expect(screen.queryByText(/Scores are normalized/)).not.toBeInTheDocument();
    } finally {
      for (const p of pillars) await updatePillar(p.id, { weight: p.weight });
    }
  });
});
