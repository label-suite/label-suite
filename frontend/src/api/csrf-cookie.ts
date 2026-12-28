/** The cookie whose value the backend expects back in X-CSRF-Token (api-contract §CSRF). */
const CSRF_COOKIE = "__Host-ls_csrf";

/**
 * Returns the value of the CSRF cookie in a `document.cookie` string, or null
 * when it is absent or empty. This is the one cookie the frontend reads; the
 * access and refresh cookies are httpOnly and never visible here (S2).
 *
 * @param cookies The `document.cookie` string.
 */
export function readCsrfCookie(cookies: string): string | null {
  for (const pair of cookies.split(";")) {
    const separator = pair.indexOf("=");
    if (separator !== -1 && pair.slice(0, separator).trim() === CSRF_COOKIE) {
      const value = pair.slice(separator + 1).trim();
      return value === "" ? null : value;
    }
  }
  return null;
}
