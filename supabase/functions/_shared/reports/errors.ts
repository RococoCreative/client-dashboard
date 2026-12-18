// Why a component could not be read, as a code and the one fixed line the hub shows for it. A
// source's own words never reach the screen: an adapter throws a ReportError by code, a line a
// sync wrote (SyncError) is matched to a code here, and anything else reads as "did not answer".
// The app shows REPORT_ERROR_TEXT by code, so the function and the screen can never disagree.
import { SyncError } from "../sync/errors.ts";
import { GOOGLE_LINES } from "../sync/googleSheets.ts";
import { QBO_LINES } from "../sync/quickbooks.ts";
import { CONNECTION_CHANGED, NO_SIGN_IN } from "../sync/tokenStore.ts";
import type { ReportErrorCode } from "./types.ts";

export const REPORT_ERROR_TEXT: Record<ReportErrorCode, string> = {
  not_connected: "This source is not connected. Connect it again in Settings.",
  sign_in_expired: "The sign-in for this source has expired or was removed. Connect it again in Settings.",
  not_set_up: "This source is not set up yet. Ask your hub administrator.",
  no_access: "The connected account cannot open that spreadsheet. Check it is shared with that account.",
  spreadsheet_not_found: "That spreadsheet was not found. It may have been deleted or moved.",
  tab_not_found: "That tab was not found in the spreadsheet. It may have been deleted.",
  empty: "Those cells are empty.",
  not_a_number: "Those cells do not hold a number.",
  rate_limited: "The source asked us to slow down. This will refresh in a few minutes.",
  no_answer: "The source did not answer. Try again later.",
  bad_config: "This component's setup is no longer valid. Edit it and choose the data again.",
  metric_missing: "QuickBooks did not report that figure for this period.",
  connection_changed: "The connection changed while this was being read. Refresh to try again.",
  module_off: "Data sources are turned off for this company.",
  board_not_found: "That board was not found. It may have been deleted, or the connected account can no longer see it.",
  column_not_found: "That column is no longer on the board, or no longer holds numbers. Edit this component and choose the column again.",
  no_values: "No item on that board has a value there yet.",
  too_many_rows: "That board has more items than the hub reads at once. Edit this component and narrow it to one group.",
};

export const REPORT_ERROR_CODES = Object.keys(REPORT_ERROR_TEXT) as ReportErrorCode[];

export function isReportErrorCode(value: unknown): value is ReportErrorCode {
  return typeof value === "string" && Object.hasOwn(REPORT_ERROR_TEXT, value);
}

export class ReportError extends Error {
  readonly code: ReportErrorCode;
  constructor(code: ReportErrorCode) {
    super(REPORT_ERROR_TEXT[code]);
    this.name = "ReportError";
    this.code = code;
  }
}

// The lines the sync's own Google and QuickBooks code throws, each read as a code.
const SYNC_LINE_CODES: ReadonlyMap<string, ReportErrorCode> = new Map<string, ReportErrorCode>([
  [NO_SIGN_IN, "sign_in_expired"],
  [CONNECTION_CHANGED, "connection_changed"],
  [GOOGLE_LINES.expired, "sign_in_expired"],
  [GOOGLE_LINES.noRefresh, "sign_in_expired"],
  [GOOGLE_LINES.refused, "no_access"],
  [GOOGLE_LINES.notFound, "spreadsheet_not_found"],
  [GOOGLE_LINES.tabNotFound, "tab_not_found"],
  [GOOGLE_LINES.slowDown, "rate_limited"],
  [GOOGLE_LINES.noAnswer, "no_answer"],
  [GOOGLE_LINES.badId, "bad_config"],
  [QBO_LINES.expired, "sign_in_expired"],
  [QBO_LINES.refusedSignIn, "sign_in_expired"],
  [QBO_LINES.noCompany, "sign_in_expired"],
  [QBO_LINES.notSaved, "sign_in_expired"],
  [QBO_LINES.refusedAccess, "no_access"],
  [QBO_LINES.slowDown, "rate_limited"],
  [QBO_LINES.noAnswer, "no_answer"],
]);

export function reportErrorCode(err: unknown): ReportErrorCode {
  if (err instanceof ReportError) return err.code;
  if (err instanceof SyncError) return SYNC_LINE_CODES.get(err.message) ?? "no_answer";
  return "no_answer";
}
