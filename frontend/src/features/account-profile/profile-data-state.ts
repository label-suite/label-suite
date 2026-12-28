/**
 * What the profile settings page draws, folded from its three reads and the
 * access recheck (profile-permission-narrowing design D7; ui-design.md §畫面
 * 狀態 個人設定頁). Pure: the hook gathers the inputs, this decides.
 */
import { classifyRejection, traceIdOf } from "@/api/api-error";
import type { NotificationPreferenceItem, ProfileData } from "@/api/generated/label-suite.schemas";
import type { AccessOutcome } from "@/lib/use-access-loss";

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
      /**
       * The recheck says the viewing cell is closed, or the tab last stopped on
       * the blocked screen and is reading again. The page decides between the
       * blocked screen and leaving, by whether the tab is newly opened.
       */
      status: "denied";
    }
  | {
      /** The profile could not be read. */
      status: "error";
      /** Tries again: a plain read for an ordinary failure, the recheck for a failed recheck. */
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
      /** Whether the editing cell is open; false locks the four sections. */
      canEdit: boolean;
      /** The notification section's state. */
      preferences: PreferencesState;
      /** Whether the deployment has Google sign-in, so the Google section shows. */
      googleEnabled: boolean;
      /** Reports that a write was refused, so the page rechecks its access. */
      reportAccessLoss: () => void;
    };

/** The part of a query this module reads. */
export interface ReadView<Data> {
  /** The last answer, if any (kept while a later read fails). */
  data: Data | undefined;
  /** The last read failed. */
  isError: boolean;
  /** The last failure, if any. */
  error: unknown;
  /** A request is under way. */
  isFetching: boolean;
  /** No answer yet. */
  isPending: boolean;
  /** A request has settled since this page mounted. */
  isFetchedAfterMount: boolean;
  /** Asks again. */
  refetch: () => Promise<unknown>;
}

/** What {@link resolveProfileData} decides from. */
export interface ProfileDataInputs {
  /** The access recheck's outcome. */
  outcome: AccessOutcome;
  /** Asks the recheck again; the retry of a failed recheck. */
  report: () => void;
  /** The profile read. */
  profile: ReadView<{ data: ProfileData }>;
  /** The notification preferences read. */
  preferences: ReadView<{ data: { events: NotificationPreferenceItem[] } }>;
  /** Whether the sign-in options have not answered yet. */
  optionsPending: boolean;
  /** Whether the deployment has Google sign-in. */
  googleEnabled: boolean;
  /** The tab was opened by this arrival and has had no final result yet. */
  fresh: boolean;
  /** The tab last stopped on the blocked screen when this page mounted. */
  startedBlocked: boolean;
}

/** The read was refused for lack of access; a `401` is an ordinary failure by the time it is here. */
function denied(read: ReadView<unknown>): boolean {
  return classifyRejection(read.error) === "denied";
}

/** A read has answered, one way or the other, since this page mounted. */
function settled(read: ReadView<unknown>): boolean {
  return read.isFetchedAfterMount && !read.isFetching;
}

/** The profile read failed for a reason other than a refusal, and that failure is the answer. */
function profileFailed({ profile, fresh }: ProfileDataInputs): boolean {
  return (
    profile.isError &&
    !profile.isFetching &&
    !denied(profile) &&
    (profile.data === undefined || (fresh && profile.isFetchedAfterMount))
  );
}

/** A refused read, or a recheck under way. */
function accessLost({ outcome, profile, preferences }: ProfileDataInputs): boolean {
  if (outcome === "checking") return true;
  return outcome === "idle" && (denied(profile) || denied(preferences));
}

/** The states decided by the recheck and the tab's last screen alone. */
function decidedByAccess(input: ProfileDataInputs): ProfileDataState | null {
  if (input.outcome === "denied") return { status: "denied" };
  if (input.outcome === "failed") return { status: "error", retry: input.report, traceId: null };
  if (input.startedBlocked && input.profile.data === undefined && !profileFailed(input)) {
    return { status: "denied" };
  }
  return null;
}

/** The states where the page has nothing to draw yet, or the profile read failed. */
function decidedByReads(input: ProfileDataInputs): ProfileDataState | null {
  const { profile, preferences, fresh } = input;
  // Keep what is drawn while a recheck runs, but a new tab has drawn nothing and waits.
  if (accessLost(input) && (profile.data === undefined || fresh)) return { status: "loading" };
  if (profileFailed(input)) {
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
  const preferencesLoading = preferences.isPending && !preferences.isFetchedAfterMount;
  const awaitingFresh = fresh && !(settled(profile) && settled(preferences));
  if (profile.data === undefined || preferencesLoading || input.optionsPending || awaitingFresh) {
    return { status: "loading" };
  }
  return null;
}

/** The page's state: the one rule set of design D7. */
export function resolveProfileData(input: ProfileDataInputs): ProfileDataState {
  const decided = decidedByAccess(input) ?? decidedByReads(input);
  if (decided !== null) return decided;
  const { profile, preferences } = input;
  if (profile.data === undefined) return { status: "loading" };
  return {
    status: "ready",
    profile: profile.data.data,
    canEdit: profile.data.data.canEdit,
    preferences: preferencesState(preferences, input.outcome),
    googleEnabled: input.googleEnabled,
    reportAccessLoss: input.report,
  };
}

/** Maps the preferences read to what the section shows. */
function preferencesState(
  read: ProfileDataInputs["preferences"],
  outcome: AccessOutcome,
): PreferencesState {
  if (read.data !== undefined) {
    return { status: "ready", events: read.data.data.events };
  }
  if (read.isFetching || (outcome !== "allowed" && denied(read))) {
    return { status: "loading" };
  }
  return {
    status: "error",
    retry: () => {
      void read.refetch();
    },
    traceId: traceIdOf(read.error),
  };
}
