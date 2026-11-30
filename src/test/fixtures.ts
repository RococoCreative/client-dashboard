// Deterministic sample data for three companies, used by the page tests (vitest) and by the
// browser preview harness. Every name here is fictional. Generated once at module load so
// ids are stable across a run.
import type { Session } from "@supabase/supabase-js";
import type { HubValue } from "../context/HubContext.tsx";
import type { AuditEvent, Company, CompanyConnection, CompanyDivision, CompanyDomain, CompanyGoal, CompensationItem, CycleOmission, DeliverableCategory, DeliverableTask, EmployeeDeliverable, EmployeeFinancial, EmployeeKpi, ExternalLink, FinancialSnapshot, FocusTopic, Goal, GoalNote, GoalPrivate, Gsr, GsrCriterion, GsrPillar, ImpactScore, Invitation, JobRole, JobRoleGoal, MarketingCampaign, MetricEntry, MilestoneKind, MilestoneStatus, Profile, Project, ProjectAssignment, ProjectMilestone, Resource, ResourceKind, Review, ReviewCycle, ReviewProjectNote, ReviewScore, Role, RoleMetric, ScoringType, Sop, SopAttachment, SopCategory, SopDocJson, SopSignoff, SopStatus, SopVersion, SyncRecord, SyncRun, SyncSource, Task, TaskStep, Win } from "../types/database.ts";
import type { FieldMapEntry, ParsedValue, SyncProvider, TargetModule } from "../../supabase/functions/_shared/sync/types.ts";
import { buildRecordKey } from "../../supabase/functions/_shared/sync/keys.ts";
import { MODULE_KEYS } from "../lib/modules.ts";
import { isCompanyAdminRole, isLeadRole } from "../lib/people.ts";
import { meets } from "../lib/capabilities.ts";
import { mockCapabilityMap } from "./mocks/capabilities.ts";
import { applyDenseLoad } from "./denseLoad.ts";
import { applyOnDemandDemo } from "./onDemandDemo.ts";
import { actingPerson } from "./actingPerson.ts";

const NOW = "2026-09-01T12:00:00.000Z";
const EARLIER = "2026-08-04T15:30:00.000Z";
// A sync that is running now started a moment before the clock the suite runs at
// (src/test/setup.ts); one marked running for longer than the stale window reads as cut off.
const RUN_STARTED = "2026-09-15T11:58:00.000Z";

export const COMPANIES: Company[] = [
  { id: "co-kingdom", slug: "kingdom", name: "Kingdom Custom Construction", theme_key: "kingdom", logo_url: null, modules: [...MODULE_KEYS], time_zone: "America/New_York", wins_home_days: null, manual_financials: true, gsr_mode: "periods", created_at: NOW, updated_at: NOW },
  { id: "co-klasik", slug: "klasik", name: "Klasik Construction", theme_key: "klasik", logo_url: null, modules: [], time_zone: "America/New_York", wins_home_days: null, manual_financials: true, gsr_mode: "periods", created_at: NOW, updated_at: NOW },
  // RBA has the task tracker on and nothing else.
  { id: "co-rba", slug: "rba", name: "RBA Projects", theme_key: "rba", logo_url: null, modules: ["tasks"], time_zone: "America/New_York", wins_home_days: null, manual_financials: true, gsr_mode: "periods", created_at: NOW, updated_at: NOW },
];

export const DOMAINS: CompanyDomain[] = [
  { domain: "kingdomcustomconstruction.com", company_id: "co-kingdom", created_at: NOW },
  { domain: "beklasik.com", company_id: "co-klasik", created_at: NOW },
  { domain: "rbaprojects.com", company_id: "co-rba", created_at: NOW },
];

interface PersonSpec { name: string; title: string; role: Role }
interface PillarSpec { name: string; weight: number; type: ScoringType; description: string; criteria: string[] }
interface SopSpec { title: string; category: string; summary: string; status: SopStatus; tags?: string[] }
interface ResourceSpec { title: string; kind: ResourceKind; tags: string[]; url: string | null }
interface CompanySpec {
  domain: string;
  cadence: ReviewCycle["cadence"];
  people: PersonSpec[];
  pillars: PillarSpec[];
  sops: SopSpec[];
  resources: ResourceSpec[];
  companyGoals: Array<{ name: string; target: string; current: string; hit: boolean }>;
  projects?: Array<{ name: string; reference: string; notes: string | null; milestones: Array<{ title: string; kind: MilestoneKind; target_date: string | null; completed_on: string | null; status?: MilestoneStatus; responsible?: number }> }>;
  wins?: Array<{ title: string; won_on: string; project?: number; archived?: boolean }>;
  // Seeds the sample tasks (RBA and Kingdom).
  tasks?: boolean;
  sync?: SyncSpec[];
  links?: Array<Omit<ExternalLink, "id" | "company_id" | "created_by" | "updated_by" | "created_at" | "updated_at">>;
}
// A data source and how its last sync went: never run, running now, failed after a good run, or
// succeeded. Records belong to the last good run.
interface SyncSpec {
  name: string;
  provider: SyncProvider;
  target_module: TargetModule;
  outcome: "never" | "running" | "failed" | "succeeded";
  stale_after_hours: number | null;
  last_error?: string;
  field_map: FieldMapEntry[];
  record_key: string[];
  records: Array<Record<string, ParsedValue>>;
}

function field(header: string, key: string, type: FieldMapEntry["type"], extra: Partial<FieldMapEntry> = {}): FieldMapEntry {
  return { header, key, label: header, type, unit: null, required: false, ...extra };
}

