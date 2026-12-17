// What a report component shows for the figures it was handed: one large number, a chart, or a
// table. Used by a card on the dashboard and by the builder's preview, so both read the same. A
// chart always carries its figures as a table too, read by a screen reader in place of the
// drawing and shown to anyone who asks for it.
import { useState } from "react";
import { formatValue } from "../../lib/reports/component.ts";
import type { ReportData, ReportFormat, TableCell, VizType } from "../../types/database.ts";
import Button from "../ui/Button.tsx";
import { cellTextClass, tableClass, tdClass, thClass } from "../ui/forms.ts";
import ReportChart from "./ReportChart.tsx";

const SHOWN_ROWS = 12;

function DataTable({ caption, headers, rows, format, numericFrom = 0, hidden = false }: { caption: string; headers: string[]; rows: TableCell[][]; format: ReportFormat; numericFrom?: number; hidden?: boolean }) {
  const cell = (value: TableCell, column: number) => (typeof value === "number" ? (column >= numericFrom ? formatValue(value, format) : String(value)) : value === null || value === "" ? "-" : value);
  return (
    <div className={hidden ? "sr-only" : "max-h-72 overflow-auto"}>
      <table className={tableClass}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {headers.map((header, i) => (
              <th key={i} scope="col" className={`${thClass} ${i > 0 ? "text-right" : ""}`}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {headers.map((_, c) => (
                <td key={c} className={`${tdClass} ${cellTextClass} ${c > 0 ? "text-right font-numeric" : ""}`}>
                  {cell(row[c] ?? null, c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ReportView({ title, viz, data, format }: { title: string; viz: VizType; data: ReportData; format: ReportFormat }) {
  const [asTable, setAsTable] = useState(false);
  if (data.kind === "number") {
    return <p className="font-numeric text-[34px] font-medium leading-tight text-heading [overflow-wrap:anywhere]">{formatValue(data.value, format)}</p>;
  }
  if (data.kind === "table") {
    // A table shows a spreadsheet's numbers as plain numbers: its columns need not share a unit.
    const rows = data.rows.slice(0, SHOWN_ROWS * 4);
    return <DataTable caption={title} headers={data.headers} rows={rows} format={viz === "table" && format === "number" ? "number" : format} numericFrom={1} />;
  }
  if (viz !== "bar" && viz !== "line" && viz !== "pie") return null;
  const rows = data.points.map((p) => [p.label, p.value] as TableCell[]);
  return (
    <div>
      {asTable ? null : <ReportChart viz={viz} points={data.points} format={format} />}
      <DataTable caption={title} headers={["Label", "Value"]} rows={rows} format={format} numericFrom={1} hidden={!asTable} />
      <Button variant="link" size="sm" className="mt-2" aria-pressed={asTable} onClick={() => setAsTable((on) => !on)}>
        {asTable ? "Show chart" : "Show as table"}
      </Button>
    </div>
  );
}
