import type { DrillFeedbackResponse } from "@accentforge/contracts";
import { useEffect, useState } from "react";
import { Notice, Spinner } from "../../components/ui";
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

  if (failed) return <Notice tone="warn">Coaching non disponibile in questo momento.</Notice>;
  if (!res) return <Spinner label="Claude sta preparando il coaching…" />;
  if (res.status !== "ok" || !res.feedback) {
    return <Notice tone={res.reason === "no_api_key" ? "info" : "warn"}>{res.message}</Notice>;
  }

  const fb = res.feedback;
  return (
    <div className="space-y-4">
      <p className="text-[15px]">{fb.summary_it}</p>
      {fb.top_issues.length > 0 && (
        <ul className="space-y-3">
          {fb.top_issues.map((i) => (
            <li key={`${i.word}-${i.expected_ipa}`} className="rounded-xl bg-stone-50 p-3 ring-1 ring-stone-200">
              <div className="text-sm">
                <span className="font-medium">{i.word}</span>
                <span className="ml-2 font-mono text-stone-600">
                  /{i.expected_ipa}/ {i.detected_ipa ? `→ /${i.detected_ipa}/` : "→ mancante"}
                </span>
              </div>
              <p className="mt-1 text-[15px]">{i.tip_it}</p>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[15px]">
        <span className="font-medium">Prossimo tentativo: </span>
        {fb.next_attempt_tip_it}
      </p>
      {res.spend_warning && (
        <Notice tone="warn">Hai quasi raggiunto il limite di spesa mensile per Claude.</Notice>
      )}
    </div>
  );
}
