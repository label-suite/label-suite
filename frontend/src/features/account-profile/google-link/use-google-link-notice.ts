/**
 * The one-time sentence at the top of the Google section (spec
 * google-account-link 「在 Google 那一側取消時回到個人設定」「沒有連結的說明只顯示
 * 一次」; ui-design.md §狀態管理). The callback page brings the page back with
 * router state `googleLinkFailed` or `googleLinkUnavailable`. The flag is kept
 * in component state for this arrival (told apart by `location.key`, so
 * StrictMode keeps nothing twice) and the router state is then cleared with a
 * `replace` to the same URL, so leaving and coming back or reloading does not
 * show it again. Starting a link sets or clears the same sentence.
 */
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { isRecord } from "@/lib/type-guards";

/** Which sentence the top of the section shows. */
export type GoogleLinkNotice = "failed" | "unavailable";

/** Reads the callback page's flag out of a router state. */
export function readGoogleLinkNotice(state: unknown): GoogleLinkNotice | null {
  if (!isRecord(state)) return null;
  if (state.googleLinkFailed === true) return "failed";
  if (state.googleLinkUnavailable === true) return "unavailable";
  return null;
}

/** The sentence on show and its setter. */
export interface GoogleLinkNoticeState {
  /** The sentence on show, or null. */
  notice: GoogleLinkNotice | null;
  /** Shows a sentence, or folds it away with null. */
  setNotice: (notice: GoogleLinkNotice | null) => void;
}

/** Keeps the sentence the page arrived with, and lets a start failure set it. */
export function useGoogleLinkNotice(): GoogleLinkNoticeState {
  const location = useLocation();
  const navigate = useNavigate();
  const arriving = readGoogleLinkNotice(location.state);
  const [kept, setKept] = useState<{ key: string; notice: GoogleLinkNotice | null }>({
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
    navigate(
      { pathname: location.pathname, search: location.search, hash: location.hash },
      { replace: true, state: null },
    );
  }, [arriving, kept, location, navigate]);

  return {
    notice: kept.notice,
    setNotice: (notice) => {
      setKept((current) => ({ ...current, notice }));
    },
  };
}
