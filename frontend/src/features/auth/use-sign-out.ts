/**
 * Signs this browser out (spec 01-05 §從這一台登出; sidebar-nav design D11).
 * Whatever the answer, the cached session and every other cached query are
 * dropped and the guard sends the page to sign-in, replacing the history
 * entry: the screen does not tell apart whether the server-side session ended
 * (第 4 條). Every sign-out button in the shell shares one hook instance
 * through the composition layer, so they share one progress state.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef } from "react";

import { useDeleteCurrentSession } from "@/api/generated/label-suite";
import { leaveSession } from "@/api/session-watch";

import { markSignedOut } from "./session-query";

/** What a sign-out button needs. */
export interface SignOut {
  /** Starts signing out; a second call before the first settles does nothing. */
  signOut: () => void;
  /** The request is in flight. */
  signingOut: boolean;
}

/** Sign-out for this browser: one request per press, signed out whatever happens. */
export function useSignOut(): SignOut {
  const queryClient = useQueryClient();
  const { mutate, isPending } = useDeleteCurrentSession();
  // isPending only changes on the next render; the ref stops a second press in the same tick.
  const sent = useRef(false);

  const signOut = useCallback(() => {
    if (sent.current) {
      return;
    }
    sent.current = true;
    // From here on a refusal is no news: the sign-in page explains nothing to who left.
    leaveSession();
    mutate(undefined, {
      onSettled: () => {
        markSignedOut(queryClient);
      },
    });
  }, [mutate, queryClient]);

  return { signOut, signingOut: isPending };
}

/**
 * Forgets this browser's session without asking the backend, for when the
 * backend has already cleared the cookies (user-management design D6: an
 * admin who changed their own Email or disabled themselves). Every cached
 * query is dropped and the guard sends the page to sign-in, replacing the
 * history entry, with no sentence.
 */
export function useForgetSession(): () => void {
  const queryClient = useQueryClient();
  return useCallback(() => {
    markSignedOut(queryClient);
  }, [queryClient]);
}