const SPECS: Record<string, CompanySpec> = {
  "co-klasik": {
    domain: "beklasik.com",
    cadence: "monthly",
    people: [
      { name: "Jordan Vale", title: "Owner", role: "admin" },
      { name: "Sam Ortega", title: "Production Manager", role: "employee" },
      { name: "Riley Park", title: "Project Manager", role: "employee" },
      { name: "Casey Nguyen", title: "Office Manager", role: "employee" },
    ],
    pillars: [
      { name: "Deliverables", weight: 50, type: "deliverables", description: "Target vs actual on the deliverable groups agreed for the period.", criteria: [] },
      { name: "Brand Impact", weight: 25, type: "rating", description: "How fully the person lives the brand pillars, rated 1 to 5.", criteria: ["DNA", "Identity", "Mission", "Company Vision", "Culture Vision"] },
      { name: "Character & Values", weight: 25, type: "rating", description: "How fully the person lives the core values, rated 1 to 5.", criteria: ["Curiosity", "Integrity", "Competency", "Tenacity", "Community & Entrepreneurship"] },
    ],
    sops: [
      { title: "Jobsite safety walk", category: "safety", summary: "Daily walk before crews start, with the checklist and photo log.", status: "published", tags: ["Daily", "Site"] },
      { title: "Pre-construction handoff", category: "process", summary: "What sales hands to production and how the kickoff meeting runs.", status: "published" },
      { title: "Client change order", category: "client", summary: "Pricing, approval, and documentation for any scope change.", status: "published", tags: ["Pricing"] },
      { title: "Weekly invoicing", category: "admin", summary: "Draws, lien waivers, and the Friday send.", status: "draft" },
    ],
    resources: [
      { title: "Change order template", kind: "template", tags: ["client", "forms"], url: "https://example.com/change-order" },
      { title: "Brand and culture deck", kind: "doc", tags: ["culture", "onboarding"], url: "https://example.com/brand" },
      { title: "Punch list walkthrough video", kind: "video", tags: ["field", "quality"], url: "https://example.com/video" },
    ],
    companyGoals: [
      { name: "Closed sales", target: "$10M", current: "$6.4M", hit: false },
      { name: "Gross margin", target: "28%", current: "29.1%", hit: true },
      { name: "Google reviews", target: "40", current: "31", hit: false },
    ],
  },
  "co-kingdom": {
    domain: "kingdomcustomconstruction.com",
    tasks: true,
    cadence: "monthly",
    people: [
      { name: "Marcus Lee", title: "Owner", role: "owner" },
      { name: "Dana Whitfield", title: "Superintendent", role: "employee" },
      { name: "Theo Brandt", title: "Estimator", role: "employee" },
      { name: "Priya Natarajan", title: "Project Coordinator", role: "employee" },
      // Added last so every earlier id (kingdom-user-1 to 4) and everything built on them holds.
      { name: "Avery Stone", title: "Office Manager", role: "admin" },
      { name: "Jules Carter", title: "Field Manager", role: "manager" },
    ],
    pillars: [
      { name: "Field Execution", weight: 25, type: "rating", description: "Quality and pace of work on site.", criteria: ["Field Execution"] },
      { name: "Safety", weight: 25, type: "rating", description: "Safe practices, near-miss reporting, PPE, housekeeping.", criteria: ["Safety"] },
      { name: "Client Communication", weight: 25, type: "rating", description: "Responsiveness, clarity, and expectation setting.", criteria: ["Client Communication"] },
      { name: "Quality", weight: 25, type: "rating", description: "Finish quality, punch-list discipline, rework avoided.", criteria: ["Quality"] },
    ],
    sops: [
      { title: "Selections approval", category: "client", summary: "How allowances and selections get confirmed before ordering.", status: "published" },
      { title: "Foundation inspection", category: "field", summary: "Hold points and who calls the inspector.", status: "published" },
      { title: "Fall protection", category: "safety", summary: "Anchor points, harness checks, and roof edges.", status: "published" },
    ],
    resources: [
      { title: "Estimating workbook guide", kind: "doc", tags: ["estimating", "pricing"], url: "https://example.com/estimating" },
      { title: "Client welcome packet", kind: "template", tags: ["client", "onboarding"], url: "https://example.com/welcome" },
    ],
    companyGoals: [
      { name: "Homes delivered", target: "6", current: "4", hit: false },
      { name: "Net promoter score", target: "70", current: "74", hit: true },
    ],
    projects: [
      {
        name: "Sample job 101",
        reference: "101",
        notes: null,
        milestones: [
          { title: "Contract signed", kind: "milestone", target_date: "2026-08-01", completed_on: "2026-07-30", responsible: 0 },
          { title: "Welcome letter sent", kind: "letter", target_date: "2026-08-05", completed_on: "2026-08-04" },
          { title: "Framing complete", kind: "milestone", target_date: "2026-10-02", completed_on: null, status: "in_progress", responsible: 1 },
          { title: "Final walkthrough", kind: "milestone", target_date: "2026-11-20", completed_on: null },
        ],
      },
      {
        name: "Sample job 102",
        reference: "102",
        notes: "Illustrative sample project.",
        milestones: [
          { title: "Permit approved", kind: "milestone", target_date: "2026-09-25", completed_on: null },
          { title: "Foundation poured", kind: "milestone", target_date: "2026-10-15", completed_on: null },
        ],
      },
    ],
    wins: [
      { title: "Sample win 1", won_on: "2026-09-12" },
      { title: "Sample win 2", won_on: "2026-09-05" },
      { title: "Sample win 3", won_on: "2026-08-28" },
      { title: "Sample win 4", won_on: "2026-08-20", project: 0 },
      { title: "Sample win 5", won_on: "2026-08-11", archived: true },
      { title: "Sample win 6", won_on: "2026-07-30" },
      { title: "Sample win 7", won_on: "2026-07-15" },
    ],
    // Links to the company's own outside tools, all plainly samples on example.com. The third is
    // for admins only; the fourth is a view flagged as a public share, so it may be embedded.
    links: [
      { nav_group: "sales_finance", label: "Sample sales board", url: "https://example.com/monday/sample-sales-board", provider: "monday", audience: "everyone", destination_note: "The sales CRM board. Monday asks you to sign in.", embed_url: null, embed_is_public: false, sort_order: 1 },
      { nav_group: "production", label: "Sample production board", url: "https://example.com/monday/sample-production-board", provider: "monday", audience: "everyone", destination_note: "Open tasks for active jobs.", embed_url: null, embed_is_public: false, sort_order: 1 },
      { nav_group: "home", label: "Sample owner report", url: "https://example.com/reports/sample-owner", provider: "other", audience: "admins", destination_note: "For admins only.", embed_url: null, embed_is_public: false, sort_order: 1 },
      { nav_group: "production", label: "Sample schedule view", url: "https://example.com/monday/sample-schedule", provider: "monday", audience: "everyone", destination_note: null, embed_url: "https://example.com/embed/sample-schedule", embed_is_public: true, sort_order: 2 },
    ],
    // One source in each state a source can show, all plainly samples.
    sync: [
      {
        name: "Sample sales tab",
        provider: "google_sheets",
        target_module: "sales_reporting",
        outcome: "succeeded",
        stale_after_hours: null,
        field_map: [
          field("Job", "job", "text", { required: true }),
          field("Contract amount", "contract_amount", "currency", { unit: "USD" }),
          field("Margin", "margin", "percent"),
          field("Units", "units", "number"),
          field("Signed on", "signed_on", "date"),
          field("Notes", "notes", "text"),
        ],
        record_key: ["job"],
        records: [
          { job: "Sample job 101", contract_amount: 250000, margin: 0.25, units: 3, signed_on: "2026-08-14", notes: "Sample note" },
          { job: "Sample job 102", contract_amount: null, margin: null, units: null, signed_on: null, notes: null },
        ],
      },
      {
        name: "Sample financial tab",
        provider: "google_sheets",
        target_module: "financial_reporting",
        outcome: "failed",
        stale_after_hours: null,
        last_error: 'The column "Gross profit" is missing.',
        field_map: [field("Month", "month", "text", { required: true }), field("Revenue", "revenue", "currency")],
        record_key: ["month"],
        records: [{ month: "Sample month A", revenue: 120000 }],
      },
      {
        name: "Sample stale tab",
        provider: "google_sheets",
        target_module: "sales_reporting",
        outcome: "succeeded",
        stale_after_hours: 24,
        field_map: [field("Job", "job", "text", { required: true }), field("Contract amount", "contract_amount", "currency")],
        record_key: ["job"],
        records: [{ job: "Sample job 103", contract_amount: 90000 }],
      },
      {
        name: "Sample syncing tab",
        provider: "google_sheets",
        target_module: "financial_reporting",
        outcome: "running",
        stale_after_hours: null,
        field_map: [field("Month", "month", "text", { required: true }), field("Revenue", "revenue", "currency")],
        record_key: ["month"],
        records: [{ month: "Sample month B", revenue: 80000 }],
      },
      {
        name: "Sample capacity tab",
        provider: "google_sheets",
        target_module: "pm_capacity",
        outcome: "never",
        stale_after_hours: null,
        field_map: [field("PM", "pm", "text", { required: true })],
        record_key: ["pm"],
        records: [],
      },
      {
        name: "Sample invoices",
        provider: "quickbooks",
        target_module: "controls",
        outcome: "never",
        stale_after_hours: null,
        field_map: [field("Invoice number", "doc_number", "text")],
        record_key: [],
        records: [],
      },
    ],
  },
  "co-rba": {
    domain: "rbaprojects.com",
    tasks: true,
    cadence: "quarterly",
    people: [
      { name: "Alex Morgan", title: "Principal", role: "admin" },
      { name: "Jamie Fox", title: "Site Supervisor", role: "employee" },
      { name: "Noor Haddad", title: "Designer", role: "employee" },
    ],
    pillars: [
      { name: "Performance", weight: 40, type: "deliverables", description: "Target vs actual on the deliverables agreed for the period.", criteria: [] },
      { name: "Core Values", weight: 30, type: "rating", description: "How fully the person lives the company values.", criteria: ["Ownership", "Craftsmanship", "Communication"] },
      { name: "Professional Development", weight: 30, type: "rating", description: "Growth against the development plan.", criteria: ["Skills growth", "Leadership"] },
    ],
    sops: [
      { title: "Cottage site access", category: "field", summary: "Barge scheduling and marine access rules for island builds.", status: "published" },
      { title: "Design review gates", category: "process", summary: "The three design sign-offs before permit.", status: "published" },
    ],
    resources: [
      { title: "Muskoka permit checklist", kind: "template", tags: ["permits", "design"], url: "https://example.com/permits" },
    ],
    companyGoals: [
      { name: "Projects under contract", target: "8", current: "7", hit: false },
    ],
  },
};

export interface CompanyBundle {
  company: Company;
  profiles: Profile[];
  pillars: GsrPillar[];
  criteria: GsrCriterion[];
  cycles: ReviewCycle[];
  reviews: Review[];
  // 0047. GSRs that stand on their own, with no cycle: empty in every fixture, since every company
  // here is on periods. Tests seed them with seedMockGsr; the demo adds some with ?gsr=on_demand.
  gsrs: Gsr[];
  scores: ReviewScore[];
  impactScores: ImpactScore[];
  jobRoles: JobRole[];
  jobRoleGoals: JobRoleGoal[];
  financials: EmployeeFinancial[];
  connections: CompanyConnection[];
  projects: Project[];
  milestones: ProjectMilestone[];
  wins: Win[];
  // 0036. Six sample tasks each at RBA and Kingdom; none at Klasik.
  tasks: Task[];
  taskSteps: TaskStep[];
  goals: Goal[];
  goalNotes: GoalNote[];
  goalPrivate: GoalPrivate[];
  // Who an admin has left out of which cycle (0034). Empty: every cycle covers everyone active.
  cycleOmissions: CycleOmission[];
  companyGoals: CompanyGoal[];
  kpis: EmployeeKpi[];
  deliverableCategories: DeliverableCategory[];
  deliverables: EmployeeDeliverable[];
  deliverableTasks: DeliverableTask[];
  compensation: CompensationItem[];
  sops: Sop[];
  // The company's own SOP categories (0053), one per name its sample SOPs are filed under.
  sopCategories: SopCategory[];
  // Sign-offs on SOPs (0053). Empty to start: nobody has signed anything off.
  sopSignoffs: SopSignoff[];
  versions: SopVersion[];
  attachments: SopAttachment[];
  resources: Resource[];
  invitations: Invitation[];
  snapshots: FinancialSnapshot[];
  campaigns: MarketingCampaign[];
  syncSources: SyncSource[];
  syncRuns: SyncRun[];
  syncRecords: SyncRecord[];
  externalLinks: ExternalLink[];
  // 0035. The focus topic calendar (Klasik plans September and October), role scorecards,
  // divisions, projects per person and review project notes (RBA). Empty elsewhere.
  focusTopics: FocusTopic[];
  divisions: CompanyDivision[];
  roleMetrics: RoleMetric[];
  metricEntries: MetricEntry[];
  projectAssignments: ProjectAssignment[];
  reviewProjectNotes: ReviewProjectNote[];
}

// Small deterministic generator so every run produces the same numbers.
function rand(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function toDateOnlyLocal(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function slugName(name: string): string {
  return name.toLowerCase().replace(/[^a-z]+/g, ".");
}

const SOP_BODY = `## Purpose

Keep every crew and client on the same page before work starts.

## Steps

1. Walk the site with the superintendent and note hazards.
2. Confirm the day's scope against the schedule.
3. Photograph anything that does not match the plan.

## Checks

- Checklist signed by the superintendent
- Photos posted to the project album
`;

// The newest version of each company's first SOP, as the editor saves it (0053).
const SOP_DOC_V2: SopDocJson = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Purpose" }] },
    { type: "paragraph", content: [{ type: "text", text: "Keep every crew and client on the same page before work starts." }] },
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Steps" }] },
    {
      type: "orderedList",
      attrs: { start: 1 },
      content: [
        "Walk the site with the superintendent and note hazards.",
        "Confirm the day's scope against the schedule.",
        "Photograph anything that does not match the plan.",
        "Post the checklist photo to the client album too.",
      ].map((text) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })),
    },
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Checks" }] },
    {
      type: "bulletList",
      content: ["Checklist signed by the superintendent", "Photos posted to the project album"].map((text) => ({
        type: "listItem",
        content: [{ type: "paragraph", content: [{ type: "text", marks: [{ type: "bold" }], text }] }],
      })),
    },
  ],
};

// The text the database derives from a document: every text node, joined with spaces.
function docText(doc: SopDocJson): string {
  const out: string[] = [];
  const walk = (node: SopDocJson) => {
    if (typeof node.text === "string") out.push(node.text);
    (node.content ?? []).forEach(walk);
  };
  walk(doc);
  return out.join(" ");
}

