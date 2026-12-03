import { classifyRejection, isAuthError } from "@/api/api-error";
import {
  getGetCurrentProfileQueryKey,
  getGetCurrentProfileQueryOptions,
} from "@/api/generated/label-suite";

/** Keeps the generated invalidation prefix while isolating each signed-in account's profile. */
export function profileQueryKey(owner: string | undefined) {
  return [...getGetCurrentProfileQueryKey(), owner] as const;
}

/** Builds the same account-bound read for the profile page and its actions. */
export function profileQueryOptions(owner: string | undefined) {
  return getGetCurrentProfileQueryOptions(owner ? { "X-Expected-Account-Id": owner } : undefined, {
    query: { queryKey: profileQueryKey(owner), enabled: Boolean(owner) },
  });
}

/** A denied owner-bound operation can mean the browser has signed in to a different account. */
export function shouldRecheckProfileSession(error: unknown) {
  return isAuthError(error) || classifyRejection(error) === "denied";
}
