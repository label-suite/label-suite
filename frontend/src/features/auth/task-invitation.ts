/**
 * The task invitation code of the invitation mail's link
 * (`/account/login?taskInvitation=…`; task-members-settings design D10,
 * ui-design §進入、離開與返回). After any sign-in the code is accepted once and
 * the person goes on to the usual landing page, accepted or not; nothing is
 * shown about it. The `account` flow never learns about it: the page guard
 * accepts it for an email sign-in and an already signed-in visitor, and the
 * Google callback accepts what the sign-in page stashed before leaving.
 *
 * The code lives in this browser tab's `sessionStorage` only across the Google
 * round trip, and is removed the moment it is read back.
 */
import { createTaskInvitationAcceptance } from "@/api/generated/label-suite";

/** The sign-in page's query parameter that carries the code. */
export const TASK_INVITATION_PARAM = "taskInvitation";

/** The contract's longest code (api-contract §createTaskInvitationAcceptance). */
const MAX_LENGTH = 128;

/** Where the code waits during the Google round trip. */
const STASH_KEY = "label-suite:task-invitation";

/**
 * The code in `search`, or null when there is none or it cannot be a code.
 *
 * @param search The sign-in page's query.
 */
export function readTaskInvitation(search: URLSearchParams): string | null {
  const value = search.get(TASK_INVITATION_PARAM)?.trim() ?? "";
  return value === "" || value.length > MAX_LENGTH ? null : value;
}

/**
 * Accepts the invitation once. Any failure is swallowed: the person goes on
 * to the landing page either way (clarification Q6).
 *
 * @param token The code from the link.
 */
export async function acceptTaskInvitation(token: string): Promise<void> {
  try {
    await createTaskInvitationAcceptance({ token });
  } catch {
    // Accepted or not, the sign-in carries on without a word (clarification Q6).
  }
}

/**
 * Keeps `token` for this browser tab until the Google callback takes it.
 *
 * @param token The code from the link.
 */
export function stashTaskInvitation(token: string): void {
  try {
    window.sessionStorage.setItem(STASH_KEY, token);
  } catch {
    // Storage may be unavailable; the invitation can still be accepted from the link again.
  }
}

/** The stashed code, removed as it is read; null when there is none. */
export function takeStashedTaskInvitation(): string | null {
  try {
    const token = window.sessionStorage.getItem(STASH_KEY);
    window.sessionStorage.removeItem(STASH_KEY);
    return token === null || token === "" ? null : token;
  } catch {
    return null;
  }
}