function build(company: Company): CompanyBundle {
  const spec = SPECS[company.id];
  const p = (suffix: string) => `${company.slug}-${suffix}`;

  const profiles: Profile[] = spec.people.map((person, i) => ({
    id: p(`user-${i + 1}`),
    user_id: p(`auth-${i + 1}`),
    email: `${slugName(person.name)}@${spec.domain}`,
    full_name: person.name,
    title: person.title,
    company_id: company.id,
    role: person.role,
    is_rococo_admin: false,
    is_active: true,
    hire_date: i === 0 ? "2018-03-12" : i === 1 ? "2026-05-26" : "2024-09-02",
    phone: i === 1 ? "(555) 010-2201" : null,
    department: isCompanyAdminRole(person.role) ? "Leadership" : i % 2 === 1 ? "Production" : "Office",
    reports_to: i === 0 ? null : p("user-1"),
    job_role_id: null,
    division_id: null,
    division_ids: [],
    can_view_divisions: false,
    view_all_divisions: person.role === "admin",
    view_division_ids: [],
    gsr_cadence: "monthly",
    created_at: EARLIER,
    updated_at: EARLIER,
  }));

  const pillars: GsrPillar[] = spec.pillars.map((pillar, i) => ({
    id: p(`pillar-${i + 1}`),
    company_id: company.id,
    name: pillar.name,
    description: pillar.description,
    weight: pillar.weight,
    scoring_type: pillar.type,
    rating_scale_max: 5,
    required_goals: 2,
    sort_order: i + 1,
    is_active: true,
    created_at: EARLIER,
    updated_at: EARLIER,
  }));
  // What a completed review keeps of them, the way the database writes it at sign-off (0022).
  const signedOffWith = pillars.map(({ id, name, weight, scoring_type, rating_scale_max, required_goals }) => ({ id, name, weight, scoring_type, rating_scale_max, required_goals }));

  const criteria: GsrCriterion[] = spec.pillars.flatMap((pillar, i) =>
    pillar.criteria.map((name, j) => ({
      id: p(`criterion-${i + 1}-${j + 1}`),
      pillar_id: pillars[i].id,
      company_id: company.id,
      name,
      description: `${name}: what strong looks like at ${company.name}.`,
      sort_order: j + 1,
      is_active: true,
      created_at: EARLIER,
      updated_at: EARLIER,
    })),
  );

  const quarterly = spec.cadence === "quarterly";
  const cycles: ReviewCycle[] = [
    {
      id: p("cycle-current"),
      company_id: company.id,
      name: quarterly ? "Q3 2026" : "September 2026",
      kind: spec.cadence === "monthly" ? "gsr" : "review",
      cadence: spec.cadence,
      period_start: quarterly ? "2026-07-01" : "2026-09-01",
      period_end: quarterly ? "2026-09-30" : "2026-09-30",
      theme: "Core value: Integrity",
      theme_description: "Say what you will do, do what you said, and speak up early when something slips.",
      status: "open",
      created_by: profiles[0].id,
      created_at: NOW,
      updated_at: NOW,
    },
    {
      id: p("cycle-previous"),
      company_id: company.id,
      name: quarterly ? "Q2 2026" : "August 2026",
      kind: spec.cadence === "monthly" ? "gsr" : "review",
      cadence: spec.cadence,
      period_start: quarterly ? "2026-04-01" : "2026-08-01",
      period_end: quarterly ? "2026-06-30" : "2026-08-31",
      theme: null,
      theme_description: null,
      status: "closed",
      created_by: profiles[0].id,
      created_at: EARLIER,
      updated_at: EARLIER,
    },
    {
      // A second open cycle on the other cadence, overlapping the first. This is the real shape
      // every company runs: a monthly Goal Setting Review inside a longer scored cycle, so two
      // cycles cover today at once. Anything that summarises review state has to read both.
      id: p("cycle-overlapping"),
      company_id: company.id,
      name: quarterly ? "September 2026" : "Q3 2026",
      kind: quarterly ? "gsr" : "review",
      cadence: quarterly ? "monthly" : "quarterly",
      period_start: quarterly ? "2026-09-01" : "2026-07-01",
      period_end: "2026-09-30",
      theme: null,
      theme_description: null,
      status: "open",
      created_by: profiles[0].id,
      created_at: NOW,
      updated_at: NOW,
    },
  ];

  const employees = profiles.filter((x) => x.role === "employee");
  const reviews: Review[] = [];
  const scores: ReviewScore[] = [];
  let seed = company.id.length;

  function scoreReview(review: Review, completeness: number) {
    pillars.forEach((pillar, pi) => {
      if (pillar.scoring_type === "deliverables") {
        const count = completeness >= 1 ? 3 : 2;
        for (let k = 0; k < count; k += 1) {
          seed += 1;
          scores.push({
            id: `${review.id}-deliv-${pi}-${k}`,
            review_id: review.id,
            company_id: company.id,
            pillar_id: pillar.id,
            criterion_id: null,
            label: ["Jobs closed on schedule", "Change orders priced in 48h", "Client updates sent weekly"][k] ?? `Deliverable ${k + 1}`,
            rating: null,
            target: 10,
            actual: Math.round(6 + rand(seed) * 6),
            notes: null,
            sort_order: k,
            created_at: NOW,
            updated_at: NOW,
          });
        }
        return;
      }
      const own = criteria.filter((c) => c.pillar_id === pillar.id);
      const limit = Math.max(1, Math.round(own.length * completeness));
      own.slice(0, limit).forEach((criterion, k) => {
        seed += 1;
        scores.push({
          id: `${review.id}-rating-${pi}-${k}`,
          review_id: review.id,
          company_id: company.id,
          pillar_id: pillar.id,
          criterion_id: criterion.id,
          label: null,
          rating: 3 + Math.floor(rand(seed) * 3),
          target: null,
          actual: null,
          notes: k === 0 ? "Consistent through the period." : null,
          sort_order: k,
          created_at: NOW,
          updated_at: NOW,
        });
      });
    });
  }

  employees.forEach((employee, i) => {
    const current: Review = {
      id: p(`review-current-${i + 1}`),
      cycle_id: cycles[0].id,
      company_id: company.id,
      employee_id: employee.id,
      status: i === 0 ? "in_progress" : i === 1 ? "complete" : "not_started",
      previous_status: i === 0 ? "partial" : i === 1 ? "hit" : null,
      manager_feedback: i === 0 ? "Strong month on site. Keep the client updates weekly, even when nothing changed." : i === 1 ? "Exactly what we want from a lead. Take on the mentoring goal next." : null,
      peer_feedback: null,
      client_feedback: i === 1 ? "The Hendersons called to say thanks." : null,
      employee_reflection: i === 0 ? "Communication with the trades improved once we moved the huddle to 6:45." : null,
      reviewer_id: profiles[0].id,
      completed_at: i === 1 ? NOW : null,
      pillar_snapshot: i === 1 ? signedOffWith : null,
      gsr_score: null,
      support_discussion: null,
      started_on: null,
      done_on: null,
      created_at: NOW,
      updated_at: NOW,
    };
    reviews.push(current);
    // A monthly cycle is a Goal Setting Review and carries no scores; only scored cadences do.
    if (spec.cadence !== "monthly" && i === 0) scoreReview(current, 0.6);
    if (spec.cadence !== "monthly" && i === 1) scoreReview(current, 1);

    const previous: Review = {
      ...current,
      id: p(`review-previous-${i + 1}`),
      cycle_id: cycles[1].id,
      status: "complete",
      previous_status: "hit",
      manager_feedback: "Solid period.",
      client_feedback: null,
      employee_reflection: null,
      completed_at: EARLIER,
      pillar_snapshot: signedOffWith,
      gsr_score: null,
      created_at: EARLIER,
      updated_at: EARLIER,
    };
    reviews.push(previous);
    if (spec.cadence !== "monthly") scoreReview(previous, 1);
  });

  // The working copy of each person's ratings, built the way 0017 backfills it: the newest rated
  // row per person and criterion, by the period the review covers. Monthly cycles never carry
  // scores, so a monthly company has none until an admin sets them on the profile.
  const impactScores: ImpactScore[] = [];
  for (const review of [...reviews].sort((a, b) => {
    const pa = cycles.find((c) => c.id === a.cycle_id)?.period_start ?? "";
    const pb = cycles.find((c) => c.id === b.cycle_id)?.period_start ?? "";
    return pb.localeCompare(pa);
  })) {
    for (const s of scores.filter((x) => x.review_id === review.id && x.criterion_id && x.rating !== null)) {
      if (impactScores.some((i) => i.employee_id === review.employee_id && i.criterion_id === s.criterion_id)) continue;
      impactScores.push({
        id: p(`impact-${impactScores.length + 1}`),
        company_id: company.id,
        employee_id: review.employee_id,
        pillar_id: s.pillar_id,
        criterion_id: s.criterion_id as string,
        rating: s.rating as number,
        note: null,
        set_by: profiles[0].id,
        created_at: EARLIER,
        updated_at: EARLIER,
      });
    }
  }

  // One job role per company with a module and one role goal; the first employee holds it and
  // carries one financial figure for the year, so the dashboard's optional block has data.
  const jobRoles: JobRole[] = [
    { id: p("role-1"), company_id: company.id, name: employees[0]?.title ?? "Site Supervisor", description: null, dashboard_modules: ["financials"], sort_order: 1, is_active: true, created_at: EARLIER, updated_at: EARLIER },
  ];
  const jobRoleGoals: JobRoleGoal[] = [
    { id: p("rolegoal-1"), company_id: company.id, job_role_id: jobRoles[0].id, title: "Walk every active site once a week", description: "Eyes on quality and safety, in person.", kind: "role", sort_order: 1, is_active: true, created_at: EARLIER, updated_at: EARLIER },
  ];
  if (employees[0]) employees[0].job_role_id = jobRoles[0].id;
  const financials: EmployeeFinancial[] = employees.length
    ? [{ id: p("fin-1"), company_id: company.id, employee_id: employees[0].id, year: 2026, metric: "Revenue managed", target: 2000000, current: 640000, source: "manual", note: null, sort_order: 1, created_at: EARLIER, updated_at: EARLIER }]
    : [];

  // The company's own connections: HighLevel connected by the owner, QuickBooks not yet.
  const connections: CompanyConnection[] = [
    { id: p("conn-ghl"), company_id: company.id, provider: "gohighlevel", status: "connected", external_account_name: `${company.name} (HighLevel)`, scopes: "opportunities.readonly users.readonly locations.readonly", connected_by: profiles[0].id, connected_at: EARLIER, last_synced_at: null, last_error: null, settings: {}, created_at: EARLIER, updated_at: EARLIER },
  ];
  // A company with data sources also reads a spreadsheet account and, not yet, QuickBooks.
  if (spec.sync) {
    connections.push(
      { id: p("conn-sheets"), company_id: company.id, provider: "google_sheets", status: "connected", external_account_name: "sample-reports@example.com", scopes: "spreadsheets.readonly", connected_by: profiles[0].id, connected_at: EARLIER, last_synced_at: null, last_error: null, settings: {}, created_at: EARLIER, updated_at: EARLIER },
      { id: p("conn-qbo"), company_id: company.id, provider: "quickbooks", status: "not_connected", external_account_name: null, scopes: null, connected_by: null, connected_at: null, last_synced_at: null, last_error: null, settings: {}, created_at: EARLIER, updated_at: EARLIER },
    );
  }

  // Projects entered by hand, each with its milestones and letters in order (Kingdom only).
  const projects: Project[] = [];
  const milestones: ProjectMilestone[] = [];
  (spec.projects ?? []).forEach((ps, i) => {
    const project: Project = {
      id: p(`project-${i + 1}`),
      company_id: company.id,
      name: ps.name,
      reference: ps.reference,
      notes: ps.notes,
      source: "manual",
      source_key: null,
      archived_at: null,
      created_by: profiles[0].id,
      updated_by: profiles[0].id,
      created_at: EARLIER,
      updated_at: EARLIER,
    };
    projects.push(project);
    ps.milestones.forEach((m, j) => {
      milestones.push({
        id: p(`milestone-${i + 1}-${j + 1}`),
        company_id: company.id,
        project_id: project.id,
        title: m.title,
        description: null,
        kind: m.kind,
        sort_order: j + 1,
        target_date: m.target_date,
        // As the database keeps them (0043): a date means complete, otherwise the spec's open status.
        status: m.completed_on ? "complete" : (m.status ?? "not_started"),
        responsible_profile_id: m.responsible === undefined ? null : profiles[m.responsible].id,
        completed_on: m.completed_on,
        archived_at: null,
        created_by: profiles[0].id,
        updated_by: profiles[0].id,
        created_at: EARLIER,
        updated_at: EARLIER,
      });
    });
  });

  // Wins entered by hand (Kingdom only); the first carries a line, the fourth a project.
  const wins: Win[] = (spec.wins ?? []).map((ws, i) => ({
    id: p(`win-${i + 1}`),
    company_id: company.id,
    title: ws.title,
    description: i === 0 ? "Illustrative sample win." : null,
    won_on: ws.won_on,
    project_id: ws.project === undefined ? null : projects[ws.project].id,
    source_type: "manual",
    source_ref: null,
    archived_at: ws.archived ? EARLIER : null,
    created_by: profiles[0].id,
    updated_by: profiles[0].id,
    created_at: EARLIER,
    updated_at: EARLIER,
  }));

  // Tasks (RBA and Kingdom). The first employee has an overdue high-priority task an admin
  // assigned, three steps with one ticked; a weekly task with two steps; one they made for
  // themselves with no due date; and one they finished. The person who has not signed in has an
  // open task, and the second employee has the only task on the first campaign, still open.
  const tasks: Task[] = [];
  const taskSteps: TaskStep[] = [];
  if (spec.tasks) {
    const admin = profiles[0].id;
    const employee = profiles[1].id;
    const task = (n: number, fields: Partial<Task> & Pick<Task, "title" | "assignee_id" | "created_by" | "created_at">, stepSpecs: Array<[string, string | null]> = []): void => {
      const id = p(`task-${n}`);
      tasks.push({
        id,
        company_id: company.id,
        description: null,
        due_date: null,
        priority: "medium",
        recurrence: null,
        campaign_id: null,
        goal_id: null,
        sop_id: null,
        assigned_at: fields.created_at,
        completed_at: null,
        completed_by: null,
        next_task_id: null,
        notified_assignee_id: null,
        updated_at: fields.created_at,
        ...fields,
      });
      stepSpecs.forEach(([title, done_at], i) => {
        taskSteps.push({ id: p(`task-${n}-step-${i + 1}`), task_id: id, company_id: company.id, title, sort_order: i + 1, done_at });
      });
    };
    task(1, { title: "Close out the September punch list", description: "Walk each open item and get sign-off on what is done.", assignee_id: employee, created_by: admin, due_date: "2026-09-10", priority: "high", notified_assignee_id: employee, created_at: "2026-09-02T14:00:00.000Z" }, [
      ["Walk the open items", "2026-09-08T15:00:00.000Z"],
      ["Book the repairs", null],
      ["Get the sign-off", null],
    ]);
    task(2, { title: "Send the weekly progress update", assignee_id: employee, created_by: admin, due_date: "2026-09-18", recurrence: "weekly", notified_assignee_id: employee, created_at: "2026-09-03T14:00:00.000Z" }, [
      ["Gather this week's photos", null],
      ["Email the summary", null],
    ]);
    task(3, { title: "Renew my first aid certificate", assignee_id: employee, created_by: employee, priority: "low", created_at: "2026-09-05T14:00:00.000Z" });
    task(4, { title: "Order the new signage", assignee_id: employee, created_by: admin, due_date: "2026-09-08", notified_assignee_id: employee, completed_at: "2026-09-07T16:00:00.000Z", completed_by: employee, created_at: "2026-08-28T14:00:00.000Z" }, [
      ["Confirm sizes with the office", "2026-09-07T16:00:00.000Z"],
    ]);
    task(5, { title: "Complete the onboarding checklist", assignee_id: p("staff-invited"), created_by: admin, due_date: "2026-10-09", created_at: "2026-09-10T14:00:00.000Z" }, [
      ["Read the safety SOP", null],
      ["Set up payroll details", null],
    ]);
    task(6, { title: "Collect photos for the showcase page", assignee_id: profiles[2].id, created_by: admin, due_date: "2026-09-25", campaign_id: p("campaign-1"), notified_assignee_id: profiles[2].id, created_at: "2026-09-04T14:00:00.000Z" });
  }

  // Links to outside tools (Kingdom only).
  const externalLinks: ExternalLink[] = (spec.links ?? []).map((link, i) => ({
    ...link,
    id: p(`link-${i + 1}`),
    company_id: company.id,
    created_by: profiles[0].id,
    updated_by: profiles[0].id,
    created_at: EARLIER,
    updated_at: EARLIER,
  }));

  // One person's goals as the monthly review reads them: this month's (one carried over from
  // last month), last month's (a hit and two misses, one still to carry), and the year's.
  const goals: Goal[] = employees.length
    ? [
        {
          id: p("goal-1"),
          company_id: company.id,
          employee_id: employees[0].id,
          cycle_id: cycles[0].id,
          review_id: null,
          kind: "professional",
          is_focus: false,
          title: "Run the weekly client update without prompting",
          description: "Every active client gets a Friday summary: progress, next week, decisions needed.",
          status: "in_progress",
          action_steps: [
            { text: "Draft the summary template", done: true },
            { text: "Send three Fridays in a row", done: true },
            { text: "Ask two clients how it landed", done: false },
          ],
          progress: 65,
          scope: "cycle",
          year: null,
          carried_from_goal_id: p("goal-5"),
          outcome_note: null,
          progress_notes: null,
          sort_order: 1,
          created_by: employees[0].id,
          created_at: EARLIER,
          updated_at: NOW,
        },
        {
          id: p("goal-2"),
          company_id: company.id,
          employee_id: employees[0].id,
          cycle_id: null,
          review_id: null,
          kind: "professional",
          is_focus: false,
          title: "Get the OSHA 30 certification",
          description: null,
          status: "in_progress",
          action_steps: [],
          progress: 40,
          scope: "year",
          year: 2026,
          carried_from_goal_id: null,
          outcome_note: null,
          progress_notes: null,
          sort_order: 2,
          created_by: employees[0].id,
          created_at: EARLIER,
          updated_at: EARLIER,
        },
        {
          id: p("goal-3"),
          company_id: company.id,
          employee_id: employees[0].id,
          cycle_id: null,
          review_id: null,
          kind: "personal",
          is_focus: false,
          title: "Coach the kids' fall soccer season",
          description: null,
          status: "not_started",
          action_steps: [],
          progress: 0,
          scope: "year",
          year: 2026,
          carried_from_goal_id: null,
          outcome_note: null,
          progress_notes: null,
          sort_order: 1,
          created_by: employees[0].id,
          created_at: EARLIER,
          updated_at: EARLIER,
        },
        {
          id: p("goal-4"),
          company_id: company.id,
          employee_id: employees[0].id,
          cycle_id: cycles[1].id,
          review_id: null,
          kind: "professional",
          is_focus: false,
          title: "Close out the punch list within five days",
          description: null,
          status: "achieved",
          action_steps: [
            { text: "Walk the list with the client", done: true },
            { text: "Schedule the trades the same day", done: true },
          ],
          progress: 100,
          scope: "cycle",
          year: null,
          carried_from_goal_id: null,
          outcome_note: null,
          progress_notes: null,
          sort_order: 1,
          created_by: profiles[0].id,
          created_at: EARLIER,
          updated_at: EARLIER,
        },
        {
          id: p("goal-5"),
          company_id: company.id,
          employee_id: employees[0].id,
          cycle_id: cycles[1].id,
          review_id: null,
          kind: "professional",
          is_focus: false,
          title: "Send the Friday client update every week",
          description: null,
          status: "in_progress",
          action_steps: [
            { text: "Draft the summary template", done: true },
            { text: "Send three Fridays in a row", done: false },
          ],
          progress: 50,
          scope: "cycle",
          year: null,
          carried_from_goal_id: null,
          outcome_note: "Two Fridays slipped to Monday when closings ran late.",
          progress_notes: null,
          sort_order: 2,
          created_by: profiles[0].id,
          created_at: EARLIER,
          updated_at: EARLIER,
        },
        {
          id: p("goal-6"),
          company_id: company.id,
          employee_id: employees[0].id,
          cycle_id: cycles[1].id,
          review_id: null,
          kind: "role",
          is_focus: false,
          title: "Finish OSHA modules 1 to 10",
          description: null,
          status: "in_progress",
          action_steps: [
            { text: "Block two evenings a week", done: true },
            { text: "Modules 1 to 5", done: true },
            { text: "Modules 6 to 10", done: false },
          ],
          progress: 30,
          scope: "cycle",
          year: null,
          carried_from_goal_id: null,
          outcome_note: null,
          progress_notes: null,
          sort_order: 3,
          created_by: profiles[0].id,
          created_at: EARLIER,
          updated_at: EARLIER,
        },
        {
          id: p("goal-7"),
          company_id: company.id,
          employee_id: employees[0].id,
          cycle_id: cycles[0].id,
          review_id: null,
          kind: "professional",
          is_focus: true,
          title: "Core value: Integrity",
          description: "Say what you will do, do what you said, and speak up early when something slips.",
          status: "in_progress",
          action_steps: [
            { text: "Own one slipped date out loud in the Monday huddle", done: false },
            { text: "Send the revised schedule the same day", done: false },
          ],
          progress: 20,
          scope: "cycle",
          year: null,
          carried_from_goal_id: null,
          outcome_note: null,
          progress_notes: null,
          sort_order: 0,
          created_by: profiles[0].id,
          created_at: NOW,
          updated_at: NOW,
        },
        {
          id: p("goal-8"),
          company_id: company.id,
          employee_id: employees[0].id,
          cycle_id: cycles[1].id,
          review_id: null,
          kind: "professional",
          is_focus: true,
          title: "Safety documentation",
          description: "Every crew logs the daily walk with photos.",
          status: "achieved",
          action_steps: [
            { text: "Walk the checklist with each lead", done: true },
            { text: "Spot check two logs a week", done: true },
          ],
          progress: 100,
          scope: "cycle",
          year: null,
          carried_from_goal_id: null,
          outcome_note: "Every crew logged daily. Two misses in week one, none after.",
          progress_notes: null,
          sort_order: 0,
          created_by: profiles[0].id,
          created_at: EARLIER,
          updated_at: EARLIER,
        },
        {
          id: p("goal-9"),
          company_id: company.id,
          employee_id: employees[0].id,
          cycle_id: null,
          review_id: null,
          kind: "professional",
          is_focus: false,
          title: "Lead a project from bid to closeout",
          description: "Own one job end to end: the estimate, the schedule, the client, the punch list.",
          status: "in_progress",
          action_steps: [],
          progress: 10,
          scope: "bhag",
          year: null,
          carried_from_goal_id: null,
          outcome_note: null,
          progress_notes: null,
          sort_order: 3,
          created_by: employees[0].id,
          created_at: EARLIER,
          updated_at: EARLIER,
        },
      ]
    : [];
  // The notes logs on those goals: the month's, which the review reads, and one on a yearly goal,
  // which only its owner reads. The carried note from before 0021 has no author.
  const goalNotes: GoalNote[] = employees.length
    ? [
        { id: p("goal-note-1"), goal_id: p("goal-1"), company_id: company.id, employee_id: employees[0].id, author_id: employees[0].id, body: "Two of three done. Third Friday is this week.", created_at: "2026-09-08T16:00:00.000Z", updated_at: "2026-09-08T16:00:00.000Z" },
        { id: p("goal-note-2"), goal_id: p("goal-1"), company_id: company.id, employee_id: employees[0].id, author_id: profiles[0].id, body: "Agreed in the meeting: the third update goes to the Hale project.", created_at: "2026-09-12T15:00:00.000Z", updated_at: "2026-09-12T15:00:00.000Z" },
        { id: p("goal-note-3"), goal_id: p("goal-4"), company_id: company.id, employee_id: employees[0].id, author_id: null, body: "Four days on both closings.", created_at: EARLIER, updated_at: EARLIER },
        { id: p("goal-note-4"), goal_id: p("goal-5"), company_id: company.id, employee_id: employees[0].id, author_id: profiles[0].id, body: "Two of four Fridays.", created_at: EARLIER, updated_at: EARLIER },
        { id: p("goal-note-5"), goal_id: p("goal-2"), company_id: company.id, employee_id: employees[0].id, author_id: employees[0].id, body: "Booked the exam for November.", created_at: "2026-09-05T14:00:00.000Z", updated_at: "2026-09-05T14:00:00.000Z" },
      ]
    : [];
  // The private half of the yearly goal: steps only its owner reads.
  const goalPrivate: GoalPrivate[] = employees.length
    ? [
        {
          goal_id: p("goal-2"),
          company_id: company.id,
          employee_id: employees[0].id,
          action_steps: [
            { text: "Register for the course", done: true },
            { text: "Finish modules 1 to 15", done: false },
          ],
          created_at: EARLIER,
          updated_at: EARLIER,
        },
      ]
    : [];
  // The first employee's yearly KPIs and compensation table (the sheet's header block).
  const kpis: EmployeeKpi[] = employees.length
    ? [
        { name: "$2M in newly closed sales", target: "$2M", current: "$0", hit: false },
        { name: "35 new sales journey leads", target: "35", current: "10", hit: false },
        { name: "80% customer satisfaction", target: "80%", current: "0%", hit: false },
      ].map((kpi, i) => ({
        id: p(`kpi-${i + 1}`),
        company_id: company.id,
        employee_id: employees[0].id,
        year: 2026,
        name: kpi.name,
        target_display: kpi.target,
        current_display: kpi.current,
        target_numeric: null,
        current_numeric: null,
        is_hit: kpi.hit,
        sort_order: i + 1,
        created_at: EARLIER,
        updated_at: EARLIER,
      }))
    : [];

  // Deliverables, the way the client's workbook lays them out: a category, headings under it,
  // and support tasks that carry the rating. Two points a task is the target, so the first
  // heading below reads 4 of 6 (Hit, Partial, Partial) and the second 2 of 4, because one of its
  // two tasks is still unrated and an unrated task counts toward the target but not the score.
  const deliverableCategories: DeliverableCategory[] = [
    { name: "BD & Sales", sort: 1 },
    { name: "Production", sort: 2 },
  ].map((c, i) => ({
    id: p(`dcat-${i + 1}`),
    company_id: company.id,
    name: c.name,
    sort_order: c.sort,
    is_active: true,
    created_at: EARLIER,
    updated_at: EARLIER,
  }));

  const deliverableSpec = employees.length
    ? [
        {
          category: 0,
          name: "Customer Lifecycle & Retention Strategy",
          tasks: [
            { name: "Customer project roadmap (Customer Journey)", rating: 2, note: "Phase by phase, start to finish." },
            { name: "Post occupancy value check in", rating: 1, note: "A 30 and 90 day success call." },
            { name: "Incentivize referrals from previous customers", rating: 1, note: null },
          ],
        },
        {
          category: 1,
          name: "Quality Assurance & Communication Standards",
          tasks: [
            { name: "Monthly jobsite inspections", rating: 2, note: null },
            { name: "Friday progress reports", rating: null, note: "A weekly summary of milestones and health." },
          ],
        },
      ]
    : [];

  const deliverables: EmployeeDeliverable[] = deliverableSpec.map((d, i) => ({
    id: p(`deliv-${i + 1}`),
    company_id: company.id,
    employee_id: employees[0].id,
    category_id: deliverableCategories[d.category].id,
    year: 2026,
    name: d.name,
    sort_order: i + 1,
    created_at: EARLIER,
    updated_at: EARLIER,
  }));

  const deliverableTasks: DeliverableTask[] = deliverableSpec.flatMap((d, i) =>
    d.tasks.map((t, j) => ({
      id: p(`dtask-${i + 1}-${j + 1}`),
      company_id: company.id,
      employee_id: employees[0].id,
      deliverable_id: deliverables[i].id,
      name: t.name,
      note: t.note,
      rating: t.rating,
      sort_order: j + 1,
      created_at: EARLIER,
      updated_at: EARLIER,
    })),
  );

  const compensation: CompensationItem[] = employees.length
    ? [
        { name: "Base salary", annual: 75000, note: null },
        { name: "Vehicle stipend", annual: 2400, note: "$200 a month" },
        { name: "Tech stipend", annual: 360, note: "$30 a month" },
        { name: "401(k) match", annual: 0, note: null },
        { name: "Performance pay", annual: 0, note: "2% of newly closed sales" },
      ].map((item, i) => ({
        id: p(`comp-${i + 1}`),
        company_id: company.id,
        employee_id: employees[0].id,
        name: item.name,
        annual_amount: item.annual,
        note: item.note,
        sort_order: i + 1,
        created_at: EARLIER,
        updated_at: EARLIER,
      }))
    : [];

  const companyGoals: CompanyGoal[] = spec.companyGoals.map((goal, i) => ({
    id: p(`company-goal-${i + 1}`),
    company_id: company.id,
    year: 2026,
    name: goal.name,
    target_display: goal.target,
    current_display: goal.current,
    target_numeric: null,
    current_numeric: null,
    is_hit: goal.hit,
    sort_order: i,
    created_at: EARLIER,
    updated_at: NOW,
  }));

  const categoryNames = [...new Set(spec.sops.map((sop) => sop.category))];
  const sopCategories: SopCategory[] = categoryNames.map((name, i) => ({
    id: p(`sop-category-${i + 1}`),
    company_id: company.id,
    name: name.charAt(0).toUpperCase() + name.slice(1),
    sort_order: i + 1,
    retired_at: null,
    created_at: EARLIER,
  }));
  const author = profiles[0];
  const sops: Sop[] = spec.sops.map((sop, i) => ({
    id: p(`sop-${i + 1}`),
    company_id: company.id,
    title: sop.title,
    category_id: sopCategories[categoryNames.indexOf(sop.category)].id,
    summary: sop.summary,
    status: sop.status,
    tags: sop.tags ?? [],
    current_version: i === 0 ? 2 : 1,
    created_by: author.user_id,
    updated_by: author.user_id,
    created_by_profile_id: author.id,
    created_by_name: author.full_name,
    updated_by_profile_id: author.id,
    updated_by_name: author.full_name,
    created_at: EARLIER,
    updated_at: i === 0 ? NOW : EARLIER,
  }));

  // The first SOP's newest version was written in the editor; every other version is Markdown
  // from before it, as live data is.
  const versions: SopVersion[] = sops.flatMap((sop) => {
    const list: SopVersion[] = [
      { id: `${sop.id}-v1`, sop_id: sop.id, company_id: company.id, version: 1, body_md: SOP_BODY, body_json: null, body_text: SOP_BODY, change_note: "First version", created_by: author.user_id, author_profile_id: author.id, author_name: author.full_name, created_at: EARLIER },
    ];
    if (sop.current_version === 2) {
      list.push({ id: `${sop.id}-v2`, sop_id: sop.id, company_id: company.id, version: 2, body_md: null, body_json: SOP_DOC_V2, body_text: docText(SOP_DOC_V2), change_note: "Added the client album step", created_by: author.user_id, author_profile_id: author.id, author_name: author.full_name, created_at: NOW });
    }
    return list;
  });
  for (const sop of sops) sop.body_text = versions.find((v) => v.sop_id === sop.id && v.version === sop.current_version)?.body_text ?? null;

  const attachments: SopAttachment[] = sops.length
    ? [{ id: p("attachment-1"), sop_id: sops[0].id, company_id: company.id, file_name: "Safety-walk-checklist.pdf", file_path: `${company.id}/sops/${sops[0].id}/abc-Safety-walk-checklist.pdf`, content_type: "application/pdf", size_bytes: 184320, created_by: profiles[0].id, created_at: NOW }]
    : [];

  const resources: Resource[] = spec.resources.map((resource, i) => ({
    id: p(`resource-${i + 1}`),
    company_id: company.id,
    title: resource.title,
    description: `${resource.title} for the ${company.name} team.`,
    kind: resource.kind,
    url: resource.url,
    file_path: null,
    file_name: null,
    tags: resource.tags,
    created_by: profiles[0].id,
    created_at: EARLIER,
    updated_at: EARLIER,
  }));

  // Staff an admin set up who have no account yet. The first has been invited (the pending
  // invitation below points at them); at Klasik a second one has not been invited at all, which
  // is the state this whole feature exists for.
  const pendingStaff: Profile[] = [
    {
      id: p("staff-invited"),
      user_id: null,
      email: `new.hire@${spec.domain}`,
      full_name: "Avery Cole",
      title: "Carpenter",
      company_id: company.id,
      role: "employee",
      is_rococo_admin: false,
      is_active: true,
      hire_date: "2026-10-05",
      phone: null,
      department: "Field",
      reports_to: p("user-1"),
      job_role_id: null,
      division_id: null,
      division_ids: [],
      can_view_divisions: false,
      view_all_divisions: false,
      view_division_ids: [],
      gsr_cadence: "monthly",
      created_at: NOW,
      updated_at: NOW,
    },
  ];
  if (company.slug === "klasik") {
    pendingStaff.push({
      id: p("staff-draft"),
      user_id: null,
      email: `taylor.reed@${spec.domain}`,
      full_name: "Taylor Reed",
      title: "Assistant Superintendent",
      company_id: company.id,
      role: "employee",
      is_rococo_admin: false,
      is_active: true,
      hire_date: "2026-11-02",
      phone: null,
      department: "Production",
      reports_to: p("user-1"),
      job_role_id: null,
      division_id: null,
      division_ids: [],
      can_view_divisions: false,
      view_all_divisions: false,
      view_division_ids: [],
      gsr_cadence: "monthly",
      created_at: NOW,
      updated_at: NOW,
    });
  }

  const invitations: Invitation[] = [
    { id: p("invite-1"), company_id: company.id, email: `new.hire@${spec.domain}`, role: "employee", title: "Carpenter", profile_id: p("staff-invited"), invited_by: profiles[0].id, created_at: NOW, accepted_at: null, last_emailed_at: null },
    { id: p("invite-2"), company_id: company.id, email: profiles[1]?.email ?? `someone@${spec.domain}`, role: "employee", title: null, profile_id: profiles[1]?.id ?? null, invited_by: profiles[0].id, created_at: EARLIER, accepted_at: EARLIER, last_emailed_at: null },
  ];

  // Eight months of 2026 with a gentle upward trend, plus two quarters and last year.
  const base = 300000 + company.id.length * 15000;
  const snapshots: FinancialSnapshot[] = Array.from({ length: 8 }, (_, i) => {
    const month = i + 1;
    const revenue = Math.round(base * (1 + i * 0.045 + rand(seed + i) * 0.05));
    const cogs = Math.round(revenue * (0.62 + rand(seed + 20 + i) * 0.04));
    const opex = Math.round(revenue * 0.21);
    const start = `2026-${String(month).padStart(2, "0")}-01`;
    return {
      id: p(`snapshot-2026-${month}`),
      company_id: company.id,
      period_type: "month",
      period_start: start,
      period_end: toDateOnlyLocal(new Date(2026, month, 0)),
      revenue,
      cogs,
      opex,
      net_profit: null,
      cash_on_hand: Math.round(base * 0.4 + i * 9000),
      notes: i === 7 ? "August close; two draws landed early September." : null,
      source: i < 6 ? "csv" : "manual",
      created_by: profiles[0].id,
      created_at: EARLIER,
      updated_at: NOW,
    };
  });
  snapshots.push(
    { id: p("snapshot-2026-q1"), company_id: company.id, period_type: "quarter", period_start: "2026-01-01", period_end: "2026-03-31", revenue: Math.round(base * 3.1), cogs: Math.round(base * 3.1 * 0.64), opex: Math.round(base * 3.1 * 0.21), net_profit: null, cash_on_hand: null, notes: null, source: "manual", created_by: profiles[0].id, created_at: EARLIER, updated_at: EARLIER },
    { id: p("snapshot-2026-q2"), company_id: company.id, period_type: "quarter", period_start: "2026-04-01", period_end: "2026-06-30", revenue: Math.round(base * 3.4), cogs: Math.round(base * 3.4 * 0.63), opex: Math.round(base * 3.4 * 0.21), net_profit: null, cash_on_hand: null, notes: null, source: "manual", created_by: profiles[0].id, created_at: EARLIER, updated_at: EARLIER },
    { id: p("snapshot-2025"), company_id: company.id, period_type: "year", period_start: "2025-01-01", period_end: "2025-12-31", revenue: Math.round(base * 11.5), cogs: Math.round(base * 11.5 * 0.65), opex: Math.round(base * 11.5 * 0.22), net_profit: Math.round(base * 11.5 * 0.12), cash_on_hand: null, notes: "From the year-end books.", source: "manual", created_by: profiles[0].id, created_at: EARLIER, updated_at: EARLIER },
  );

  const campaigns: MarketingCampaign[] = [
    { id: p("campaign-1"), company_id: company.id, name: "Spring remodel showcase", channel: "Google Ads", status: "active", start_date: "2026-08-01", end_date: "2026-10-31", budget: 12000, actual_spend: 7400, goal: "40 qualified leads", key_metric_label: "Qualified leads", key_metric_value: 27, results: "Cost per lead trending down since the landing page swap.", notes: null, sort_order: 1, created_by: profiles[0].id, created_at: EARLIER, updated_at: NOW },
    { id: p("campaign-2"), company_id: company.id, name: "Referral thank-you program", channel: "Referral program", status: "active", start_date: "2026-06-01", end_date: null, budget: 5000, actual_spend: 2100, goal: "12 referred projects", key_metric_label: "Referred projects", key_metric_value: 6, results: null, notes: "Gift cards go out with the final invoice.", sort_order: 2, created_by: profiles[0].id, created_at: EARLIER, updated_at: EARLIER },
    { id: p("campaign-3"), company_id: company.id, name: "Fall home show booth", channel: "Events", status: "planned", start_date: "2026-10-16", end_date: "2026-10-18", budget: 8500, actual_spend: 0, goal: "150 conversations, 20 consults booked", key_metric_label: "Consults booked", key_metric_value: null, results: null, notes: null, sort_order: 3, created_by: profiles[0].id, created_at: EARLIER, updated_at: EARLIER },
    { id: p("campaign-4"), company_id: company.id, name: "Project photo series", channel: "Social (organic)", status: "complete", start_date: "2026-03-01", end_date: "2026-06-30", budget: 1500, actual_spend: 1650, goal: "Grow followers 25%", key_metric_label: "Follower growth", key_metric_value: 31, results: "Two inbound design-build inquiries traced to the series.", notes: null, sort_order: 4, created_by: profiles[0].id, created_at: EARLIER, updated_at: EARLIER },
  ];

  // Data sources with their runs and the records of each one's last good run (Kingdom only).
  const syncSources: SyncSource[] = [];
  const syncRuns: SyncRun[] = [];
  const syncRecords: SyncRecord[] = [];
  (spec.sync ?? []).forEach((ss, index) => {
    const i = index + 1;
    const sheets = ss.provider === "google_sheets";
    const sourceId = p(`source-${i}`);
    const connectionId = p(sheets ? "conn-sheets" : "conn-qbo");
    const run = (n: number, status: SyncRun["status"], at: string, errorMessage: string | null): SyncRun => ({
      id: p(`run-${i}-${n}`),
      company_id: company.id,
      source_id: sourceId,
      connection_id: connectionId,
      trigger_kind: "schedule",
      requested_by: null,
      status,
      started_at: at,
      finished_at: status === "running" ? null : at,
      rows_read: status === "succeeded" ? ss.records.length : 0,
      rows_applied: status === "succeeded" ? ss.records.length : 0,
      rows_blank: 0,
      error_detail: errorMessage === null ? null : [{ code: "missing_header", message: errorMessage, row: null, field: null }],
    });
    const synced = ss.outcome !== "never";
    if (synced) syncRuns.push(run(1, "succeeded", EARLIER, null));
    if (ss.outcome === "failed") syncRuns.push(run(2, "failed", NOW, ss.last_error ?? null));
    if (ss.outcome === "running") syncRuns.push(run(2, "running", RUN_STARTED, null));
    const currentRunId = synced ? p(`run-${i}-1`) : null;
    syncSources.push({
      id: sourceId,
      company_id: company.id,
      connection_id: connectionId,
      provider: ss.provider,
      name: ss.name,
      target_module: ss.target_module,
      config: sheets ? { spreadsheet_id: `sample-sheet-${i}`, sheet_gid: 0, range: null, header_row: 1 } : { entity: "Invoice" },
      field_map: ss.field_map,
      record_key: ss.record_key,
      sync_weekday: sheets ? 1 : null,
      sync_weekdays: sheets ? [1] : null,
      sync_time: sheets ? "07:00:00" : null,
      sync_timezone: sheets ? "America/Chicago" : null,
      stale_after_hours: ss.stale_after_hours,
      stale_business_days: false,
      enabled: true,
      current_run_id: currentRunId,
      last_attempt_at: !synced ? null : ss.outcome === "succeeded" ? EARLIER : ss.outcome === "running" ? RUN_STARTED : NOW,
      last_success_at: synced ? EARLIER : null,
      last_status: ss.outcome === "never" ? null : ss.outcome,
      last_error: ss.outcome === "failed" ? (ss.last_error ?? null) : null,
      sync_requested_at: null,
      created_by: profiles[0].id,
      updated_by: null,
      created_at: EARLIER,
      updated_at: EARLIER,
    });
    if (currentRunId === null) return;
    ss.records.forEach((data, r) => {
      const j = r + 1;
      syncRecords.push({
        id: p(`record-${i}-${j}`),
        company_id: company.id,
        source_id: sourceId,
        run_id: currentRunId,
        record_key: buildRecordKey(data, ss.record_key, j + 1) ?? `row:${j + 1}`,
        data,
        source_ref: { spreadsheet_id: `sample-sheet-${i}`, sheet_gid: 0, row: j + 1 },
        created_at: EARLIER,
      });
    });
  });

  // 0035. Klasik plans its focus topics a month ahead. RBA scores two job roles monthly across two
  // divisions: Noor Haddad is a Project Manager in RBA North with per-project job cost results;
  // Avery Cole, who has not signed in yet, is a Site Superintendent in RBA South; Jamie Fox is in
  // RBA South with no scorecard role; Alex Morgan, an admin, may see the division split.
  const focusTopics: FocusTopic[] = [];
  const divisions: CompanyDivision[] = [];
  const roleMetrics: RoleMetric[] = [];
  const metricEntries: MetricEntry[] = [];
  const projectAssignments: ProjectAssignment[] = [];
  const reviewProjectNotes: ReviewProjectNote[] = [];
  // A manager's team (0038), RBA only and placed after everyone else so the first people of every
  // bundle stay who they were.
  const team: Profile[] = [];
  if (company.slug === "klasik") {
    focusTopics.push(
      { id: p("focus-2026-09"), company_id: company.id, month: "2026-09-01", theme: "Core value: Integrity", description: "Say what you will do, do what you said, and speak up early when something slips.", created_by: profiles[0].id, updated_by: profiles[0].id, created_at: EARLIER, updated_at: EARLIER },
      { id: p("focus-2026-10"), company_id: company.id, month: "2026-10-01", theme: "Core value: Ownership", description: "Take a problem from noticed to fixed without being asked.", created_by: profiles[0].id, updated_by: profiles[0].id, created_at: EARLIER, updated_at: EARLIER },
    );
  }
  if (company.slug === "rba") {
    divisions.push(
      { id: p("division-south"), company_id: company.id, name: "RBA South", sort_order: 1, created_at: EARLIER, updated_at: EARLIER },
      { id: p("division-north"), company_id: company.id, name: "RBA North", sort_order: 2, created_at: EARLIER, updated_at: EARLIER },
    );
    jobRoles.push(
      { id: p("role-pm"), company_id: company.id, name: "Project Manager", description: null, dashboard_modules: [], sort_order: 2, is_active: true, created_at: EARLIER, updated_at: EARLIER },
      { id: p("role-super"), company_id: company.id, name: "Site Superintendent", description: null, dashboard_modules: [], sort_order: 3, is_active: true, created_at: EARLIER, updated_at: EARLIER },
    );
    const [alex, jamie, noor] = profiles;
    const avery = pendingStaff[0];
    Object.assign(alex, { division_id: p("division-south"), division_ids: [p("division-south")], can_view_divisions: true });
    Object.assign(jamie, { division_id: p("division-south"), division_ids: [p("division-south")] });
    Object.assign(noor, { division_id: p("division-north"), division_ids: [p("division-north")], job_role_id: p("role-pm") });
    Object.assign(avery, { division_id: p("division-south"), division_ids: [p("division-south")], job_role_id: p("role-super") });

    // Harper Quinn manages operations in RBA South with no division view access of her own, so she
    // sees exactly her chain: Rowan Ellis, a crew lead who works in both divisions, and under Rowan,
    // Kai Bennett in RBA North, who has not signed in yet. Nobody else reports to her.
    const member = (key: string, name: string, title: string, role: Role, reportsTo: string, divisionIds: string[], signedIn: boolean): Profile => ({
      id: p(key),
      user_id: signedIn ? p(`auth-${key}`) : null,
      email: `${slugName(name)}@${spec.domain}`,
      full_name: name,
      title,
      company_id: company.id,
      role,
      is_rococo_admin: false,
      is_active: true,
      hire_date: "2025-02-03",
      phone: null,
      department: null,
      reports_to: reportsTo,
      job_role_id: null,
      division_id: divisionIds.length === 1 ? divisionIds[0] : null,
      division_ids: divisionIds,
      can_view_divisions: false,
      view_all_divisions: false,
      view_division_ids: [],
      gsr_cadence: "monthly",
      created_at: EARLIER,
      updated_at: EARLIER,
    });
    team.push(
      member("manager", "Harper Quinn", "Operations Manager", "manager", alex.id, [p("division-south")], true),
      member("crew-lead", "Rowan Ellis", "Crew Lead", "employee", p("manager"), [p("division-south"), p("division-north")], true),
      member("crew", "Kai Bennett", "Carpenter", "employee", p("crew-lead"), [p("division-north")], false),
    );

    const metric = (key: string, role: string, name: string, kind: RoleMetric["kind"], target: number | null, sort: number, extra: Partial<RoleMetric> = {}): RoleMetric => ({
      id: p(`metric-${key}`), company_id: company.id, job_role_id: p(role), name, description: null, kind, target, scale_max: 5,
      higher_is_better: true, per_project: false, sort_order: sort, is_active: true, created_at: EARLIER, updated_at: EARLIER, ...extra,
    });
    roleMetrics.push(
      metric("pm-opt", "role-pm", "Optimization rate", "percent", 80, 1),
      metric("pm-gp", "role-pm", "Job cost: gross profit", "percent", 30, 2, { per_project: true }),
      metric("pm-np", "role-pm", "Job cost: net profit", "percent", null, 3, { per_project: true }),
      metric("pm-client", "role-pm", "Client journey satisfaction", "rating", 4, 4),
      metric("pm-sops", "role-pm", "Compliance to SOPs", "rating", null, 5),
      metric("super-opt", "role-super", "Optimization rate", "percent", 90, 1),
      metric("super-logs", "role-super", "Daily logs", "rating", 4, 2),
      metric("super-safety", "role-super", "Safety compliance", "rating", null, 3),
      metric("super-toolbox", "role-super", "Toolbox talks", "rating", 4, 4, { is_active: false }),
    );

    const rbaProjects: Array<[string, string, string]> = [["project-1", "Lakeside residence", "RBA-101"], ["project-2", "Island cottage", "RBA-102"], ["project-3", "Harbour house", "RBA-103"]];
    for (const [key, name, reference] of rbaProjects) {
      projects.push({ id: p(key), company_id: company.id, name, reference, notes: null, source: "manual", source_key: null, archived_at: null, created_by: profiles[0].id, updated_by: profiles[0].id, created_at: EARLIER, updated_at: EARLIER });
    }
    const assign = (key: string, project: string, employee: Profile, role: string | null): ProjectAssignment => ({ id: p(`assignment-${key}`), company_id: company.id, project_id: p(project), employee_id: employee.id, role, created_at: EARLIER, updated_at: EARLIER });
    projectAssignments.push(
      assign("noor-1", "project-1", noor, "Project manager"),
      assign("noor-2", "project-2", noor, "Project manager"),
      assign("avery-1", "project-1", avery, "Site superintendent"),
      assign("jamie-3", "project-3", jamie, null),
    );

    const enter = (who: string, employee: Profile, key: string, month: string, value: number, project: string | null = null): MetricEntry => ({
      id: p(`entry-${who}-${key}-${month.slice(0, 7)}${project ? `-${project}` : ""}`), company_id: company.id, employee_id: employee.id, metric_id: p(`metric-${key}`),
      period_month: month, project_id: project ? p(project) : null, value, note: null, entered_by: profiles[0].id, created_at: EARLIER, updated_at: EARLIER,
    });
    metricEntries.push(
      enter("noor", noor, "pm-opt", "2025-12-01", 70),
      enter("noor", noor, "pm-opt", "2026-07-01", 76),
      enter("noor", noor, "pm-opt", "2026-08-01", 82),
      enter("noor", noor, "pm-opt", "2026-09-01", 85),
      enter("noor", noor, "pm-gp", "2026-08-01", 28, "project-1"),
      enter("noor", noor, "pm-gp", "2026-09-01", 31, "project-1"),
      enter("noor", noor, "pm-gp", "2026-09-01", 26, "project-2"),
      enter("noor", noor, "pm-np", "2026-09-01", 11, "project-1"),
      enter("noor", noor, "pm-client", "2026-08-01", 4),
      enter("noor", noor, "pm-client", "2026-09-01", 5),
      enter("noor", noor, "pm-sops", "2026-09-01", 3),
      enter("avery", avery, "super-opt", "2026-07-01", 92),
      enter("avery", avery, "super-opt", "2026-08-01", 88),
      enter("avery", avery, "super-opt", "2026-09-01", 91),
      enter("avery", avery, "super-logs", "2026-08-01", 4),
      enter("avery", avery, "super-logs", "2026-09-01", 3),
      enter("avery", avery, "super-safety", "2026-09-01", 5),
      enter("avery", avery, "super-toolbox", "2026-07-01", 4),
    );
    metricEntries.find((e) => e.id === p("entry-noor-pm-opt-2026-09"))!.note = "Two crews short for a week.";

    const jamieReview = reviews.find((r) => r.id === p("review-current-1"));
    if (jamieReview) jamieReview.support_discussion = "A second set of laser levels for the island crew.";
    reviewProjectNotes.push({ id: p("review-note-noor-1"), company_id: company.id, review_id: p("review-current-2"), project_id: p("project-1"), note: "Framing closed out on schedule; the client walk went well.", created_at: NOW, updated_at: NOW });
  }

  return { company, profiles: [...profiles, ...pendingStaff, ...team], pillars, criteria, cycles, reviews, gsrs: [], scores, impactScores, jobRoles, jobRoleGoals, financials, connections, projects, milestones, wins, tasks, taskSteps, goals, goalNotes, goalPrivate, cycleOmissions: [], companyGoals, kpis, deliverableCategories, deliverables, deliverableTasks, compensation, sops, sopCategories, sopSignoffs: [], versions, attachments, resources, invitations, snapshots, campaigns, syncSources, syncRuns, syncRecords, externalLinks, focusTopics, divisions, roleMetrics, metricEntries, projectAssignments, reviewProjectNotes };
}

