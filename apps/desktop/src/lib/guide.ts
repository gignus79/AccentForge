// The articulation guide (one card per sound) never changes while the engine runs: it is
// fetched once per engine connection and shared by every component that shows a card.
import type { GuideResponse, PhonemeTip } from "@accentforge/contracts";
import { useEffect, useState } from "react";
import type { Api } from "./api";
import { useApi } from "./apiContext";

const cache = new WeakMap<Api, Promise<GuideResponse>>();

export function loadGuide(api: Api): Promise<GuideResponse> {
  let pending = cache.get(api);
  if (!pending) {
    pending = api.guide();
    cache.set(api, pending);
    pending.catch(() => cache.delete(api)); // a failed load is retried by the next caller
  }
  return pending;
}

/** The guide, or null while it loads (or if the engine cannot give it: the UI works without). */
export function useGuide(): GuideResponse | null {
  const api = useApi();
  const [guide, setGuide] = useState<GuideResponse | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadGuide(api)
      .then((g) => !cancelled && setGuide(g))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [api]);
  return guide;
}

export function tipById(guide: GuideResponse | null, id: string | null | undefined): PhonemeTip | null {
  if (!guide || !id) return null;
  return guide.tips.find((t) => t.id === id) ?? null;
}

/** The card about an expected sound. A phoneme belongs to one card at most. */
export function tipForPhoneme(guide: GuideResponse | null, phoneme: string | null | undefined): PhonemeTip | null {
  if (!guide || !phoneme) return null;
  return guide.tips.find((t) => t.expected.includes(phoneme)) ?? null;
}
