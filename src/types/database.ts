// Hand-written row types mirroring supabase/migrations/, which are the source of truth;
// update both together. Timestamps are ISO strings as delivered by PostgREST; numerics
// arrive as JSON numbers. Label maps for every enum live here so pages, badges, and
// selects all agree on one vocabulary.

import type { ScoringType } from "../lib/gsr/scoring.ts";
import type { FieldMapEntry, FieldType, SourceConfig, SyncProvider, TargetModule } from "../../supabase/functions/_shared/sync/types.ts";
export type { FieldType, FieldMapEntry, SourceConfig, SheetsSourceConfig, QuickBooksSourceConfig, SyncProvider, TargetModule } from "../../supabase/functions/_shared/sync/types.ts";

export type ThemeKey = "rococo" | "klasik" | "kingdom" | "rba";
export type Role = "owner" | "admin" | "manager" | "employee";

// Company capabilities (0040). The catalog names each power and the lowest role that holds it by
// default; a company's override row replaces that level for that company. "rococo" is a level no
// company role meets.
export type CapabilityKey =
  | "pay"
  | "company_settings"
  | "audit_log"
  | "milestones_edit"
  | "wins_post"
  | "sync_run"
  | "production_view";
export type CapabilityLevel = Role | "rococo";

export interface Capability {
  key: CapabilityKey;
  default_min_role: CapabilityLevel;
  sort_order: number;
}

export interface CompanyCapability {
  id: string;
  company_id: string;
  capability: CapabilityKey;
  min_role: CapabilityLevel;
}

export interface Company {
  id: string;
  slug: string;
  name: string;
  theme_key: ThemeKey;
  logo_url: string | null;
  // Module keys a Rococo admin switched on (0024). Raw text[]: unknown keys are allowed and ignored; read only through lib/modules.ts.
  modules: string[];
  // The company's own named time zone (0037), America/New_York unless an admin sets another. A repeating task's next due date counts from the day here.
  time_zone: string;
  // Days a win stays on Home (0042); null keeps the five newest with no age limit. Rococo-only.
  wins_home_days: number | null;
  // Whether the company keeps the manual Financials page (0042); true is today's behaviour. Rococo-only.
  manual_financials: boolean;
  // How the company runs its Goal Setting Reviews (0047): inside review cycles, or on their own with no cycle.
  gsr_mode: GsrMode;
  created_at: string;
  updated_at: string;
}

// The four nav sections. 0031's external_links.nav_group check uses the same four values.
export type LinkNavGroup = "home" | "sales_finance" | "production" | "people_hr";

// A company's links to its own outside tools (0031). The audience is enforced by RLS, never by a screen.
export type LinkProvider = "monday" | "quickbooks" | "google_sheets" | "airtable" | "looker_studio" | "other";
export type LinkAudience = "admins" | "everyone";
export const LINK_PROVIDER_LABELS: Record<LinkProvider, string> = { monday: "Monday", quickbooks: "QuickBooks", google_sheets: "Google Sheets", airtable: "Airtable", looker_studio: "Looker Studio", other: "Other" };
export const LINK_AUDIENCE_LABELS: Record<LinkAudience, string> = { admins: "Admins only", everyone: "Everyone" };
export interface ExternalLink {
  id: string; company_id: string; nav_group: LinkNavGroup; label: string; destination_note: string | null;
  url: string; provider: LinkProvider; embed_url: string | null; embed_is_public: boolean;
  audience: LinkAudience; sort_order: number;
  created_by: string | null; updated_by: string | null; created_at: string; updated_at: string;
}

// What the anonymous login screen may see of a company.
export interface PublicCompany {
  id: string;
  name: string;
  slug: string;
  theme_key: ThemeKey;
  logo_url: string | null;
}

export interface CompanyDomain {
  domain: string;
  company_id: string;
  created_at: string;
}