const BUNDLES: CompanyBundle[] = COMPANIES.map(build);

// A heavier RBA roster for visual checks (npm run demo, with ?load=dense in the address). Tests
// never set it, and the window guard keeps this safe where there is no window.
if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("load") === "dense") {
  const rba = BUNDLES.find((b) => b.company.slug === "rba");
  if (rba) applyDenseLoad(rba);
}

// RBA on GSRs on demand, for visual checks (npm run demo, with ?gsr=on_demand in the address). Read
// after the dense load, so the two can be on together. Tests never set it.
if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("gsr") === "on_demand") {
  const rba = BUNDLES.find((b) => b.company.slug === "rba");
  if (rba) applyOnDemandDemo(rba);
}

const ROCOCO: Profile = {
  id: "rococo-user-1",
  user_id: "rococo-auth-1",
  email: "austin@rocococreative.io",
  full_name: "Austin Rococo",
  title: null,
  company_id: null,
  role: "employee",
  is_rococo_admin: true,
  is_active: true,
  hire_date: null,
  phone: null,
  department: null,
  reports_to: null,
  job_role_id: null,
  division_id: null,
  division_ids: [],
  can_view_divisions: false,
  view_all_divisions: false,
  view_division_ids: [],
  gsr_cadence: "monthly",
  created_at: EARLIER,
  updated_at: EARLIER,
};

