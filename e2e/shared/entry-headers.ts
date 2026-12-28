/** The security headers of the public entry, read line by line (spec security-headers). */
import type { APIRequestContext, APIResponse } from "@playwright/test";

import { expect } from "./fixtures/index.ts";

/** The names of the headers the entry sets on every response. */
const SECURITY_HEADERS = [
  "content-security-policy",
  "x-frame-options",
  "x-content-type-options",
  "referrer-policy",
  "cross-origin-opener-policy",
  "permissions-policy",
  "server",
];

/** Every line of the security headers as it was sent, a repeated one twice. */
function securityHeaderLines(response: APIResponse): string[] {
  return response
    .headersArray()
    .map(({ name, value }) => `${name.toLowerCase()}: ${value}`)
    .filter((line) => SECURITY_HEADERS.some((name) => line.startsWith(`${name}: `)))
    .sort();
}

/**
 * `response` has each security header on exactly one line, with the value the
 * page shell has: scripts/check-security-headers.sh compares that one character
 * for character, and is the only place the values are written.
 */
export async function expectSecurityHeadersOnce(
  request: APIRequestContext,
  response: APIResponse,
): Promise<void> {
  const shell = securityHeaderLines(await request.get("/"));
  expect(shell).toHaveLength(SECURITY_HEADERS.length);
  expect(securityHeaderLines(response)).toEqual(shell);
}
