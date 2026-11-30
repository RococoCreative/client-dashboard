// Where a person's monthly GSRs stand inside the scored review in play, for a company that scores
// them: the months an admin has locked in, averaged, which is the figure that review signs off. A
// month that is not locked yet is never applied. Once that review is signed off, the line item it
// was signed off with, not a live tally. Sits on the impact score cards (the dashboard and the
// person page) under the ratings, without changing the ratings' number, so the one card says both
// what is rated and what the months are adding up to.
import GsrSignedOffLine from "./GsrSignedOffLine.tsx";
import { pluralize } from "../../lib/format.ts";
import { lockedMonthsIn, type GsrMonthsFigure } from "../../lib/gsr/goals.ts";
import { lineItemPercent } from "../../lib/gsr/scoring.ts";
import type { ReviewCycle, ReviewScore } from "../../types/database.ts";

export default function GsrQuarterLine({
  cycle,
  figure,
  signedOff,
}: {
  cycle: ReviewCycle;
  figure: GsrMonthsFigure<ReviewCycle>;
  // The person's review in this cycle, once complete: its GSR line item, or null if none was
  // written. Undefined while it is open, when the months read live.
  signedOff?: ReviewScore | null;
}) {
  const label = `Monthly GSRs, ${cycle.name}`;
  if (signedOff !== undefined) {
    return <GsrSignedOffLine cycle={cycle} label={label} line={signedOff} counted={(target) => pluralize(lockedMonthsIn(target), "locked-in month")} leftOut="No month was locked in" />;
  }
  const locked = figure.months.filter((m) => m.locked !== null).length;
  // The months' figure is the one line item the review signs off, so it reads the way that
  // line item scores.
  const percent = lineItemPercent(figure);
  return (
    <div className="mt-4 flex items-baseline justify-between gap-3 border-t border-line pt-3 text-sm">
      <div className="min-w-0">
        <p className="text-ink-2">{label}</p>
        <p className="text-[12px] text-ink-3">
          {locked === 0 ? "Counts once a month is locked in." : `${pluralize(locked, "month")} locked in so far; written into the review when it is signed off.`}
        </p>
      </div>
      <span className="tnum text-ink">{percent === null ? "-" : `${percent}%`}</span>
    </div>
  );
}
