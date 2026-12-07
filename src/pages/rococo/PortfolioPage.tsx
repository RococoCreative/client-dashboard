// Rococo's home: the portfolio. Every company in the hub as a card carrying the signals to
// read before a client call (people, review cycle, library, financials, marketing) and the
// things that need a Rococo hand. Rococo admins land here with no company active; opening a
// company from a card switches the whole hub to that company's branding and nav. A company whose
// GSRs are on demand (0047) also shows this week's GSRs: how many were done and their average.
// Below the cards, a short list of the tools companies have asked for.
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Plus } from "lucide-react";
import Badge from "../../components/ui/Badge.tsx";
import Button from "../../components/ui/Button.tsx";
import EmptyState from "../../components/ui/EmptyState.tsx";
import Notice from "../../components/ui/Notice.tsx";
import Section from "../../components/ui/Section.tsx";
import SkeletonRows from "../../components/ui/SkeletonRows.tsx";
import PageHeader from "../../components/ui/PageHeader.tsx";
import Stat from "../../components/ui/Stat.tsx";
import Tabs from "../../components/ui/Tabs.tsx";
import SkeletonCard from "../../components/ui/SkeletonCard.tsx";
import NewCompanyDialog from "../../components/rococo/NewCompanyDialog.tsx";
import { eyebrowLabelClass, metaClass } from "../../components/ui/type.ts";
import { useHub } from "../../context/HubContext.tsx";
import { useAsync } from "../../hooks/useAsync.ts";
import { listAllDomains } from "../../services/companies.ts";
import { listInvitations } from "../../services/invitations.ts";
import { listCompanyReviews, listCycleOmissions, listCycles, listPillars, listScoresForReviews } from "../../services/gsr.ts";
import { listGsrsForLog } from "../../services/gsrOnDemand.ts";
import { windowFigures, windowRange } from "../../lib/gsr/onDemand.ts";
import { countedFor, countedGsrs } from "../../lib/gsr/gsrStanding.ts";
import { companyToday } from "../../lib/wins.ts";
import { listAllProfiles, listCompanyProfiles } from "../../services/profiles.ts";
import { listAllConnectorRequests } from "../../services/connectorRequests.ts";
import { CONNECTORS } from "../../lib/connectors.ts";
import { listSops } from "../../services/sops.ts";
import { listSnapshots } from "../../services/financials.ts";
import { listCampaigns } from "../../services/marketing.ts";
import { averageScore, weightTotal } from "../../lib/gsr/scoring.ts";
import { scoreOfRecord } from "../../lib/gsr/history.ts";
import { cycleProgress, cycleRoster, cyclesInPlay } from "../../lib/gsr/cycles.ts";
import { deriveSnapshot, periodLabel } from "../../lib/financials.ts";
import { liveCampaignTotals } from "../../lib/marketing.ts";
import { hasAccount } from "../../lib/people.ts";
import { THEMES } from "../../lib/theme.ts";
import { displayName, formatDate, formatMoney, formatNumber, formatPercent, pluralize } from "../../lib/format.ts";
import { errorMessage } from "../../lib/errors.ts";
import { isCompanyAdminRole } from "../../lib/people.ts";
import type { Company, CompanyDomain, FinancialSnapshot, ReviewCycle } from "../../types/database.ts";
import { PORTFOLIO_TABS } from "./portfolioTabs.ts";

interface CompanySummary {
  company: Company;
  domains: string[];
  people: number;
  // Active people who have never signed in. They are on the roster all the same.
  notSignedIn: number;
  admins: number;
  cycles: ReviewCycle[];
  reviewsComplete: number;
  reviewsTotal: number;
  teamScore: number | null;
  pillarTotal: number;
  publishedSops: number;
  lastSopUpdate: string | null;
  latestSnapshot: FinancialSnapshot | null;
  liveCampaigns: number;
  liveBudget: number;
  liveSpend: number;
  liveUnbudgeted: number;
  pendingInvites: number;
  alerts: string[];
  // A company on demand only: the GSRs done this week, in its own time zone, and their average.
  gsrWeek: { done: number; average: number | null } | null;
}