export interface Profile {
  // The person, stable whether or not they have signed in.
  id: string;
  // The account, once they have one. Null for staff an admin set up but has not invited yet.
  user_id: string | null;
  email: string;
  full_name: string | null;
  title: string | null;
  // Null until an invitation or domain match places the user; unassigned users see a
  // holding screen.
  company_id: string | null;
  role: Role;
  is_rococo_admin: boolean;
  is_active: boolean;
  // Employment details, set by admins. A person may edit their own phone.
  hire_date: string | null;
  phone: string | null;
  department: string | null;
  reports_to: string | null;
  // The job they do here (job_roles), set by an admin. Null until placed.
  job_role_id: string | null;
  // Read-only mirror of division_ids for one release (0038): the single division when there is
  // exactly one, otherwise null. Read division_ids; never write this.
  division_id: string | null;
  // The parts of the company they work in (company_divisions), set by an admin. Empty for none;
  // every division of the company means "Both" at a two-division company (0038).
  division_ids: string[];
  // Sees the division split (Combined / North / South) though not an owner. Only an owner of the
  // company or a Rococo admin may set it (0035, guard_profile_fields).
  can_view_divisions: boolean;
  // Which people an admin or manager may see beyond their own reporting chain (0038): every
  // division, or the listed ones. People with no division are visible to every admin. Only an
  // owner or Rococo sets these; owners always see everyone.
  view_all_divisions: boolean;
  view_division_ids: string[];
  // The rhythm their Goal Setting Review runs at (0046): how often one is due, read in a company
  // whose GSRs are on demand (0047) by the due flag (dueFor, lib/gsr/onDemand.ts).
  gsr_cadence: GsrCadence;
  created_at: string;
  updated_at: string;
}

// An address on the Rococo admin list (0051). The list is the source of truth for Rococo access;
// profiles.is_rococo_admin only mirrors it, written by the database when an entry is added or removed.
export interface RococoAdmin { id: string; email: string; added_by: string | null; added_at: string }
// A list entry with the person at that address, when there is one.
export interface RococoAdminEntry extends RococoAdmin { name: string | null; profile_id: string | null }

// A person's name card, readable by everyone in their company (0038). Names on screens that are
// not about the person (who assigned a task, who owns a milestone, who wrote a note) come from
// here; everything else about a person is read through profiles, which RLS narrows to the
// people the viewer may see.
export interface DirectoryEntry {
  id: string;
  company_id: string;
  full_name: string | null;
  title: string | null;
  is_active: boolean;
}

