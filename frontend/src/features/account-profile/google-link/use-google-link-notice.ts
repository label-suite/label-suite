/**
 * The one-time sentence at the top of the Google section (spec
 * google-account-link 「在 Google 那一側取消時回到個人設定」「沒有連結的說明只顯示
 * 一次」; ui-design.md §狀態管理). The callback page brings the page back with
 * router state `googleLinkFailed` or `googleLinkUnavailable`. The flag is kept
 * in component state for this arrival (told apart by `location.key`, so
 * StrictMode keeps nothing twice) and the router state is then cleared with a
 * `replace` to the same URL, so leaving and coming back or reloading does not
 * show it again. Starting a link sets or clears the same sentence.
 *
 * Changing the linked account (google-account-change ui-design §橫幅規則) adds
 * `googleChangeFailed` and `googleChangeSame`; neither carries a trace id
 * (spec 01-04 §連結 Google 帳號 第 15、16 條), and only one sentence shows at
 * a time.
 */
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";

import { isTraceId } from "@/api/api-error";
import { isRecord } from "@/lib/type-guards";

/** Which sentence the top of the section shows. */
export type GoogleLinkNotice = "failed" | "unavailable" | "changeFailed" | "changeSame";

/** A sentence and, for the generic one, the failed request's trace id. */
export interface CarriedGoogleLinkNotice {
  /** The sentence. */
  notice: GoogleLinkNotice;
  /** The trace id drawn under it, or null when there is none to show. */
  traceId: string | null;
}

/**
 * Reads the callback page's flag out of a router state. A trace id is read
 * only with the generic sentence, because the state can be edited to pair
 * another sentence with one, and only when it passes `isTraceId`
 * (error-trace-id design D5).
 */
export function readGoogleLinkNotice(state: unknown): CarriedGoogleLinkNotice | null {
  if (!isRecord(state)) return null;
  if (state.googleLinkFailed === true) return { notice: "failed", traceId: null };
  if (state.googleChangeFailed === true) return { notice: "changeFailed", traceId: null };
  if (state.googleChangeSame === true) return { notice: "changeSame", traceId: null };
  if (state.googleLinkUnavailable === true) {
    return { notice: "unavailable", traceId: isTraceId(state.traceId) ? state.traceId : null };
  }
  return null;
}

/** The sentence on show and its setter. */
export interface GoogleLinkNoticeState {
  /** The sentence on show, or null. */
  notice: GoogleLinkNotice | null;
  /** The trace id under the generic sentence, or null. */
  traceId: string | null;
  /** Shows a sentence with its trace id, or folds both away with null. */
  setNotice: (notice: CarriedGoogleLinkNotice | null) => void;
}

/** Keeps the sentence the page arrived with, and lets a start failure set it. */
export function useGoogleLinkNotice(): GoogleLinkNoticeState {
  const location = useLocation();
  const navigate = useNavigate();
  const arriving = readGoogleLinkNotice(location.state);
  const [kept, setKept] = useState<{ key: string; notice: CarriedGoogleLinkNotice | null }>({
    key: "",
    notice: null,
  });
  const clearedKey = useRef<string | null>(null);

  // During render and idempotent: StrictMode's second render keeps nothing new.
  if (arriving !== null && kept.key !== location.key) {
    setKept({ key: location.key, notice: arriving });
  }

  useEffect(() => {
    if (arriving === null || kept.key !== location.key || clearedKey.current === location.key) {
      return;
    }
    clearedKey.current = location.key;
    void navigate(
      { pathname: location.pathname, search: location.search, hash: location.hash },
      { replace: true, state: null },
    );
  }, [arriving, kept, location, navigate]);

  return {
    notice: kept.notice?.notice ?? null,
    traceId: kept.notice?.traceId ?? null,
    setNotice: (notice) => {
      setKept((current) => ({ ...current, notice }));
    },
  };
}
