// KPI tile for dashboards: quiet label, big tabular figure, one line of context. While its figure
// loads (loading), the label stays and the figure and its line are placeholders of their own
// height, so the tile holds its place and nothing moves when the number lands.
import type { ReactNode } from "react";
import Skeleton from "./Skeleton.tsx";

export default function Stat({
  label,
  value,
  hint,
  loading = false,
  className = "",
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  loading?: boolean;
  className?: string;
}) {
  return (
    <div className={`rounded-lg border border-line bg-surface p-4 ${className}`} aria-busy={loading || undefined}>
      <p className="text-[11px] font-medium uppercase tracking-label text-ink-3">{label}</p>
      {loading ? (
        <>
          <Skeleton className="mt-2 h-8 w-16" />
          <Skeleton className="mt-1 h-[18px] w-28" />
        </>
      ) : (
        <>
          <p className="tnum mt-2 text-2xl font-medium text-heading">{value}</p>
          {hint ? <p className="mt-1 text-[12px] text-ink-2">{hint}</p> : null}
        </>
      )}
    </div>
  );
}
