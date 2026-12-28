/**
 * The task invitation code of the invitation mail's link
 * (`/account/login?taskInvitation=…`; invitation-expiry system-design §連結怎麼
 * 撐過登入). Opening the sign-in page with it keeps the code for this browser
 * tab, so it is still there whichever way the person signs in: by Email, by
 * Google, by registering in the same tab, or signed in already. One place
 * handles it after the sign-in (`app/task-invitation-gate.tsx`).
 *
 * The code lives in this browser tab's `sessionStorage`, or in memory when that
 * refuses it, and never reaches the landing page's address, a log or a notice.
 */
import { isApiError } from "@/api/api-error";
import { createTaskInvitationAcceptance } from "@/api/generated/label-suite";
import { isRecord } from "@/lib/type-guards";

/** The sign-in page's query parameter that carries the code. */
export const TASK_INVITATION_PARAM = "taskInvitation";

/** The contract's longest code (api-contract §createTaskInvitationAcceptance). */
const MAX_LENGTH = 128;

/** Where the code waits for the sign-in. */
const STORAGE_KEY = "label-suite:task-invitation";

/** The code this tab still has to handle. */
export interface KeptTaskInvitation {
  /** The code from the link. */
  token: string;
  /** The account it was sent for; null while it has not been sent for anybody. */
  accountId: string | null;
}

/**
 * The code in `search`, or null when there is none. A longer one than any code
 * is cut, so it is answered as what it is: a link that does not work.
 *
 * @param search The sign-in page's query.
 */
export function readTaskInvitation(search: URLSearchParams): string | null {
  const value = search.get(TASK_INVITATION_PARAM)?.trim() ?? "";
  return value === "" ? null : value.slice(0, MAX_LENGTH);
}

/** The code the browser refused to store. */
let inMemory: KeptTaskInvitation | null = null;

function clearStorage(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Without storage there is nothing in it.
  }
}

/**
 * Keeps `token` for this browser tab, in place of any other.
 *
 * @param token The code from the link.
 * @param accountId The account it is being sent for; left out as the link is opened.
 * @returns False when only the memory of this page load holds it.
 */
export function keepTaskInvitation(token: string, accountId: string | null = null): boolean {
  const kept: KeptTaskInvitation = { token, accountId };
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(kept));
    inMemory = null;
    return true;
  } catch {
    clearStorage();
    inMemory = kept;
    return false;
  }
}

/** The mark on a history entry whose link was taken; nobody else writes this key. */
const TAKEN_KEY = "taskInvitationTaken";

/**
 * Keeps the code of the link the browser is on, once for its history entry.
 * Google and registering leave that entry behind, address and all, so Back
 * would open the link a second time after it was handled. The address stays as
 * it is: a person whose sign-in fails still has it (spec account-login). The
 * mark sits beside the router's own state, which the sign-in page clears.
 *
 * Without storage the mark counts for this page load only: a reload has nothing
 * but the address to take the code from.
 *
 * @param token The code from the link.
 */
export function takeOpenedTaskInvitation(token: string): void {
  const entry: unknown = window.history.state;
  const state = isRecord(entry) ? entry : {};
  const taken = state[TAKEN_KEY];
  if (taken === true || taken === performance.timeOrigin) return;
  const stored = keepTaskInvitation(token);
  window.history.replaceState(
    { ...state, [TAKEN_KEY]: stored ? true : performance.timeOrigin },
    "",
  );
}

/** The code this tab still has to handle, or null. */
export function keptTaskInvitation(): KeptTaskInvitation | null {
  if (inMemory !== null) return inMemory;
  try {
    const value: unknown = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? "null");
    if (!isRecord(value)) return null;
    const { token, accountId } = value;
    if (typeof token !== "string" || token === "") return null;
    return { token, accountId: typeof accountId === "string" ? accountId : null };
  } catch {
    return null;
  }
}

/**
 * Drops the code this tab still has to handle.
 *
 * @param token Only this one: another link may have been opened meanwhile. Left out, any.
 */
export function dropTaskInvitation(token?: string): void {
  if (token !== undefined && keptTaskInvitation()?.token !== token) return;
  inMemory = null;
  clearStorage();
}

/**
 * What became of a link: `invalid` when it had stopped working and the person
 * is not in that task, `settled` when there is nothing to say about it, and
 * `unanswered` when the platform gave no answer, so the link is not used up.
 */
export type TaskInvitationAnswer = "settled" | "invalid" | "unanswered";

/**
 * Accepts the invitation once. It never throws: the person goes on to the
 * landing page either way.
 *
 * @param token The code from the link.
 * @param signal Gives the request up.
 */
export async function acceptTaskInvitation(
  token: string,
  signal: AbortSignal,
): Promise<TaskInvitationAnswer> {
  try {
    const answer = await createTaskInvitationAcceptance({ token }, undefined, signal);
    return answer.data.linkInvalid ? "invalid" : "settled";
  } catch (error: unknown) {
    return isApiError(error) && error.status === 422 ? "settled" : "unanswered";
  }
}
