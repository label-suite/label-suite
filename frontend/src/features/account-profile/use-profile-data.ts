/**
 * The three reads the profile settings page waits for (ui-design.md §資料來源,
 * §畫面狀態 整頁): the caller's profile, the notification preferences and the
 * deployment's sign-in options. The page shows the skeleton until all three
 * have answered, the page-level error when the profile could not be read,
 * and the sections otherwise; a failed preferences read stays inside its own
 * section. A `401` that the HTTP boundary could not recover asks the shared
 * session query again, so the guard takes the page to sign-in.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { isAuthError, traceIdOf } from "@/api/api-error";
import {
  getGetCurrentSessionQueryKey,
  useGetAuthOptions,
  useGetNotificationPreferences,
} from "@/api/generated/label-suite";
import type { NotificationPreferenceItem, ProfileData } from "@/api/generated/label-suite.schemas";

import { profileQueryOptions, shouldRecheckProfileSession } from "./profile-query";

/** What the notification section has to show. */
export type PreferencesState =
  | {
      /** The preferences were read. */
      status: "ready";
      /** One row per configurable event, in the order the backend sent. */
      events: NotificationPreferenceItem[];
    }
  | {
      /** The read failed; the section shows its own retry. */
      status: "error";
      /** Reads the preferences again. */
      retry: () => void;
      /** The failed read's trace id, or null when there is none to show. */
      traceId: string | null;
    }
  | {
      /** A retry is under way. */
      status: "loading";
    };

/** The page's state as one value. */
export type ProfileDataState =
  | {
      /** At least one read has not answered yet. */
      status: "loading";
    }
  | {
      /** The profile could not be read. */
      status: "error";
      /** Reads every failed request again. */
      retry: () => void;
      /**
       * The profile read's trace id, or null. Only the read that put the page
       * into its error state is shown, never the preferences read's too
       * (error-trace-id design D3, T3).
       */
      traceId: string | null;
    }
  | {
      /** The page can draw its sections. */
      status: "ready";
      /** The caller's profile. */
      profile: ProfileData;
      /** The notification section's state. */
      preferences: PreferencesState;
      /** Whether the deployment has Google sign-in, so the Google section shows. */
      googleEnabled: boolean;
    };

/** Reads the profile page's data and folds it into one state. */
export function useProfileData(owner: string | undefined): ProfileDataState {
  const queryClient = useQueryClient();
  const profile = useQuery(profileQueryOptions(owner));
  const preferences = useGetNotificationPreferences();
  // Shared with the sign-in page's cache: the deployment's switches do not change.
  const options = useGetAuthOptions({ query: { staleTime: Number.POSITIVE_INFINITY } });

  const lostSession = shouldRecheckProfileSession(profile.error) || isAuthError(preferences.error);
  useEffect(() => {
    if (lostSession) {
      void queryClient.invalidateQueries({ queryKey: getGetCurrentSessionQueryKey() });
    }
  }, [lostSession, queryClient]);

  if (profile.data === undefined && profile.isError && !profile.isFetching) {
    return {
      status: "error",
      retry: () => {
        void profile.refetch();
        if (preferences.isError) void preferences.refetch();
      },
      traceId: traceIdOf(profile.error),
    };
  }
  // A retry without cached data is pending again, but its first read already settled.
  const preferencesLoadingInitially = preferences.isPending && !preferences.isFetched;
  if (profile.data === undefined || preferencesLoadingInitially || options.isPending) {
    return { status: "loading" };
  }
  return {
    status: "ready",
    profile: profile.data.data,
    preferences: preferencesState(preferences),
    googleEnabled: options.data?.data.googleEnabled === true,
  };
}

/** The part of a preferences query this hook reads. */
interface PreferencesQuery {
  /** The last answer, if any. */
  data: { data: { events: NotificationPreferenceItem[] } } | undefined;
  /** A request is under way. */
  isFetching: boolean;
  /** The last failure, if any. */
  error: unknown;
  /** Asks again. */
  refetch: () => Promise<unknown>;
}

/** Maps the settled preferences query to what the section shows. */
function preferencesState(query: PreferencesQuery): PreferencesState {
  if (query.data !== undefined) {
    return { status: "ready", events: query.data.data.events };
  }
  if (query.isFetching) {
    return { status: "loading" };
  }
  return {
    status: "error",
    retry: () => {
      void query.refetch();
    },
    traceId: traceIdOf(query.error),
  };
}