export const ALL_PROFILES: Profile[] = [...BUNDLES.flatMap((b) => b.profiles), ROCOCO];

// A few recorded changes for the Rococo Activity page, newest first: Rococo turning Kingdom's
// modules on and changing a Kingdom role, and a Klasik admin inviting someone.
export const AUDIT_EVENTS: AuditEvent[] = [
  {
    id: "audit-1",
    company_id: "co-kingdom",
    table_name: "companies",
    row_id: "co-kingdom",
    action: "update",
    changed: { modules: { old: [], new: [...MODULE_KEYS] } },
    actor_user_id: "rococo-auth-1",
    actor_profile_id: "rococo-user-1",
    actor_kind: "rococo",
    created_at: "2026-09-02T15:00:00.000Z",
  },
  {
    id: "audit-2",
    company_id: "co-kingdom",
    table_name: "profiles",
    row_id: "kingdom-user-1",
    action: "update",
    changed: { role: { old: "employee", new: "admin" } },
    actor_user_id: "rococo-auth-1",
    actor_profile_id: "rococo-user-1",
    actor_kind: "rococo",
    created_at: "2026-09-01T16:00:00.000Z",
  },
  {
    id: "audit-3",
    company_id: "co-klasik",
    table_name: "invitations",
    row_id: "klasik-invite-1",
    action: "insert",
    changed: { role: { old: null, new: "employee" }, email: { old: null, new: "new.hire@beklasik.com" } },
    actor_user_id: "klasik-auth-1",
    actor_profile_id: "klasik-user-1",
    actor_kind: "user",
    created_at: "2026-09-01T12:00:00.000Z",
  },
];

