/**
 * Full-page navigation to another site (Google's authorisation page). Kept in
 * its own module so tests can replace it; jsdom cannot leave the page. The
 * Google sign-in and the profile page's Google link both leave through it,
 * two features, so it lives in lib/ (frontend-agent-rules F1).
 *
 * @param url An absolute http(s) URL the backend returned.
 */
export function goToExternalUrl(url: string): void {
  window.location.assign(url);
}
