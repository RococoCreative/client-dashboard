// Google Sheets as a report source, read-only: a component's cells are read from the tab it names
// by id and shaped into a number, a series or a table. It goes through the sync's own Google code
// (the token kept fresh through the token store, two GETs), so there is one place the hub talks
// to Google. fetch is injected there, so this is unit-tested without the network.
import { readTabRanges, type GoogleDeps } from "../sync/googleSheets.ts";
import { cellCount, parseRange } from "./a1.ts";
import { cleanSheetsRef } from "./config.ts";
import { ReportError } from "./errors.ts";
import { numberFromCells, seriesFromCells, tableFromCells } from "./shape.ts";
import type { ReportAdapter } from "./types.ts";

export function createSheetsReportAdapter(deps: GoogleDeps): ReportAdapter {
  return {
    provider: "google_sheets",
    async read(ref, viz, { connection }) {
      const clean = cleanSheetsRef(ref, viz);
      if (!clean) throw new ReportError("bad_config");
      const ranges = clean.labels_range ? [clean.values_range, clean.labels_range] : [clean.values_range];
      const { values } = await readTabRanges(deps, connection, clean.spreadsheet_id, clean.sheet_gid, ranges);
      if (viz === "number") return numberFromCells(values[0]);
      if (viz === "table") return tableFromCells(values[0]);
      return seriesFromCells(clean.labels_range ? values[1] : null, values[0], cellCount(parseRange(clean.values_range)!));
    },
  };
}
