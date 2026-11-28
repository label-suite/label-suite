/**
 * Reading a one-time link's value from the URL fragment (reset-password design
 * D13, clarification D24; self-register clarification D4). The verification
 * link and the set-password link both carry it as `#token=…`; only that one
 * key is read, and nothing else in the fragment (a `purpose`, say) changes
 * what the page does.
 */

/** The longest value sent, in characters, as the backend's request schemas allow. */
export const MAX_TOKEN_LENGTH = 512;

/**
 * The fragment's `token`, or null when it is missing, empty or too long to send.
 *
 * @param hash The location's hash, with or without its leading `#`.
 */
export function readOneTimeLinkToken(hash: string): string | null {
  const value = new URLSearchParams(hash.replace(/^#/u, "")).get("token");
  if (value === null || value === "" || Array.from(value).length > MAX_TOKEN_LENGTH) {
    return null;
  }
  return value;
}