function bundleFor(companyId: string): CompanyBundle | undefined {
  return BUNDLES.find((b) => b.company.id === companyId);
}

export function fromAll<T>(pick: (bundle: CompanyBundle) => T[]): T[] {
  return BUNDLES.flatMap(pick);
}

export const KLASIK: CompanyBundle = bundleFor("co-klasik")!;
// RBA runs quarterly cycles, so it is where the scoring shape of a review is exercised:
// Klasik's cycles are monthly, and a monthly review is goals only.
export const RBA: CompanyBundle = bundleFor("co-rba")!;
// Kingdom is the company with every module on, used by the module page tests and the demo.
export const KINGDOM: CompanyBundle = bundleFor("co-kingdom")!;

export function fakeSession(profile: Profile): Session {
  return {
    access_token: "test-access-token",
    refresh_token: "test-refresh-token",
    expires_in: 3600,
    token_type: "bearer",
    user: {
      id: profile.id,
      email: profile.email,
      aud: "authenticated",
      app_metadata: {},
      user_metadata: {},
      created_at: profile.created_at,
    },
  } as unknown as Session;
}

export type Persona = "admin" | "employee" | "rococo" | "owner" | "manager";

// Each persona is the first person holding that role. At Klasik and RBA the admin is still the
// first person; at Kingdom the owner is Marcus Lee and the admin is Avery Stone. The manager is
// RBA's Harper Quinn and Kingdom's Jules Carter; Klasik has none, so its manager persona is the
// employee persona, which is what a company with no manager offers.
function personaProfile(persona: Persona, bundle: CompanyBundle): Profile {
  if (persona === "rococo") return ROCOCO;
  const first = (role: Role) => bundle.profiles.find((p) => p.role === role);
  if (persona === "owner") return first("owner") ?? bundle.profiles[0];
  if (persona === "manager") return first("manager") ?? personaProfile("employee", bundle);
  if (persona === "admin") return first("admin") ?? bundle.profiles[0];
  return bundle.profiles[1];
}

