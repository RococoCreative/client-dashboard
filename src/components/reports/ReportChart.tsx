// The three charts a report component can draw: bars, a line, and a pie. Every color is a theme
// token read through its CSS variable, so a chart wears the tenant's own accent and nothing here
// names a palette. One series only, so there is no legend to read on a bar or a line; a pie's
// parts are one hue stepped lighter by rank, each named with its value in the list beside it, so
// which part is which never rests on color. The same figures are always in a table beside the
// chart for anyone who cannot see it (ReportView).
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatValue, pieSlices } from "../../lib/reports/component.ts";
import type { ReportFormat, SeriesPoint } from "../../types/database.ts";

const ACCENT = "var(--color-accent)";
const SURFACE = "var(--color-surface)";
const AXIS = { fontSize: 11, fill: "var(--color-ink-3)" } as const;
// A pie's parts, largest first: the accent, then the accent let down toward the surface.
const SHARES = [100, 80, 62, 46, 34, 24];
const sliceFill = (index: number) => `color-mix(in oklab, ${ACCENT} ${SHARES[Math.min(index, SHARES.length - 1)]}%, ${SURFACE})`;

const compactNumber = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const tick = (format: ReportFormat) => (value: number) => (format === "number" ? compactNumber.format(value) : formatValue(value, format, true));

function ChartTooltip({ active, payload, label, format }: { active?: boolean; payload?: ReadonlyArray<{ value?: unknown; name?: unknown }>; label?: unknown; format: ReportFormat }) {
  const first = payload?.[0];
  if (!active || !first) return null;
  const value = typeof first.value === "number" ? first.value : null;
  return (
    <div className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-[12.5px] shadow-sm">
      <p className="text-ink-3">{String(label ?? first.name ?? "")}</p>
      <p className="font-numeric font-medium text-ink">{formatValue(value, format)}</p>
    </div>
  );
}

function PieParts({ points, format }: { points: SeriesPoint[]; format: ReportFormat }) {
  const slices = pieSlices(points);
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  if (slices.length === 0) return <p className="text-[13px] text-ink-2">A pie needs at least one value above zero.</p>;
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
      <div className="h-40 w-40 shrink-0" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={slices} dataKey="value" nameKey="label" innerRadius="52%" outerRadius="100%" startAngle={90} endAngle={-270} stroke={SURFACE} strokeWidth={2} isAnimationActive={false}>
              {slices.map((slice, index) => (
                <Cell key={slice.label} fill={sliceFill(index)} />
              ))}
            </Pie>
            <Tooltip content={<ChartTooltip format={format} />} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="min-w-0 flex-1 space-y-1.5 self-stretch">
        {slices.map((slice, index) => (
          <li key={slice.label} className="flex items-baseline gap-2 text-[13px]">
            <span className="h-2.5 w-2.5 shrink-0 translate-y-px rounded-sm" style={{ background: sliceFill(index) }} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-ink-2">{slice.label}</span>
            <span className="font-numeric text-ink">{formatValue(slice.value, format)}</span>
            <span className="w-10 text-right font-numeric text-ink-3">{total > 0 ? `${Math.round((slice.value / total) * 100)}%` : "-"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function ReportChart({ viz, points, format }: { viz: "bar" | "line" | "pie"; points: SeriesPoint[]; format: ReportFormat }) {
  if (viz === "pie") return <PieParts points={points} format={format} />;
  const margin = { top: 8, right: 8, bottom: 0, left: 0 };
  const axes = (
    <>
      <CartesianGrid vertical={false} stroke="var(--color-line)" />
      <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--color-line-strong)" }} interval="preserveStartEnd" minTickGap={12} />
      <YAxis tick={AXIS} tickLine={false} axisLine={false} width={52} tickFormatter={tick(format)} />
      <Tooltip content={<ChartTooltip format={format} />} cursor={viz === "bar" ? { fill: "var(--color-surface-2)" } : { stroke: "var(--color-line-strong)" }} />
    </>
  );
  return (
    <div className="h-52 w-full" aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        {viz === "bar" ? (
          <BarChart data={points} margin={margin} barCategoryGap="28%">
            {axes}
            <Bar dataKey="value" fill={ACCENT} radius={[4, 4, 0, 0]} maxBarSize={32} isAnimationActive={false} />
          </BarChart>
        ) : (
          <LineChart data={points} margin={margin}>
            {axes}
            <Line dataKey="value" type="linear" stroke={ACCENT} strokeWidth={2} dot={{ r: 3, fill: ACCENT, stroke: SURFACE, strokeWidth: 2 }} activeDot={{ r: 5, fill: ACCENT, stroke: SURFACE, strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