// A job at this company, with the dashboard modules the people in it get. Company data.
export type DashboardModule = "financials";
export const DASHBOARD_MODULE_LABELS: Record<DashboardModule, string> = {
  financials: "Financial figures (their own targets and results for the year)",
};
export interface JobRole {
  id: string;
  company_id: string;
  name: string;
  description: string | null;
  dashboard_modules: DashboardModule[];
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// A goal a job role brings into every month's Goal Setting Review, set once by an admin.
export interface JobRoleGoal {
  id: string;
  company_id: string;
  job_role_id: string;
  title: string;
  description: string | null;
  kind: "professional" | "personal" | "role";
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// A person's own financial figure for the year: what they own, target and current, and where
// the number came from. Manual today; the integrations write the same rows with their source.
export type FinancialSource = "manual" | "quickbooks" | "ghl";
export const FINANCIAL_SOURCE_LABELS: Record<FinancialSource, string> = {
  manual: "Entered by hand",
  quickbooks: "QuickBooks",
  ghl: "GoHighLevel",
};
export interface EmployeeFinancial {
  id: string;
  company_id: string;
  employee_id: string;
  year: number;
  metric: string;
  target: number | null;
  current: number | null;
  source: FinancialSource;
  note: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// A personal KPI for the year: the target as people say it, where it stands, hit or not.
export interface EmployeeKpi {
  id: string;
  company_id: string;
  employee_id: string;
  year: number;
  name: string;
  target_display: string | null;
  current_display: string | null;
  target_numeric: number | null;
  current_numeric: number | null;
  is_hit: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// A category a company groups its deliverables under: "BD & Sales", "Production".
export interface DeliverableCategory {
  id: string;
  company_id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// One deliverable heading for a person for the year. Its score is derived from its tasks, so
// there is no target or actual column here: see lib/gsr/deliverables.ts.
export interface EmployeeDeliverable {
  id: string;
  company_id: string;
  employee_id: string;
  // Null when the category it sat in was deleted; it shows as uncategorized until refiled.
  category_id: string | null;
  year: number;
  name: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// A support task under a deliverable. The rating is where the person is actually measured:
// 0 Miss, 1 Partial, 2 Hit, 3 Exceeded, null until it is rated.
export interface DeliverableTask {
  id: string;
  company_id: string;
  employee_id: string;
  deliverable_id: string;
  name: string;
  note: string | null;
  rating: number | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// One line of a person's compensation: base, a stipend, a match, performance pay. Annual
// amounts; the monthly figure is derived. Readable by the person and their admins only.
export interface CompensationItem {
  id: string;
  company_id: string;
  employee_id: string;
  name: string;
  annual_amount: number;
  note: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface Invitation {
  id: string;
  company_id: string;
  email: string;
  role: Role;
  title: string | null;
  // The roster row this invitation is for. Signing in claims that profile instead of making
  // a second one.
  profile_id: string | null;
  invited_by: string | null;
  created_at: string;
  accepted_at: string | null;
  // When the invitation email last went out (0048). Only the notify function writes it, and it
  // sends again only once this is more than 10 minutes old.
  last_emailed_at: string | null;
}

// GSR ---------------------------------------------------------------------------------------

// The scoring engine owns this union; re-exported so row types and pages share one name.
export type { ScoringType };

export interface GsrPillar {
  id: string;
  company_id: string;
  name: string;
  description: string | null;
  weight: number;
  scoring_type: ScoringType;
  rating_scale_max: number;
  // How many goals a month must carry for a 'gsr_goals' pillar; read by no other type (0022).
  required_goals: number;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// The pillars a completed review was signed off with, frozen with its ratings (0022). A completed
// review is scored with these from then on, so re-weighting or adding a pillar never moves it.
export interface PillarSnapshot {
  id: string;
  name: string;
  weight: number;
  scoring_type: ScoringType;
  rating_scale_max: number;
  required_goals: number;
}

// A person's current rating on one criterion: the working copy between reviews, set on the
// profile and frozen into a review's review_scores rows when that review is completed.
export interface ImpactScore {
  id: string;
  company_id: string;
  employee_id: string;
  pillar_id: string;
  criterion_id: string;
  rating: number;
  note: string | null;
  set_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface GsrCriterion {
  id: string;
  pillar_id: string;
  company_id: string;
  name: string;
  description: string | null;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type Cadence = "monthly" | "quarterly" | "annual" | "custom";
// The rhythms a person's Goal Setting Review can run at (profiles.gsr_cadence, 0046).
export type GsrCadence = "none" | "daily" | "weekly" | "biweekly" | "monthly" | "quarterly";
// Whether a company's GSRs sit inside review cycles or stand on their own (companies.gsr_mode, 0047).
export type GsrMode = "periods" | "on_demand";
// What a cycle is for: a Goal Setting Review period or a scored review (review_cycles.kind, 0046).
export type CycleKind = "gsr" | "review";
export type CycleStatus = "open" | "closed";

export interface ReviewCycle {
  id: string;
  company_id: string;
  name: string;
  kind: CycleKind;
  cadence: Cadence;
  period_start: string;
  period_end: string;
  theme: string | null;
  theme_description: string | null;
  status: CycleStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type ReviewStatus = "not_started" | "in_progress" | "complete";
export type PreviousStatus = "hit" | "partial" | "miss" | "pending";

export interface Review {
  id: string;
  // The cycle a review sits in; null on a GSR that stands on its own (0047, see Gsr below).
  cycle_id: string | null;
  company_id: string;
  employee_id: string;
  status: ReviewStatus;
  previous_status: PreviousStatus | null;
  manager_feedback: string | null;
  peer_feedback: string | null;
  client_feedback: string | null;
  employee_reflection: string | null;
  reviewer_id: string | null;
  completed_at: string | null;
  // Written by the database when the review is marked complete, cleared on reopen.
  pillar_snapshot: PillarSnapshot[] | null;
  // A monthly GSR's score, 0 to 100, locked in by an admin marking the month complete where the
  // company scores its GSRs; null otherwise, and cleared on reopen (0023).
  gsr_score: number | null;
  // The opening discussion of a monthly review: "What would help you do your job better?". The
  // person and their admins write it while the review is open; sign-off freezes it (0035).
  support_discussion: string | null;
  // Stamped by the database (0047): the day a GSR that stands on its own began and the day it was
  // marked done. Null on a cycle review.
  started_on: string | null;
  done_on: string | null;
  created_at: string;
  updated_at: string;
}

// A GSR that stands on its own: a review row with no cycle and a start day.
export type Gsr = Omit<Review, "cycle_id" | "started_on"> & { cycle_id: null; started_on: string };

// A row of the view gsr_last_started (0047): the day each person's last GSR began.
export interface GsrLastStarted {
  company_id: string;
  employee_id: string;
  last_started_on: string;
}

export interface ReviewScore {
  id: string;
  review_id: string;
  company_id: string;
  pillar_id: string;
  criterion_id: string | null;
  label: string | null;
  rating: number | null;
  target: number | null;
  actual: number | null;
  notes: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// The month's focus topic GSR is a role or professional goal marked is_focus (0023), not a kind.
export type GoalKind = "professional" | "personal" | "role";
export type GoalStatus = "not_started" | "in_progress" | "on_track" | "achieved" | "missed";
// A goal belongs to a review cycle (the month's goals), to a year (a yearly goal), or to no
// fixed period at all: a BHAG, the big goal three to five years out.
export type GoalScope = "cycle" | "year" | "bhag";

export interface ActionStep {
  text: string;
  done: boolean;
}

export interface Goal {
  id: string;
  company_id: string;
  employee_id: string;
  cycle_id: string | null;
  // The GSR a goal belongs to when the company runs GSRs on demand (0047); null otherwise.
  review_id: string | null;
  kind: GoalKind;
  // The month's focus topic GSR: the person's #1 GSR, inspired by the cycle's focus topic, always
  // a role or professional goal, at most one a month (0023).
  is_focus: boolean;
  title: string;
  description: string | null;
  status: GoalStatus;
  // A monthly goal's steps, which the review reads. Always empty on a yearly or BHAG goal: their
  // steps are private to the owner and live in goal_private (0021). Notes live in goal_notes.
  action_steps: ActionStep[];
  // 0..100; 100 is complete, and a settled period reads anything less as a miss.
  progress: number;
  scope: GoalScope;
  year: number | null;
  // How it landed, written in the following review ("Why?").
  outcome_note: string | null;
  // Deprecated and always null: notes moved to goal_notes (0021), which emptied this column and
  // left it only so an old tab still loaded. The service no longer selects it, since a later
  // migration may drop it, so a goal from the app never carries it; nothing shows it or writes it.
  progress_notes?: string | null;
  // The goal this one was carried forward from, when a missed goal was restated.
  carried_from_goal_id: string | null;
  sort_order: number;
  // The profile of whoever filed it, stamped by the database (0035; an account id before that).
  // A goal filed by someone other than its person is locked for that person: see goalLockedFor
  // in lib/gsr/goals.ts. Null reads as the person's own.
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

// One dated entry in a goal's notes log. Information only: nothing scores a note. A monthly goal's
// notes are read by the person and their admins, the record the meeting works from; a yearly or
// BHAG goal's notes are the person's alone (RLS, 0021).
export interface GoalNote {
  id: string;
  goal_id: string;
  company_id: string;
  employee_id: string;
  // Who wrote it; null for a note carried over from the old single notes box.
  author_id: string | null;
  body: string;
  created_at: string;
  updated_at: string;
}

// The private half of a yearly or BHAG goal: its action steps, readable by its owner only.
export interface GoalPrivate {
  goal_id: string;
  company_id: string;
  employee_id: string;
  action_steps: ActionStep[];
  created_at: string;
  updated_at: string;
}

// A person an admin has left out of one review cycle (0034). Everyone active is in a cycle
// unless a row here says otherwise; adding them back deletes the row.
export interface CycleOmission {
  cycle_id: string;
  employee_id: string;
  company_id: string;
  reason: string | null;
  // The admin who left them out; null once that profile is gone.
  omitted_by: string | null;
  created_at: string;
}

// A month's focus topic on a company's calendar (0035): one per company per month, planned ahead.
// month is always the first of the month (YYYY-MM-01).
export interface FocusTopic {
  id: string;
  company_id: string;
  month: string;
  theme: string;
  description: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

// Role scorecards (0035) ----------------------------------------------------------------------

// A percent is stored 0..100, a rating 1..scale_max, a number as is. The database checks it.
export type MetricKind = "percent" | "rating" | "number";
export const METRIC_KIND_LABELS: Record<MetricKind, string> = {
  percent: "Percent",
  rating: "Rating",
  number: "Number",
};

// What a job role is scored on each month. company_id comes from the job role by trigger.
export interface RoleMetric {
  id: string;
  company_id: string;
  job_role_id: string;
  name: string;
  description: string | null;
  kind: MetricKind;
  // Null until the company sets one: shown, never judged.
  target: number | null;
  // The top of a rating's scale (2..10). Read only for kind 'rating'.
  scale_max: number;
  higher_is_better: boolean;
  // Entered once per assigned project each month instead of once for the month.
  per_project: boolean;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

// A person's result on one metric for one month (and one project, for a per-project metric).
// Unique per employee, metric, month and project (no project counts as one value).
export interface MetricEntry {
  id: string;
  company_id: string;
  employee_id: string;
  metric_id: string;
  // Always the first of a month (YYYY-MM-01).
  period_month: string;
  project_id: string | null;
  value: number;
  note: string | null;
  entered_by: string | null;
  created_at: string;
  updated_at: string;
}

// One note per project on a review (0035). Admins write; the person reads their own.
export interface ReviewProjectNote {
  id: string;
  company_id: string;
  review_id: string;
  project_id: string;
  note: string | null;
  created_at: string;
  updated_at: string;
}

// A part of a company (RBA South, RBA North) that people belong to (0035).
export interface CompanyDivision {
  id: string;
  company_id: string;
  name: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// Who works on which project (0035). company_id comes from the project by trigger.
export interface ProjectAssignment {
  id: string;
  company_id: string;
  project_id: string;
  employee_id: string;
  // What they do on it, in the company's words ("Project manager"). Optional.
  role: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompanyGoal {
  id: string;
  company_id: string;
  year: number;
  name: string;
  target_display: string | null;
  current_display: string | null;
  target_numeric: number | null;
  current_numeric: number | null;
  is_hit: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// Library -----------------------------------------------------------------------------------

// An SOP version's editor document (0053): a tree of nodes in the editor's schema
// (src/lib/sops/schema.ts), stored as JSON. Structurally the editor's own JSONContent.
export interface SopDocJson {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: SopDocJson[];
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  text?: string;
  [key: string]: unknown;
}

export type SopStatus = "draft" | "published" | "archived";

// A company's own SOP category (0053). Retired ones are kept for the SOPs already filed under
// them and are no longer offered for new ones.
export interface SopCategory {
  id: string;
  company_id: string;
  name: string;
  sort_order: number;
  retired_at: string | null;
  created_at: string;
}

// An SOP. Who created and last updated it are stamped by the database, with their names kept on
// the row because an employee reads the SOP but not every profile (0053). body_text, the current
// version's plain text, is only read when searching.
export interface Sop {
  id: string;
  company_id: string;
  title: string;
  category_id: string | null;
  summary: string | null;
  status: SopStatus;
  tags: string[];
  current_version: number;
  created_by: string | null;
  updated_by: string | null;
  created_by_profile_id: string | null;
  created_by_name: string | null;
  updated_by_profile_id: string | null;
  updated_by_name: string | null;
  created_at: string;
  updated_at: string;
  body_text?: string | null;
}

// A saved version, permanent once written. A version from before 0053 has Markdown (body_md);
// every later one has an editor document (body_json). body_text is the database's own.
export interface SopVersion {
  id: string;
  sop_id: string;
  company_id: string;
  version: number;
  body_md: string | null;
  body_json: SopDocJson | null;
  body_text: string | null;
  change_note: string | null;
  created_by: string | null;
  author_profile_id: string | null;
  author_name: string | null;
  created_at: string;
}

// A person's sign-off on an SOP (0053): the version they signed, their name and the time, all
// stamped by the database. Read by the person and their company's admins.
export interface SopSignoff {
  id: string;
  company_id: string;
  sop_id: string;
  profile_id: string;
  version: number;
  signer_name: string | null;
  signed_at: string;
}

export interface SopAttachment {
  id: string;
  sop_id: string;
  company_id: string;
  file_name: string;
  file_path: string;
  content_type: string | null;
  size_bytes: number | null;
  created_by: string | null;
  created_at: string;
}

export type ResourceKind = "link" | "file" | "template" | "video" | "doc";

export interface Resource {
  id: string;
  company_id: string;
  title: string;
  description: string | null;
  kind: ResourceKind;
  url: string | null;
  file_path: string | null;
  file_name: string | null;
  tags: string[];
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

// Labels ------------------------------------------------------------------------------------

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  manager: "Manager",
  employee: "Employee",
};

export const SCORING_TYPE_LABELS: Record<ScoringType, string> = {
  rating: "Rated criteria",
  deliverables: "Target vs actual",
  deliverables_module: "Deliverables module",
  gsr_goals: "Monthly GSRs",
};

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  complete: "Complete",
};

export const PREVIOUS_STATUS_LABELS: Record<PreviousStatus, string> = {
  hit: "Hit",
  partial: "Partial",
  miss: "Miss",
  pending: "Pending",
};

export const GOAL_KIND_LABELS: Record<GoalKind, string> = {
  professional: "Professional",
  personal: "Personal",
  role: "Role",
};

export const GOAL_STATUS_LABELS: Record<GoalStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  on_track: "On track",
  achieved: "Achieved",
  missed: "Missed",
};

export const SOP_STATUS_LABELS: Record<SopStatus, string> = {
  draft: "Draft",
  published: "Published",
  archived: "Archived",
};

export const RESOURCE_KIND_LABELS: Record<ResourceKind, string> = {
  link: "Link",
  file: "File",
  template: "Template",
  video: "Video",
  doc: "Document",
};

export function keysOf<K extends string>(labels: Record<K, string>): K[] {
  return Object.keys(labels) as K[];
}

// Financials and marketing (Phase 2) --------------------------------------------------------

export type PeriodType = "month" | "quarter" | "year";
export type SnapshotSource = "manual" | "csv" | "quickbooks";

export interface FinancialSnapshot {
  id: string;
  company_id: string;
  period_type: PeriodType;
  period_start: string;
  period_end: string;
  revenue: number;
  cogs: number;
  opex: number;
  net_profit: number | null;
  cash_on_hand: number | null;
  notes: string | null;
  source: SnapshotSource;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type CampaignStatus = "planned" | "active" | "paused" | "complete";

export interface MarketingCampaign {
  id: string;
  company_id: string;
  name: string;
  channel: string | null;
  status: CampaignStatus;
  start_date: string | null;
  end_date: string | null;
  budget: number | null;
  actual_spend: number | null;
  goal: string | null;
  key_metric_label: string | null;
  key_metric_value: number | null;
  results: string | null;
  notes: string | null;
  sort_order: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

// Tasks
// A task's priority (0036).
export type TaskPriority = "low" | "medium" | "high";
// How often a task repeats (0036); completing one opens the next copy, dated by the database.
export type TaskRecurrence = "daily" | "weekly" | "biweekly" | "monthly" | "quarterly" | "yearly";
// A task a company assigns to a person (0036). Only the database writes next_task_id and notified_assignee_id.
export interface Task {
  id: string; company_id: string; title: string; description: string | null;
  assignee_id: string | null; created_by: string | null; due_date: string | null;
  priority: TaskPriority; recurrence: TaskRecurrence | null; campaign_id: string | null;
  // The monthly GSR goal (goals, scope 'cycle') this task serves, which must be the assignee's own
  // (0039). Informational: it never moves the goal's completion or any score.
  goal_id: string | null;
  // The published SOP this task asks the assignee to complete (0053). Their sign-off closes it.
  sop_id: string | null;
  // When it was given to its person: stamped by the database on insert and whenever its person or
  // its SOP changes (0053). Only a sign-off at or after it finishes a task on an SOP.
  assigned_at: string;
  completed_at: string | null; completed_by: string | null; next_task_id: string | null;
  notified_assignee_id: string | null; created_at: string; updated_at: string;
}
// One checklist line on a task (0036); its company is copied from the task by trigger.
export interface TaskStep { id: string; task_id: string; company_id: string; title: string; sort_order: number; done_at: string | null; }
// A task with its steps in order, as the task pages read it (0036).
export type TaskWithSteps = Task & { steps: TaskStep[] };

export const PERIOD_TYPE_LABELS: Record<PeriodType, string> = {
  month: "Monthly",
  quarter: "Quarterly",
  year: "Annual",
};

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  planned: "Planned",
  active: "Active",
  paused: "Paused",
  complete: "Complete",
};

// Suggestions for the channel field; it stays free text so a company can name its own.
export const CAMPAIGN_CHANNELS = [
  "Google Ads",
  "Meta Ads",
  "SEO",
  "Email",
  "Referral program",
  "Events",
  "Print",
  "Signage",
  "Social (organic)",
  "Direct mail",
];

// A company's connection to an outside system, made by its own admin signing in to that system
// from Company Hub. The status row is all the browser sees; tokens live in connection_tokens,
// and each sign-in's single-use nonce in connection_states, which only the connections Edge
// Function reads, so neither has a type here. A new provider is a new key here and a new entry
// in that function's registry.
export type ConnectionProvider = "gohighlevel" | "quickbooks" | "google_sheets" | "monday";
export const CONNECTION_PROVIDER_LABELS: Record<ConnectionProvider, string> = {
  gohighlevel: "GoHighLevel",
  quickbooks: "QuickBooks Online",
  google_sheets: "Google Sheets",
  monday: "Monday.com",
};
// A tool a company has asked for from the Connections catalog (0050): one row per company per tool,
// keyed by the catalog's connector key (src/lib/connectors.ts). Members and Rococo read; admins of
// the company, or a Rococo admin acting for it, ask and withdraw. requested_by is stamped by the
// database as whoever asked, and clears if that person is deleted. Rows are never edited.
export interface ConnectorRequest {
  id: string;
  company_id: string;
  connector_key: string;
  requested_by: string | null;
  requested_at: string;
}

export type ConnectionStatus = "not_connected" | "connected" | "error";
export interface CompanyConnection {
  id: string;
  company_id: string;
  provider: ConnectionProvider;
  status: ConnectionStatus;
  // No account id here: the row's account id column is always null since 0052, and the provider's
  // account id lives sealed in connection_tokens, which only the connections function reads.
  external_account_name: string | null;
  scopes: string | null;
  connected_by: string | null;
  connected_at: string | null;
  last_synced_at: string | null;
  last_error: string | null;
  settings: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

// Data sources
// What a company reads from its own accounts, each run of a sync, and the records a run brought
// in (0030). Records are read-only; only the sync writes them. The shapes a sync works with live
// in supabase/functions/_shared/sync/types.ts, shared with the connections function.
export const TARGET_MODULE_LABELS: Record<TargetModule, string> = {
  sales_reporting: "Sales reporting",
  financial_reporting: "Financial reporting",
  controls: "Controls",
  pm_capacity: "PM capacity",
};
export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  text: "Text",
  number: "Number",
  currency: "Currency",
  percent: "Percent",
  date: "Date",
};
export type SyncRunStatus = "running" | "succeeded" | "failed" | "abandoned";
export type SyncTrigger = "schedule" | "manual";
export interface SyncSource {
  id: string;
  company_id: string;
  connection_id: string;
  provider: SyncProvider;
  name: string;
  target_module: TargetModule;
  config: SourceConfig;
  field_map: FieldMapEntry[];
  record_key: string[];
  sync_weekday: number | null; // the lowest day of sync_weekdays, kept in step by the database (0045)
  sync_weekdays: number[] | null; // 0 = Sunday .. 6 = Saturday, sorted
  sync_time: string | null;
  sync_timezone: string | null;
  stale_after_hours: number | null;
  stale_business_days: boolean;
  enabled: boolean;
  current_run_id: string | null;
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_status: SyncRunStatus | null;
  last_error: string | null;
  sync_requested_at: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}
export interface SyncRun {
  id: string;
  company_id: string;
  source_id: string;
  connection_id: string;
  trigger_kind: SyncTrigger;
  requested_by: string | null;
  status: SyncRunStatus;
  started_at: string;
  finished_at: string | null;
  rows_read: number;
  rows_applied: number;
  rows_blank: number;
  error_detail: unknown | null;
}
export interface SyncRecord {
  id: string;
  company_id: string;
  source_id: string;
  run_id: string;
  record_key: string;
  data: Record<string, string | number | null>;
  source_ref: Record<string, unknown>;
  created_at: string;
}

// Audit
// One recorded change to a role, access, company setting, domain, connection, pillar weight or
// job-role module (0025). The database writes these by trigger and only Rococo admins read them.
// changed holds each watched column that moved, with its value before and after; an insert has
// old null throughout and a delete has new null throughout.
export type AuditAction = "insert" | "update" | "delete";
export type AuditActorKind = "user" | "rococo" | "system";
export const AUDIT_ACTOR_KIND_LABELS: Record<AuditActorKind, string> = { user: "Company user", rococo: "Rococo", system: "System" };
export interface AuditEvent {
  id: string;
  company_id: string | null;
  table_name: string;
  row_id: string;
  action: AuditAction;
  changed: Record<string, { old: unknown; new: unknown }>;
  actor_user_id: string | null;
  actor_profile_id: string | null;
  actor_kind: AuditActorKind;
  created_at: string;
}

// Production
// Projects a company enters by hand (0026), each with an ordered list of milestones and letters.
// Members read them and admins write them; a milestone takes its company from its project by
// trigger. A milestone is not started, in progress or complete (0043); the database keeps the
// status and completed_on in step, so complete always has a completed-on date. Nothing is
// deleted; both are archived.
export type ProjectSource = "manual";
export interface Project {
  id: string; company_id: string; name: string; reference: string | null; notes: string | null;
  source: ProjectSource; source_key: string | null; archived_at: string | null;
  created_by: string | null; updated_by: string | null; created_at: string; updated_at: string;
}
export type MilestoneKind = "milestone" | "letter";
export const MILESTONE_KIND_LABELS: Record<MilestoneKind, string> = { milestone: "Milestone", letter: "Letter" };
export type MilestoneStatus = "not_started" | "in_progress" | "complete";
export const MILESTONE_STATUS_LABELS: Record<MilestoneStatus, string> = { not_started: "Not started", in_progress: "In progress", complete: "Complete" };
export interface ProjectMilestone {
  id: string; company_id: string; project_id: string; title: string; description: string | null;
  kind: MilestoneKind; sort_order: number; target_date: string | null; status: MilestoneStatus;
  responsible_profile_id: string | null; completed_on: string | null; archived_at: string | null;
  created_by: string | null; updated_by: string | null; created_at: string; updated_at: string;
}
// A company's standard milestones (0044): the items every new project starts with. A database
// trigger copies the live rows, in order, onto a project when it is created; editing the list
// later never reaches back into a project. Members read, admins write, nothing is deleted.
export interface MilestoneTemplate {
  id: string; company_id: string; title: string; kind: MilestoneKind; sort_order: number;
  archived_at: string | null; created_at: string; updated_at: string;
}

// Wins
// Wins a company records by hand (0027). Members read them and admins write them. A write from
// the browser is always manual: the database forces source_type and clears source_ref, so a
// later import can be told apart. Nothing is deleted; a win is archived.
export type WinSourceType = "manual";
export const WIN_SOURCE_LABELS: Record<WinSourceType, string> = { manual: "Manual" };
export interface Win {
  id: string; company_id: string; title: string; description: string | null; won_on: string;
  project_id: string | null; source_type: WinSourceType; source_ref: Record<string, unknown> | null;
  archived_at: string | null; created_by: string | null; updated_by: string | null;
  created_at: string; updated_at: string;
}

// Custom reports
// A figure or chart a company's admins built on the Reporting page from a connected source
// (0056). The row is the whole definition: what is drawn, which connection it reads, what it
// reads there, how it is formatted and where it sits. The shapes a read works with live in
// supabase/functions/_shared/reports/types.ts, shared with the connections function.
export type { VizType, ReportProvider, SheetsRef, QuickBooksRef, MondayRef, MondayCombine, MondaySplit, SourceRef, ReportData, ReportResult, ReportErrorCode, SeriesPoint, TableCell } from "../../supabase/functions/_shared/reports/types.ts";
export type ReportFormat = "number" | "currency" | "percent";
export interface ReportOptions {
  format?: ReportFormat;
}
export interface ReportComponent {
  id: string;
  company_id: string;
  connection_id: string;
  provider: import("../../supabase/functions/_shared/reports/types.ts").ReportProvider;
  title: string;
  viz_type: import("../../supabase/functions/_shared/reports/types.ts").VizType;
  source_ref: import("../../supabase/functions/_shared/reports/types.ts").SourceRef;
  options: ReportOptions;
  position: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}
