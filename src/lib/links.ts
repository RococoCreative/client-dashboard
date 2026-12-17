// How a company's links to its outside tools are grouped for reading: one category per link
// (external_links.nav_group, 0031), in a fixed order, each sorted by the order an admin set and
// then by label. The category also decides which section page repeats the link (Sales & Finance,
// Production); General links show on Home and Resources only. Shared by every screen that lists
// links, so Resources, Home and the admin panel always agree.
//
// It also holds the one rule for showing an outside page inside the hub: only a page on one of the
// trusted hosts below may be framed. The same list is the frame policy the app is served with
// (vercel.json) and the check the database makes on a saved embed link (0057); links.test.ts holds
// the three together. A pasted link is turned into what to save by viewFromLink, so nobody has to
// know a tool's embed address.
import type { ExternalLink, LinkNavGroup, LinkProvider } from "../types/database.ts";

export const LINK_GROUPS: readonly LinkNavGroup[] = ["home", "sales_finance", "production", "people_hr"];

export const LINK_GROUP_LABELS: Record<LinkNavGroup, string> = {
  home: "General",
  sales_finance: "Sales & Finance",
  production: "Production",
  people_hr: "People",
};

export function byLinkOrder(a: ExternalLink, b: ExternalLink): number {
  return a.sort_order - b.sort_order || a.label.localeCompare(b.label);
}

// The links in their categories, empty categories left out.
export function groupLinks(links: readonly ExternalLink[]): Array<{ group: LinkNavGroup; links: ExternalLink[] }> {
  return LINK_GROUPS.map((group) => ({ group, links: links.filter((link) => link.nav_group === group).sort(byLinkOrder) })).filter((g) => g.links.length > 0);
}

// The hosts whose pages may be shown inside the hub.
export const EMBED_HOSTS = ["docs.google.com", "airtable.com", "view.monday.com", "lookerstudio.google.com"] as const;

function parse(url: string): URL | null {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" && !parsed.username && !parsed.password && !parsed.port ? parsed : null;
  } catch {
    return null;
  }
}

export function isEmbedAllowed(url: string | null | undefined): boolean {
  const parsed = url ? parse(url) : null;
  return parsed !== null && (EMBED_HOSTS as readonly string[]).includes(parsed.hostname);
}

// The address to frame for a link, or null when it opens in its own tab: the link must be flagged
// to show inside the hub and its embed address must be on a trusted host.
export function embedOf(link: Pick<ExternalLink, "embed_url" | "embed_is_public">): string | null {
  return link.embed_is_public && isEmbedAllowed(link.embed_url) ? link.embed_url : null;
}

export interface LinkView {
  url: string;
  provider: LinkProvider;
  // The address that shows this page inside the hub, when its tool offers one.
  embed_url: string | null;
}

// What to save for a link someone pasted: the tool it belongs to and, where the tool has an embed
// address for that kind of page, that address. Null when it is not an https link.
export function viewFromLink(raw: string): LinkView | null {
  const parsed = parse(raw);
  if (!parsed) return null;
  const url = parsed.toString();
  const host = parsed.hostname;
  const path = parsed.pathname;

  if (host === "docs.google.com" && path.startsWith("/spreadsheets/")) {
    // A sheet published to the web frames as it is; any other sheet frames as its read-only preview.
    if (path.startsWith("/spreadsheets/d/e/")) return { url, provider: "google_sheets", embed_url: url };
    const id = /^\/spreadsheets\/d\/([\w-]+)/.exec(path)?.[1];
    const gid = /[#?&]gid=(\d+)/.exec(parsed.search + parsed.hash)?.[1];
    return { url, provider: "google_sheets", embed_url: id ? `https://docs.google.com/spreadsheets/d/${id}/preview${gid ? `#gid=${gid}` : ""}` : null };
  }
  if (host === "airtable.com") {
    if (path.startsWith("/embed/")) return { url, provider: "airtable", embed_url: url };
    const shared = /^\/(?:app\w+\/)?shr\w+/.test(path);
    return { url, provider: "airtable", embed_url: shared ? `https://airtable.com/embed${path}${parsed.search}` : null };
  }
  if (host === "view.monday.com") {
    const embed = path.startsWith("/embed/") ? url : `https://view.monday.com/embed${path}${parsed.search}`;
    return { url, provider: "monday", embed_url: path.length > 1 ? embed : null };
  }
  if (host === "monday.com" || host.endsWith(".monday.com")) return { url, provider: "monday", embed_url: null };
  if (host === "lookerstudio.google.com") {
    if (path.startsWith("/embed/")) return { url, provider: "looker_studio", embed_url: url };
    return { url, provider: "looker_studio", embed_url: path.startsWith("/reporting/") ? `https://lookerstudio.google.com/embed${path}${parsed.search}` : null };
  }
  if (host === "intuit.com" || host.endsWith(".intuit.com")) return { url, provider: "quickbooks", embed_url: null };
  return { url, provider: "other", embed_url: null };
}
