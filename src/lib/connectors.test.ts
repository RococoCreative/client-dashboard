// Pins the connector registry and the one rule that turns a company's connection row, modules and
// Rococo's keys into what a catalog card shows, so no page re-derives a card's state.
import { describe, expect, it } from "vitest";
import { PROVIDER_KEYS } from "../../supabase/functions/_shared/providers.ts";
import type { CompanyConnection } from "../types/database.ts";
import {
  CARD_STATE_ORDER, CONNECTORS, CONNECTOR_GROUPS, cardView, confirmConnectLine, parseConnectorSetup, stillListedLine, summaryCounts,
  type CardInputs, type Connector,
} from "./connectors.ts";

function byKey(key: string): Connector {
  const c = CONNECTORS.find((x) => x.key === key);
  if (!c) throw new Error(`no connector ${key}`);
  return c;
}

function rowOf(provider: CompanyConnection["provider"], status: CompanyConnection["status"]): CompanyConnection {
  return {
    id: "c1", company_id: "co1", provider, status, external_account_name: null,
    scopes: null, connected_by: null, connected_at: null, last_synced_at: null, last_error: null,
    settings: {}, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  };
}

const sheets = byKey("google_sheets");
const qbo = byKey("quickbooks");
const monday = byKey("monday");
const on = () => true;
const off = () => false;
const inputs = (over: Partial<CardInputs>): CardInputs => ({ row: null, hasModule: on, keysIn: true, linkCount: 0, ...over });