// This week's GSRs for a company on demand, Monday to Sunday by the company's own date, counted by
// the GSRs log's rule for someone who runs the company (countedFor): every GSR the week read returns.
async function gsrWeekOf(company: Company): Promise<{ done: number; average: number | null }> {
  const range = windowRange("week", companyToday(company.time_zone));
  const { done, average } = windowFigures(countedGsrs(await listGsrsForLog(company.id, range), countedFor(true, [], null)), range);
  return { done, average };
}

async function summarize(company: Company, domains: CompanyDomain[]): Promise<CompanySummary> {
  const [people, cycles, reviews, pillars, sops, snapshots, campaigns, invitations, omissions, gsrWeek] = await Promise.all([
    listCompanyProfiles(company.id),
    listCycles(company.id),
    listCompanyReviews(company.id),
    listPillars(company.id),
    listSops(company.id),
    company.manual_financials ? listSnapshots(company.id) : Promise.resolve([] as FinancialSnapshot[]),
    listCampaigns(company.id),
    listInvitations(company.id),
    listCycleOmissions(company.id),
    company.gsr_mode === "on_demand" ? gsrWeekOf(company) : Promise.resolve(null),
  ]);
  const active = people.filter((p) => p.is_active);
  // A cycle covers the whole active roster, signed in or not, plus anyone deactivated since whose
  // review in it was signed off, less anyone an admin omitted from it (cycleRoster), so the
  // fraction counts the same people the cycle page does.
  const admins = active.filter((p) => isCompanyAdminRole(p.role));
  // Every cycle with reviews still owed, not one of them: a monthly Goal Setting Review runs
  // inside a quarterly scored review, and a cycle stays open after its period until an admin
  // closes it. Reading fewer reports finished reviews as missing. The same set the company
  // dashboard reads.
  // Read by the company's own date, never the Rococo admin's device clock.
  const liveCycles = cyclesInPlay(cycles, companyToday(company.time_zone));
  const rosters = new Map(liveCycles.map((c) => [c.id, cycleRoster(people, reviews, c.id, omissions)]));
  const cycleReviews = reviews.filter((r) => r.cycle_id !== null && (rosters.get(r.cycle_id)?.some((p) => p.id === r.employee_id) ?? false));
  const scores = cycleReviews.length > 0 ? await listScoresForReviews(cycleReviews.map((r) => r.id)) : [];
  // A monthly cycle carries no scores by design, so only scored cycles reach the team score.
  const scoredIds = new Set(liveCycles.filter((c) => c.cadence !== "monthly").map((c) => c.id));
  const teamScore = averageScore(
    cycleReviews
      .filter((r) => r.cycle_id !== null && scoredIds.has(r.cycle_id))
      .map((r) => {
        // The review's score of record (scoreOfRecord): signed off, scored, never a month.
        const own = scores.filter((s) => s.review_id === r.id);
        return scoreOfRecord(r, liveCycles.find((c) => c.id === r.cycle_id) ?? null, pillars, own)?.overall ?? null;
      }),
  );
  const published = sops.filter((s) => s.status === "published");
  const lastSop = [...sops].sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))[0] ?? null;
  const months = snapshots.filter((s) => s.period_type === "month").sort((a, b) => b.period_start.localeCompare(a.period_start));
  const latestSnapshot = months[0] ?? snapshots[0] ?? null;
  // Read the way the company's own Marketing board and dashboard read it, so the card never
  // shows a company over budget that its own screens show at half.
  const marketing = liveCampaignTotals(campaigns);
  const pending = invitations.filter((i) => !i.accepted_at);
  const ownDomains = domains.filter((d) => d.company_id === company.id).map((d) => d.domain);
  const pillarTotal = weightTotal(pillars);

  const alerts: string[] = [];
  if (admins.length === 0) alerts.push("No admin yet");
  if (ownDomains.length === 0) alerts.push("No sign-in domain");
  if (liveCycles.length === 0) alerts.push("No open review cycle");
  if (pillars.length === 0) alerts.push("No GSR pillars");
  else if (pillarTotal !== 100) alerts.push(`Pillar weights total ${formatNumber(pillarTotal)}%`);
  if (pending.length > 0) alerts.push(pluralize(pending.length, "invitation pending", "invitations pending"));
  if (published.length === 0) alerts.push("No published SOPs");
  if (company.manual_financials && !latestSnapshot) alerts.push("No financials yet");

  return {
    company,
    domains: ownDomains,
    people: active.length,
    notSignedIn: active.filter((p) => !hasAccount(p)).length,
    admins: admins.length,
    cycles: liveCycles,
    // Both halves counted over the same set: every live cycle owes a review for everybody in
    // it. Summing completes across cycles against a single roster could otherwise print a
    // fraction above one on the portfolio card.
    ...liveCycles.reduce(
      (sum, c) => {
        const own = cycleProgress(rosters.get(c.id) ?? [], cycleReviews, c.id);
        return { reviewsComplete: sum.reviewsComplete + own.complete, reviewsTotal: sum.reviewsTotal + own.total };
      },
      { reviewsComplete: 0, reviewsTotal: 0 },
    ),
    teamScore,
    pillarTotal,
    publishedSops: published.length,
    lastSopUpdate: lastSop?.updated_at ?? null,
    latestSnapshot,
    liveCampaigns: marketing.live.length,
    liveBudget: marketing.budget,
    liveSpend: marketing.spend,
    liveUnbudgeted: marketing.unbudgeted,
    pendingInvites: pending.length,
    alerts,
    gsrWeek,
  };
}

