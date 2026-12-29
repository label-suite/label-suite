/**
 * The three reads the profile settings page waits for (ui-design.md §資料來源,
 * §畫面狀態 整頁): the caller's profile, the notification preferences and the
 * deployment's sign-in options, and what the page draws from them. A refused
 * read (`403 PERMISSION_DENIED`) only reports to the shared access recheck, a
 * `401` is a failed read (the HTTP boundary has asked for the session); the page draws what its outcome says, never what one error says
 * (profile-permission-narrowing design D7).
 *
 * Neither read refetches on window focus or reconnect, so a permission change
 * shows only on entering, on switching back, or after a refused request.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";

import { classifyRejection } from "@/api/api-error";
import {
  getGetCurrentSessionQueryKey,
  getGetNotificationPreferencesQueryKey,
  useGetAuthOptions,
  useGetNotificationPreferences,
} from "@/api/generated/label-suite";
import { useAccessLoss } from "@/lib/use-access-loss";

import { resolveProfileData, type ProfileDataState } from "./profile-data-state";
import { profileQueryKey, profileQueryOptions } from "./profile-query";

export type { PreferencesState, ProfileDataState } from "./profile-data-state";

/** The page's two tab marks, read by the page and passed in (frontend-agent-rules F1). */
export interface ProfileDataOptions {
  /** The tab was opened by this arrival and has had no final result yet. */
  fresh: boolean;
  /** The tab last stopped on the blocked screen. */
  blocked: boolean;
}

/** Drops nothing when access is reported lost: the page keeps what it drew while it rechecks. */
const clearsNothing = () => false;

/** Reads the profile page's data and folds it into one state. */
export function useProfileData(
  owner: string | undefined,
  { fresh, blocked }: ProfileDataOptions,
): ProfileDataState {
  const queryClient = useQueryClient();
  // Only the value at mount counts: the page itself flips the mark when it draws the blocked screen.
  const [startedBlocked] = useState(blocked);

  const recheck = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
    // A read still in flight would be joined, not repeated; the recheck needs a read of its own.
    await queryClient.cancelQueries({ queryKey: profileQueryKey(owner), exact: true });
    try {
      await queryClient.query({ ...profileQueryOptions(owner), staleTime: 0 });
      return true;
    } catch (error) {
      if (classifyRejection(error) === "denied") return false;
      throw error;
    }
  }, [queryClient, owner]);
  const loss = useAccessLoss({ clears: clearsNothing, recheck, rearm: true });
  const { outcome, report, reset } = loss;

  // The signed-in account changed: read the new account's profile, forget the old recheck.
  useEffect(() => {
    reset();
  }, [owner, reset]);

  const reading = outcome === "idle" || outcome === "allowed";
  // Right after a recheck the profile was just read; reading it again would be a second request.
  const staleTime = outcome === "allowed" && !fresh ? Number.POSITIVE_INFINITY : 0;
  const readOptions = {
    enabled: reading,
    staleTime,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  } as const;
  const profile = useQuery({
    ...profileQueryOptions(owner),
    ...readOptions,
    enabled: reading && Boolean(owner),
  });
  const preferences = useGetNotificationPreferences({ query: readOptions });
  // Shared with the sign-in page's cache: the deployment's switches do not change.
  const options = useGetAuthOptions({ query: { staleTime: Number.POSITIVE_INFINITY } });

  const refused = [profile.error, preferences.error].some(
    (error) => classifyRejection(error) === "denied",
  );
  useEffect(() => {
    if (refused) report();
  }, [refused, report]);

  // Only once access is known gone are the cached reads dropped; the page then draws the outcome.
  useEffect(() => {
    if (outcome !== "denied") return;
    queryClient.removeQueries({ queryKey: profileQueryKey(owner) });
    queryClient.removeQueries({ queryKey: getGetNotificationPreferencesQueryKey() });
  }, [outcome, owner, queryClient]);

  return resolveProfileData({
    outcome,
    report,
    profile,
    preferences,
    optionsPending: options.isPending,
    googleEnabled: options.data?.data.googleEnabled === true,
    fresh,
    startedBlocked,
  });
}
