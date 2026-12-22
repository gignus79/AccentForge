import type { DrillFeedbackResponse } from "@accentforge/contracts";
import { useEffect, useState } from "react";
import { Notice, Skeleton } from "../../components/ui";
import { useApi } from "../../lib/apiContext";

/**
 * Claude's coaching arrives after the colors and never blocks them (PRD §4.6).
 * Render with key={attemptId}: a new attempt gets a fresh panel.
 */
export function CoachingPanel({ attemptId }: { attemptId: number }) {
  const api = useApi();
  const [res, setRes] = useState<DrillFeedbackResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .feedback(attemptId)
      .then((r) => !cancelled && setRes(r))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [api, attemptId]);

  if (failed) return <Notice tone="warn">I consigli non sono disponibili in questo momento.</Notice>;
  if (!res) {
    return (
      <div role="status" className="space-y-3">
        <span className="sr-only">Claude sta preparando i consigli…</span>
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-20 w-full" />
      </div>
    );
  }
  if (res.status !== "ok" || !res.feedback) {
    return (
      <Notice tone={res.reason === "no_api_key" ? "info" : "warn"}>
        {res.message ?? "I consigli non sono disponibili in questo momento."}
      </Notice>
    );
  }

  const fb = res.feedback;
  return (
    <div className="space-y-4 text-[0.9375rem] leading-relaxed">
      <p>{fb.summary_it}</p>
      {fb.top_issues.length > 0 && (
        <ul className="space-y-3">
          {fb.top_issues.map((issue) => (
            <li key={`${issue.word}-${issue.expected_ipa}`} className="rounded-control bg-sunken p-3.5">
              <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span lang="en" className="font-display text-base font-semibold">
                  {issue.word}
                </span>
                <span className="font-ipa text-ink-2">
                  atteso /{issue.expected_ipa}/,{" "}
                  {issue.detected_ipa ? `rilevato /${issue.detected_ipa}/` : "non pronunciato"}
                </span>
              </p>
              <p className="mt-1">{issue.tip_it}</p>
            </li>
          ))}
        </ul>
      )}
      <p>
        <span className="font-semibold">Al prossimo tentativo: </span>
        {fb.next_attempt_tip_it}
      </p>
      {res.spend_warning && (
        <Notice tone="warn">Hai quasi raggiunto il limite di spesa mensile per Claude.</Notice>
      )}
    </div>
  );
}
