// The GSR line on an impact card once the person's review in the scored cycle is signed off: the
// line item it was signed off with (signedOffGsrLine, lib/gsr/history.ts), never a live tally, since
// the review is the record and nothing done since moves it. Shared by the locked-in months line and
// the GSRs on demand line, which each say what they count in their own words.
import { lineItemPercent } from "../../lib/gsr/scoring.ts";
import type { ReviewCycle, ReviewScore } from "../../types/database.ts";

export default function GsrSignedOffLine({
  cycle,
  label,
  line,
  counted,
  leftOut,
}: {
  cycle: ReviewCycle;
  // The line's name, the company's own words for what it counts.
  label: string;
  // The frozen line item, or null when the review was signed off with the pillar left out.
  line: ReviewScore | null;
  // What the line item counted, such as "2 locked-in months", read back from its target.
  counted: (target: number) => string;
  // Why there was nothing to count, when the pillar sat out.
  leftOut: string;
}) {
  const percent = line?.target ? lineItemPercent({ target: line.target, actual: line.actual ?? 0 }) : null;
  return (
    <div className="mt-4 flex items-baseline justify-between gap-3 border-t border-line pt-3 text-sm">
      <div className="min-w-0">
        <p className="text-ink-2">{label}</p>
        <p className="text-[12px] text-ink-3">
          {line?.target ? `Across ${counted(line.target)}, as signed off with ${cycle.name}.` : `${leftOut} when ${cycle.name} was signed off, so it was left out.`}
        </p>
      </div>
      <span className="tnum text-ink">{percent === null ? "-" : `${percent}%`}</span>
    </div>
  );
}