// A Rococo admin with company null is on the portfolio.
export function makeHub(persona: Persona, company: Company | null = KLASIK.company): HubValue {
  const bundle = (company ? bundleFor(company.id) : undefined) ?? KLASIK;
  const profile = personaProfile(persona, bundle);
  const isRococo = persona === "rococo";
  return {
    session: fakeSession(profile),
    profile,
    company,
    companies: isRococo ? COMPANIES : company ? [company] : [],
    isRococo,
    isAdmin: isRococo || isCompanyAdminRole(profile.role),
    isLead: isRococo || isLeadRole(profile.role),
    // The same rule the app applies, over the mock's map, so a test can change what a role may
    // do with setMockCapabilities. Read live, so a change takes effect on the next call.
    can: (capability) => {
      if (!company) return isRococo;
      const level = mockCapabilityMap(company.id)[capability];
      return isRococo ? meets(profile.role, true, level) : company.id === profile.company_id && meets(profile.role, false, level);
    },
    setActiveCompanyId: () => undefined,
    refreshProfile: async () => undefined,
    refreshCompanies: async () => undefined,
  };
}

// The browser preview harness picks a persona and company from the URL
// (?persona=employee&company=kingdom); tests never set these and get the Klasik admin.
export function personaFromLocation(): { profile: Profile; company: Company } {
  const search = typeof window !== "undefined" ? window.location.search : "";
  const params = new URLSearchParams(search);
  const remembered = readRemembered();
  const slug = params.get("company") ?? remembered.company ?? "klasik";
  const persona = (params.get("persona") ?? remembered.persona ?? "admin") as Persona;
  remember(persona, slug);
  const company = COMPANIES.find((c) => c.slug === slug) ?? KLASIK.company;
  const bundle = bundleFor(company.id) ?? KLASIK;
  return { profile: personaProfile(persona, bundle), company };
}