describe("CONNECTORS", () => {
  it("has twelve connectors with unique keys in the four groups", () => {
    expect(CONNECTORS).toHaveLength(12);
    expect(new Set(CONNECTORS.map((c) => c.key)).size).toBe(12);
    expect(CONNECTOR_GROUPS.map((g) => g.key)).toEqual(["financials", "production", "marketing_sales", "productivity"]);
    for (const c of CONNECTORS) expect(CONNECTOR_GROUPS.map((g) => g.key)).toContain(c.group);
  });
  it("lists exactly the live providers PROVIDER_KEYS names", () => {
    expect(CONNECTORS.filter((c) => c.availability === "live").map((c) => c.provider).sort()).toEqual([...PROVIDER_KEYS].sort());
  });
  it("gives every live entry its secret names", () => {
    expect(qbo.secretNames).toEqual(["QBO_CLIENT_ID", "QBO_CLIENT_SECRET"]);
    expect(sheets.secretNames).toEqual(["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]);
    expect(byKey("gohighlevel").secretNames).toEqual(["GHL_CLIENT_ID", "GHL_CLIENT_SECRET"]);
  });
  it("has no em dashes in copy", () => {
    for (const c of CONNECTORS) expect([c.name, c.description, ...(c.feeds ?? [])].join(" ")).not.toContain("—");
  });
});

describe("cardView, live tool", () => {
  it("reads Connected when the row is connected, even with the module off and keys missing", () =>
    expect(cardView(sheets, { row: rowOf("google_sheets", "connected"), hasModule: off, keysIn: false, linkCount: 0 }))
      .toEqual({ state: "connected", action: "manage", blocked: null }));
  it("reads Needs attention with Reconnect when the row is in error and keys are in", () =>
    expect(cardView(qbo, inputs({ row: rowOf("quickbooks", "error") })))
      .toEqual({ state: "needs_attention", action: "reconnect", blocked: null }));
  it("reads Needs attention with no Reconnect and 'Your hub administrator is setting this up.' when keys are missing", () =>
    expect(cardView(qbo, inputs({ row: rowOf("quickbooks", "error"), keysIn: false })))
      .toEqual({ state: "needs_attention", action: null, blocked: "Your hub administrator is setting this up." }));
  it("reads Needs attention with 'Needs Data sources, which your hub administrator turns on.' when its module is off", () =>
    expect(cardView(sheets, inputs({ row: rowOf("google_sheets", "error"), hasModule: off })))
      .toEqual({ state: "needs_attention", action: null, blocked: "Needs Data sources, which your hub administrator turns on." }));
  it("reads Not connected with Connect when keys are in and there is no row or a not_connected row", () => {
    const want = { state: "not_connected", action: "connect", blocked: null };
    expect(cardView(qbo, inputs({}))).toEqual(want);
    expect(cardView(qbo, inputs({ row: rowOf("quickbooks", "not_connected") }))).toEqual(want);
  });
  it("reads Not available yet with no action when keys are missing", () =>
    expect(cardView(qbo, inputs({ keysIn: false })))
      .toEqual({ state: "not_available", action: null, blocked: "Your hub administrator is setting this up." }));
  it("treats unknown key status (null) as keys in", () =>
    expect(cardView(qbo, inputs({ keysIn: null }))).toEqual({ state: "not_connected", action: "connect", blocked: null }));
  it("reads Not on for this company when its module is off and there is no live row", () =>
    expect(cardView(sheets, inputs({ hasModule: off })))
      .toEqual({ state: "not_on", action: null, blocked: "Needs Data sources, which your hub administrator turns on." }));
});

describe("cardView, links tool", () => {
  it("reads Linked with Manage links when the module is on and there is at least one link", () =>
    expect(cardView(monday, inputs({ linkCount: 2 }))).toEqual({ state: "linked", action: "manage_links", blocked: null }));
  it("reads Not set up with Add a board link when the module is on and there are no links", () =>
    expect(cardView(monday, inputs({}))).toEqual({ state: "not_set_up", action: "add_link", blocked: null }));
  it("reads Not on for this company when external_links is off", () =>
    expect(cardView(monday, inputs({ hasModule: off, linkCount: 3 })))
      .toEqual({ state: "not_on", action: null, blocked: "Needs External links, which your hub administrator turns on." }));
});

describe("cardView, coming", () => {
  it("reads Coming next for JobTread and Coming soon for Asana, both with Ask", () => {
    expect(cardView(byKey("jobtread"), inputs({}))).toEqual({ state: "coming_next", action: "ask", blocked: null });
    expect(cardView(byKey("asana"), inputs({}))).toEqual({ state: "coming_soon", action: "ask", blocked: null });
  });
});

describe("summaryCounts and order", () => {
  it("counts connected and linked as connected, needs attention, and not connected as available", () => {
    const v = (state: Parameters<typeof summaryCounts>[0][number]["state"]) => ({ state, action: null, blocked: null });
    expect(summaryCounts([v("connected"), v("linked"), v("needs_attention"), v("not_connected"), v("not_connected"), v("coming_soon")]))
      .toEqual({ connected: 2, attention: 1, available: 2 });
  });
  it("orders states as the spec does", () => {
    expect(CARD_STATE_ORDER.needs_attention).toBe(0);
    expect(CARD_STATE_ORDER.coming_soon).toBe(8);
  });
});

describe("parseConnectorSetup", () => {
  const keys = { quickbooks: true, gohighlevel: false, google_sheets: true, monday: true };
  const secrets = { CONNECTIONS_STATE_SECRET: true, TOKEN_ENCRYPTION_KEY: true };

  it("accepts a full answer and lists nothing missing when every flow secret is in", () =>
    expect(parseConnectorSetup({ keys, secrets })).toEqual({ keys, missingSecrets: [] }));
  it("lists TOKEN_ENCRYPTION_KEY when that one is false", () =>
    expect(parseConnectorSetup({ keys, secrets: { ...secrets, TOKEN_ENCRYPTION_KEY: false } })?.missingSecrets).toEqual(["TOKEN_ENCRYPTION_KEY"]));
  it("lists every missing secret in FLOW_SECRETS order", () =>
    expect(parseConnectorSetup({ keys, secrets: { TOKEN_ENCRYPTION_KEY: false, CONNECTIONS_STATE_SECRET: false } })?.missingSecrets)
      .toEqual(["CONNECTIONS_STATE_SECRET", "TOKEN_ENCRYPTION_KEY"]));
  // A bad previous key reads TOKEN_ENCRYPTION_KEY false too; the line must name the one at fault.
  it("names TOKEN_ENCRYPTION_KEY_PREVIOUS in place of the current key when the previous key is the fault", () =>
    expect(parseConnectorSetup({ keys, secrets: { ...secrets, TOKEN_ENCRYPTION_KEY: false, TOKEN_ENCRYPTION_KEY_PREVIOUS: false } })?.missingSecrets)
      .toEqual(["TOKEN_ENCRYPTION_KEY_PREVIOUS"]));
  it("returns null with secrets absent, with a provider missing, or with a non-boolean", () => {
    expect(parseConnectorSetup({ keys })).toBeNull();
    expect(parseConnectorSetup({ keys: { quickbooks: true, gohighlevel: true }, secrets })).toBeNull();
    expect(parseConnectorSetup({ keys: { ...keys, quickbooks: "yes" }, secrets })).toBeNull();
    expect(parseConnectorSetup({ keys, secrets: { ...secrets, TOKEN_ENCRYPTION_KEY: 1 } })).toBeNull();
    expect(parseConnectorSetup({ keys, secrets: { CONNECTIONS_STATE_SECRET: true } })).toBeNull();
    expect(parseConnectorSetup({ keys, secrets: { ...secrets, TOKEN_ENCRYPTION_KEY_PREVIOUS: "no" } })).toBeNull();
    expect(parseConnectorSetup({ keys, secrets: [true, true] })).toBeNull();
    expect(parseConnectorSetup(null)).toBeNull();
  });
});

describe("the confirm and still-listed lines", () => {
  it("names the tool, the account and the company when the tool gave the account's name", () =>
    expect(confirmConnectLine("QuickBooks Online", "Sample Books LLC", "Kingdom Custom Construction"))
      .toBe("Connect QuickBooks Online account Sample Books LLC to Kingdom Custom Construction?"));
  it("says the tool gave no name and asks for a recent approval when it did not", () =>
    expect(confirmConnectLine("GoHighLevel", null, "Kingdom Custom Construction"))
      .toBe("Connect GoHighLevel to Kingdom Custom Construction? GoHighLevel did not give this account's name. Only continue if you just approved access in GoHighLevel."));
  it("says the tool may still list Company Hub", () =>
    expect(stillListedLine("GoHighLevel")).toBe("GoHighLevel may still list Company Hub; remove it there too."));
  it("has no em dashes", () => {
    for (const line of [confirmConnectLine("T", "A", "C"), confirmConnectLine("T", null, "C"), stillListedLine("T")]) expect(line).not.toContain("\u2014");
  });
});
