// Pins how links are grouped for reading: the fixed category order, General first, each sorted by
// the order an admin set and then by label, with empty categories left out. Also pins which
// outside pages may be framed: the trusted hosts, what a pasted link turns into for each tool, and
// that the app's list, the frame policy it is served with and the database check name the same hosts.
import { describe, expect, it } from "vitest";
import type { ExternalLink, LinkNavGroup } from "../types/database.ts";
import { EMBED_HOSTS, LINK_GROUP_LABELS, embedOf, groupLinks, isEmbedAllowed, viewFromLink } from "./links.ts";

function link(id: string, nav_group: LinkNavGroup, sort_order: number, label = id): ExternalLink {
  return {
    id, company_id: "co-1", nav_group, label, destination_note: null, url: `https://example.com/${id}`, provider: "other",
    embed_url: null, embed_is_public: false, audience: "everyone", sort_order, created_by: null, updated_by: null,
    created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  };
}

describe("groupLinks", () => {
  it("orders categories General, Sales & Finance, Production, People and drops empty ones", () => {
    const groups = groupLinks([link("a", "production", 1), link("b", "home", 2), link("c", "people_hr", 1)]);
    expect(groups.map((g) => LINK_GROUP_LABELS[g.group])).toEqual(["General", "Production", "People"]);
  });

  it("sorts within a category by order, then label", () => {
    const groups = groupLinks([link("x", "home", 2, "Zeta"), link("y", "home", 1, "Beta"), link("z", "home", 1, "Alpha")]);
    expect(groups[0].links.map((l) => l.label)).toEqual(["Alpha", "Beta", "Zeta"]);
  });

  it("is empty with no links", () => {
    expect(groupLinks([])).toEqual([]);
  });
});

describe("embedding", () => {
  it("allows only https pages on a trusted host", () => {
    for (const host of EMBED_HOSTS) expect(isEmbedAllowed(`https://${host}/sample`), host).toBe(true);
    for (const bad of [
      null, "", "not a link", "http://docs.google.com/spreadsheets/d/sample/preview", "https://example.com/embed/sample",
      "https://docs.google.com.example.com/sample", "https://evil-airtable.com/embed/sample", "https://sub.airtable.com/embed/sample",
      "https://view.monday.com@example.com/embed/sample", "https://view.monday.com:8443/embed/sample", "javascript:alert(1)",
    ]) {
      expect(isEmbedAllowed(bad), String(bad)).toBe(false);
    }
  });

  it("frames a link only when it is flagged and its embed address is trusted", () => {
    expect(embedOf({ embed_is_public: true, embed_url: "https://view.monday.com/embed/sample" })).toBe("https://view.monday.com/embed/sample");
    expect(embedOf({ embed_is_public: false, embed_url: "https://view.monday.com/embed/sample" })).toBeNull();
    expect(embedOf({ embed_is_public: true, embed_url: "https://example.com/embed/sample" })).toBeNull();
    expect(embedOf({ embed_is_public: true, embed_url: null })).toBeNull();
  });

  it("turns a pasted link into its tool and embed address", () => {
    const cases: Array<[string, string, string | null]> = [
      ["https://docs.google.com/spreadsheets/d/sample-id_01/edit#gid=42", "google_sheets", "https://docs.google.com/spreadsheets/d/sample-id_01/preview#gid=42"],
      ["https://docs.google.com/spreadsheets/d/sample-id_01/edit?usp=sharing", "google_sheets", "https://docs.google.com/spreadsheets/d/sample-id_01/preview"],
      ["https://docs.google.com/spreadsheets/d/e/2PACX-sample/pubhtml?gid=0&single=true", "google_sheets", "https://docs.google.com/spreadsheets/d/e/2PACX-sample/pubhtml?gid=0&single=true"],
      ["https://airtable.com/appSample01/shrSample02", "airtable", "https://airtable.com/embed/appSample01/shrSample02"],
      ["https://airtable.com/embed/appSample01/shrSample02", "airtable", "https://airtable.com/embed/appSample01/shrSample02"],
      ["https://airtable.com/appSample01/tblSample03/viwSample04", "airtable", null],
      ["https://view.monday.com/1234567-abcdef0123", "monday", "https://view.monday.com/embed/1234567-abcdef0123"],
      ["https://view.monday.com/embed/1234567-abcdef0123", "monday", "https://view.monday.com/embed/1234567-abcdef0123"],
      ["https://sample.monday.com/boards/1234567", "monday", null],
      ["https://lookerstudio.google.com/reporting/sample-report/page/p1", "looker_studio", "https://lookerstudio.google.com/embed/reporting/sample-report/page/p1"],
      ["https://lookerstudio.google.com/s/sample-short", "looker_studio", null],
      ["https://qbo.intuit.com/app/reportv2?token=SAMPLE", "quickbooks", null],
      ["https://example.com/reports/sample", "other", null],
    ];
    for (const [pasted, provider, embed] of cases) {
      const view = viewFromLink(pasted);
      expect(view?.provider, pasted).toBe(provider);
      expect(view?.embed_url ?? null, pasted).toBe(embed);
      if (view?.embed_url) expect(isEmbedAllowed(view.embed_url), pasted).toBe(true);
    }
    expect(viewFromLink("http://example.com/sample")).toBeNull();
    expect(viewFromLink("docs.google.com/spreadsheets/d/sample")).toBeNull();
    expect(viewFromLink("  https://example.com/sample  ")?.url).toBe("https://example.com/sample");
  });

  it("names the same hosts in the frame policy and the database check", async () => {
    // A non-literal specifier keeps node:fs out of the app's type check, which has no Node types.
    const fsModule = "node:fs";
    const { readFileSync } = (await import(/* @vite-ignore */ fsModule)) as { readFileSync(path: URL, encoding: "utf8"): string };
    const here = import.meta.url;
    const vercel = JSON.parse(readFileSync(new URL("../../vercel.json", here), "utf8")) as { headers: Array<{ headers: Array<{ key: string; value: string }> }> };
    const csp = vercel.headers.flatMap((rule) => rule.headers).find((h) => h.key === "Content-Security-Policy")!.value;
    const frameSrc = csp.split(";").map((part) => part.trim()).find((part) => part.startsWith("frame-src "))!;
    expect(frameSrc.split(" ").slice(1).sort()).toEqual(EMBED_HOSTS.map((host) => `https://${host}`).sort());
    expect(csp).toContain("frame-ancestors 'none'");

    const migration = readFileSync(new URL("../../supabase/migrations/0057_link_views.sql", here), "utf8");
    const pattern = /embed_url ~ '\^https:\/\/\(([^)]+)\)\/'/.exec(migration)![1];
    expect(pattern.split("|").map((host) => host.replaceAll("\\.", ".")).sort()).toEqual([...EMBED_HOSTS].sort());
  });
});