// Who is acting on a company's rows, for the mocks that judge who may do what (mocks/gsrOnDemand.ts).
// First the person recorded in src/test/actingPerson.ts: the hub a page test rendered (renderWithHub
// records it) or one a unit test set. Failing that, the demo persona of the address, as the person
// holding that role in the company the way makeHub(persona, company) picks them; that is the demo's
// path, which never renders through renderWithHub. Failing both, the company's admin. A persona
// string that is not one of the five, or a company with no sample data, is an error rather than
// someone else quietly acting. A documented persona a company lacks keeps makeHub's stand-in: the
// owner at Klasik and RBA is the admin, the manager at Klasik is the employee.
const PERSONAS: readonly Persona[] = ["admin", "employee", "rococo", "owner", "manager"];
export function personaIn(companyId: string): Profile {
  const recorded = actingPerson();
  if (recorded) return recorded;
  const remembered = readRemembered();
  const persona = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "").get("persona") ?? remembered.persona ?? "admin";
  const bundle = bundleFor(companyId);
  if (!PERSONAS.includes(persona as Persona) || !bundle) {
    throw new Error(`The demo persona "${persona}" matches nobody at ${bundle?.company.name ?? companyId}.`);
  }
  return personaProfile(persona as Persona, bundle);
}

// The demo's in-app redirects drop the query string, so the last persona is kept for the tab.
function readRemembered(): { persona: string | null; company: string | null } {
  try {
    return { persona: sessionStorage.getItem("demo.persona"), company: sessionStorage.getItem("demo.company") };
  } catch {
    return { persona: null, company: null };
  }
}

function remember(persona: string, company: string): void {
  try {
    sessionStorage.setItem("demo.persona", persona);
    sessionStorage.setItem("demo.company", company);
  } catch {
    // Storage blocked: the URL still works.
  }
}
