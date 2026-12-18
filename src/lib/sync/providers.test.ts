// Proves the one list of provider keys agrees with the database's provider check (last written by
// 0058) and with the labels the app shows, and that the report sources agree with theirs, so a
// provider added in one place and not the others fails here.
import { describe, expect, it } from "vitest";
import { PROVIDER_KEYS } from "../../../supabase/functions/_shared/providers.ts";
import { REPORT_PROVIDERS } from "../../../supabase/functions/_shared/reports/types.ts";
import { REPORT_PROVIDER_LABELS } from "../reports/component.ts";
import { CONNECTION_PROVIDER_LABELS, keysOf } from "../../types/database.ts";

// The providers a check constraint allows, as the newest migration that writes it leaves it.
async function allowedBy(constraint: string): Promise<string[]> {
  // A non-literal specifier keeps node:fs out of the app's type check, which has no Node types.
  const fsModule = "node:fs";
  const { readFileSync } = (await import(/* @vite-ignore */ fsModule)) as { readFileSync(path: URL, encoding: "utf8"): string };
  // Through a variable: Vite rewrites a literal new URL(path, import.meta.url) into an asset URL.
  const here = import.meta.url;
  const sql = readFileSync(new URL("../../../supabase/migrations/0058_monday_connection.sql", here), "utf8");
  const match = new RegExp(`add constraint ${constraint}\\s+check\\s*\\(\\s*provider\\s+in\\s*\\(([^)]*)\\)`, "i").exec(sql);
  expect(match).not.toBeNull();
  return [...match![1].matchAll(/'([^']*)'/g)].map((m) => m[1]);
}

describe("PROVIDER_KEYS", () => {
  it("matches the company_connections provider check in 0058", async () => {
    const allowed = await allowedBy("company_connections_provider_check");
    expect(new Set(allowed)).toEqual(new Set(PROVIDER_KEYS));
    expect(allowed).toHaveLength(PROVIDER_KEYS.length);
  });

  it("the report sources match the report_components provider check in 0058, and each has a label", async () => {
    const allowed = await allowedBy("report_components_provider_check");
    expect([...allowed].sort()).toEqual([...REPORT_PROVIDERS].sort());
    expect(Object.keys(REPORT_PROVIDER_LABELS).sort()).toEqual([...REPORT_PROVIDERS].sort());
    // A report source is always a connection a company can make.
    for (const provider of REPORT_PROVIDERS) expect(PROVIDER_KEYS).toContain(provider);
  });

  it("matches the connection provider labels", () => {
    expect([...PROVIDER_KEYS].sort()).toEqual(keysOf(CONNECTION_PROVIDER_LABELS).sort());
  });
});