function Signal({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <dt className={eyebrowLabelClass}>{label}</dt>
      <dd className="tnum mt-0.5 text-sm font-medium text-ink">{value}</dd>
      {hint ? <dd className="truncate text-[12.5px] text-ink-2" title={hint}>{hint}</dd> : null}
    </div>
  );
}

// "$9.5K of $17K · 1 with no budget set": spend against budget over the budgeted campaigns,
// and the ones with no budget named apart rather than added to the spend.
function marketingHint(summary: CompanySummary): string | undefined {
  const parts: string[] = [];
  if (summary.liveBudget > 0) parts.push(`${formatMoney(summary.liveSpend, true)} of ${formatMoney(summary.liveBudget, true)}`);
  if (summary.liveUnbudgeted > 0) parts.push(`${summary.liveUnbudgeted} with no budget set`);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

// The "Tool requests" list: what each company has asked for from the Connections catalog, newest
// first. It loads on its own, so a failed read costs this section and never the cards above.
// Names come from every profile a Rococo admin can read, and a request made on a company's behalf
// by Rococo staff is marked so. Someone deleted, or not found, reads as no longer listed.
const TOOL_NAMES = new Map(CONNECTORS.map((c) => [c.key, c.name]));

function ToolRequests({ companies }: { companies: Company[] }) {
  const state = useAsync(async () => {
    const [requests, people] = await Promise.all([listAllConnectorRequests(), listAllProfiles()]);
    const byId = new Map(people.map((p) => [p.id, p]));
    return [...requests]
      .sort((a, b) => b.requested_at.localeCompare(a.requested_at))
      .map((r) => ({ request: r, person: r.requested_by ? byId.get(r.requested_by) ?? null : null }));
  }, []);
  const companyName = new Map(companies.map((c) => [c.id, c.name]));
  return (
    <Section title="Tool requests" description="Tools companies have asked for from their Connections catalog." className="mt-6">
      {state.error ? (
        <p className="text-sm text-danger">{state.error}</p>
      ) : !state.data ? (
        <SkeletonRows rows={3} />
      ) : state.data.length === 0 ? (
        <p className="text-sm text-ink-2">No tool requests yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {state.data.map(({ request, person }) => (
            <li key={request.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">{TOOL_NAMES.get(request.connector_key) ?? request.connector_key}</p>
                <p className={metaClass}>{companyName.get(request.company_id) ?? "Unknown company"}</p>
              </div>
              <p className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-ink-2">
                {person ? displayName(person) : "someone no longer listed"}
                {person?.is_rococo_admin ? <Badge tone="accent">Rococo</Badge> : null}
                <span aria-hidden>·</span>
                <span className="tnum">{formatDate(request.requested_at)}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

// The signals' columns from a small screen up, by how many signals a card carries. Written out so
// Tailwind sees each class whole.
const SIGNAL_COLUMNS: Record<number, string> = { 4: "sm:grid-cols-4", 5: "sm:grid-cols-5", 6: "sm:grid-cols-6" };

function CompanyCard({ summary, onEnter }: { summary: CompanySummary; onEnter: (path: string) => void }) {
  const { company, cycles, latestSnapshot } = summary;
  const theme = THEMES[company.theme_key];
  const derived = latestSnapshot ? deriveSnapshot(latestSnapshot) : null;
  return (
    <li className="rounded-lg border border-line bg-surface p-4 shadow-xs sm:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {/* The tenant's own accent as a swatch: data about their theme, not our styling. */}
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: theme.accent }} aria-hidden />
          <div className="min-w-0">
            <h2 className="font-display text-xl text-heading">{company.name}</h2>
            <p className={`truncate ${metaClass}`}>
              {company.slug} · {summary.domains.length > 0 ? summary.domains.join(", ") : "invitation only"} · {theme.label} theme
            </p>
          </div>
        </div>
        {/* Quiet on each card, so New company stays the page's one primary action. */}
        <Button size="sm" variant="secondary" onClick={() => onEnter("/")}>
          Open hub <ArrowRight size={14} aria-hidden />
        </Button>
      </header>

      <dl className={`mt-5 grid grid-cols-2 gap-4 ${SIGNAL_COLUMNS[4 + (company.manual_financials ? 1 : 0) + (summary.gsrWeek ? 1 : 0)]}`}>
        <Signal label="People" value={String(summary.people)} hint={pluralize(summary.admins, "admin")} />
        <Signal
          label={cycles.length > 1 ? "Review cycles" : "Review cycle"}
          value={cycles.length > 0 ? `${summary.reviewsComplete}/${summary.reviewsTotal} complete` : "None open"}
          hint={
            cycles.length > 0
              ? `${cycles.map((c) => c.name).join(" · ")}${summary.teamScore !== null ? ` · team ${summary.teamScore}` : ""}`
              : undefined
          }
        />
        {summary.gsrWeek ? (
          <Signal
            label="GSRs this week"
            value={`${summary.gsrWeek.done} done`}
            hint={summary.gsrWeek.average === null ? "No average yet" : `Average ${summary.gsrWeek.average}`}
          />
        ) : null}
        <Signal label="SOP library" value={pluralize(summary.publishedSops, "published SOP")} hint={summary.lastSopUpdate ? `Updated ${formatDate(summary.lastSopUpdate)}` : "Nothing yet"} />
        {company.manual_financials ? (
          <Signal
            label="Financials"
            value={latestSnapshot ? formatMoney(latestSnapshot.revenue, true) : "-"}
            hint={latestSnapshot && derived ? `${periodLabel(latestSnapshot.period_type, latestSnapshot.period_start)} · ${formatPercent(derived.netMargin, 1)} net` : "No periods yet"}
          />
        ) : null}
        <Signal
          label="Marketing"
          value={pluralize(summary.liveCampaigns, "live campaign")}
          hint={marketingHint(summary)}
        />
      </dl>

      {summary.alerts.length > 0 ? (
        <ul className="mt-4 flex flex-wrap gap-1.5" aria-label={`Needs attention at ${company.name}`}>
          {summary.alerts.map((alert) => (
            <li key={alert}>
              <Badge tone="warning">{alert}</Badge>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-[12.5px] text-success">Nothing needs your hand.</p>
      )}

      <footer className="mt-4 flex flex-wrap gap-1 border-t border-line pt-3">
        {[
          ["/people", "People"],
          ["/gsr", "GSRs"],
          ["/reviews", "Reviews"],
          ["/resources/sops", "Resources"],
          ...(company.manual_financials ? [["/financials", "Financials"]] : []),
          ["/settings/company", "Settings"],
        ].map(([path, label]) => (
          <Button key={path} variant="ghost" size="sm" onClick={() => onEnter(path)}>
            {label}
          </Button>
        ))}
      </footer>
    </li>
  );
}

export default function PortfolioPage() {
  const { companies, setActiveCompanyId, refreshCompanies } = useHub();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const companyKey = companies.map((c) => c.id).join(",");

  const state = useAsync(async () => {
    const domains = await listAllDomains();
    return Promise.all(companies.map((company) => summarize(company, domains)));
  }, [companyKey]);

  function enter(companyId: string, path: string) {
    setActiveCompanyId(companyId);
    navigate(path);
  }

  const summaries = state.data ?? [];
  const totals = {
    people: summaries.reduce((sum, s) => sum + s.people, 0),
    notSignedIn: summaries.reduce((sum, s) => sum + s.notSignedIn, 0),
    openCycles: summaries.filter((s) => s.cycles.length > 0).length,
    pending: summaries.reduce((sum, s) => sum + s.pendingInvites, 0),
    attention: summaries.filter((s) => s.alerts.length > 0).length,
  };

  return (
    <>
      <PageHeader
        eyebrow="Rococo Creative"
        title="Portfolio"
        description="Every company in the hub and what needs your hand. Open a company to see exactly what its admins see."
        actions={<Button size="sm" onClick={() => setCreating(true)}><Plus size={14} aria-hidden /> New company</Button>}
      />
      <Tabs items={PORTFOLIO_TABS} />

      {state.error ? <Notice tone="error" className="mb-4">{state.error}</Notice> : null}
      {refreshError ? <Notice tone="error" className="mb-4">{refreshError}</Notice> : null}

      {!state.data && !state.error ? (
        <div className="grid gap-4"><SkeletonCard /><SkeletonCard /><SkeletonCard /></div>
      ) : !state.data ? null : companies.length === 0 ? (
        <EmptyState eyebrow="Portfolio" title="No companies yet" body="Create the first company, set its theme and sign-in domain, and invite its owner." action={<Button variant="secondary" onClick={() => setCreating(true)}>New company</Button>} />
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
            <Stat label="Companies" value={companies.length} hint={pluralize(totals.attention, "needs attention", "need attention")} />
            <Stat label="People" value={totals.people} hint={totals.notSignedIn > 0 ? `Active people, ${totals.notSignedIn} not signed in yet` : "Active people across the hub"} />
            <Stat label="Open cycles" value={totals.openCycles} hint={`of ${companies.length} companies`} />
            <Stat label="Pending invitations" value={totals.pending} />
          </div>
          <ul className="space-y-4">
            {summaries.map((summary) => (
              <CompanyCard key={summary.company.id} summary={summary} onEnter={(path) => enter(summary.company.id, path)} />
            ))}
          </ul>
          <ToolRequests companies={companies} />
        </>
      )}

      {creating ? (
        <NewCompanyDialog
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            refreshCompanies().catch((err: unknown) => setRefreshError(errorMessage(err)));
          }}
        />
      ) : null}
    </>
  );
}
