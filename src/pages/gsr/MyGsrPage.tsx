// A person's own Goal Setting Review for the current month, titled My GSR. The review itself is
// ReviewPage's monthly branch, mounted here with the id as a prop rather than reached by URL, so
// the sidebar (and an admin's tabs) stay on My GSR while they work it.
//
// An admin opens the month (the cycle); either side can start the person's review inside it.
// The employee starts theirs to prefill their goals before the meeting (0020 lets them, for
// their own row in an open monthly cycle and nothing else), so the meeting opens on their draft.
// A person an admin omitted from the month has nothing to start, and the page says so (0034).
// Opening is an insert that ignores a duplicate (ensureReview), so starting at the same moment an
// admin runs Start all opens the same review instead of failing.
import { useState } from "react";
import { PencilLine } from "lucide-react";
import Button from "../../components/ui/Button.tsx";
import EmptyState from "../../components/ui/EmptyState.tsx";
import Notice from "../../components/ui/Notice.tsx";
import PageHeader from "../../components/ui/PageHeader.tsx";
import SkeletonRows from "../../components/ui/SkeletonRows.tsx";
import { useHub } from "../../context/HubContext.tsx";
import { useAsync } from "../../hooks/useAsync.ts";
import { ensureReview, listCycleOmissions, listCycles, listEmployeeReviews } from "../../services/gsr.ts";
import { gsrCycleInPlay, omittedCycleIdsFor } from "../../lib/gsr/cycles.ts";
import { errorMessage } from "../../lib/errors.ts";
import { companyToday } from "../../lib/wins.ts";
import MyGsrOnDemand from "../../components/gsr/onDemand/MyGsrOnDemand.tsx";
import MyTabs from "./MyTabs.tsx";
import ReviewPage from "./ReviewPage.tsx";

function MyGsrOnPeriods() {
  const { company, profile } = useHub();
  const companyId = company!.id;
  // The company's date, which the month in play is found by.
  const today = companyToday(company!.time_zone);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");

  const state = useAsync(async () => {
    const [cycles, reviews, omissions] = await Promise.all([listCycles(companyId), listEmployeeReviews(companyId, profile.id), listCycleOmissions(companyId)]);
    // The month to work in: the one covering today, else the latest month still open after its
    // period ended, so a quarter covering today never hides a GSR the person still has to finish.
    const cycle = gsrCycleInPlay(cycles, today);
    const review = cycle ? (reviews.find((r) => r.cycle_id === cycle.id) ?? null) : null;
    const omitted = cycle ? omittedCycleIdsFor(omissions, reviews, profile.id).includes(cycle.id) : false;
    return { cycle, review, omitted };
  }, [companyId, profile.id, today]);

  async function start() {
    const cycle = state.data?.cycle;
    if (!cycle || starting) return;
    setStarting(true);
    setError("");
    try {
      const review = await ensureReview(cycle.id, companyId, profile.id);
      state.setData((prev) => (prev ? { ...prev, review } : prev));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setStarting(false);
    }
  }

  const cycle = state.data?.cycle ?? null;
  const review = state.data?.review ?? null;

  return (
    <>
      <PageHeader title="My GSR" />
      <MyTabs />
      {state.error && !state.data ? <Notice tone="error">{state.error}</Notice> : null}
      {error ? <Notice tone="error" className="mb-4">{error}</Notice> : null}
      {!state.data && !state.error ? (
        <SkeletonRows rows={6} />
      ) : !state.data ? null : !cycle ? (
        <EmptyState eyebrow="Goal Setting Review" title="No month open" body="An admin opens each month's GSR. This month's appears here the moment they do." />
      ) : state.data.omitted ? (
        <EmptyState
          eyebrow={cycle.name}
          title={`You're not part of the ${cycle.name} GSRs`}
          body="An admin has left you out of this month's Goal Setting Review, so nothing is needed from you. Anything you had started is kept as it is."
        />
      ) : !review ? (
        <EmptyState
          eyebrow={cycle.name}
          title="Get ready for your GSR"
          body={`Start your Goal Setting Review for ${cycle.name} to fill in your goals, steps and notes before the meeting. Your manager sees what you add.`}
          action={
            <Button onClick={() => void start()} disabled={starting}>
              <PencilLine size={14} aria-hidden /> Start my GSR
            </Button>
          }
        />
      ) : (
        <ReviewPage reviewId={review.id} embedded />
      )}
    </>
  );
}

// A company on demand has no months: My GSR there is the person's own GSRs (MyGsrOnDemand). A
// company on periods gets the page above, unchanged.
export default function MyGsrPage() {
  const { company } = useHub();
  return company?.gsr_mode === "on_demand" ? <MyGsrOnDemand /> : <MyGsrOnPeriods />;
}
