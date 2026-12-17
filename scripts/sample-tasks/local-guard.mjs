// local-guard.mjs — keeps the sample-task browser on this machine (#1104).
//
// seed.mjs types an account's password into a page and uploads data that carries answers, so the
// browser it drives must never reach another host, not even through the frontend's API setting or
// a redirect. Three layers, all in place before the first page loads:
//
// 1. The browser's proxy is a local server that refuses everything, and only loopback hosts bypass
//    it. Chromium applies this at the network layer, so a redirect to another host is refused too
//    (a route handler alone never sees redirect targets).
// 2. A route on the whole context aborts every request whose host is not loopback, and records it.
// 3. After every navigation the page's origin must still be the base origin, and no request may
//    have been refused; otherwise a GuardError stops the run.
//
// Loopback means `localhost`, an IPv4 address in 127.0.0.0/8, or `[::1]` (URL parsing turns every
// spelling of the IPv6 loopback into that). Look-alikes such as `localhost.example.com` are not.
import { createServer } from "node:http";

/** The proxy bypass list: exactly the loopback hosts, nothing else goes direct. */
export const LOOPBACK_BYPASS = "localhost,127.0.0.1/8,[::1]";

/** A request or navigation off this machine was attempted; the run must stop. */
export class GuardError extends Error {
  name = "GuardError";
}

/**
 * True when `hostname`, as `URL.hostname` spells it, is this machine's loopback.
 *
 * @param {string} hostname
 */
export function isLoopbackHost(hostname) {
  if (hostname === "localhost" || hostname === "[::1]") return true;
  const octets = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  return octets !== null && octets.slice(1).every((octet) => Number(octet) <= 255);
}

/**
 * The URL when it is an http(s) address on this machine; throws otherwise.
 *
 * @param {string} value the address to check
 * @param {string} what what the address is, for the message
 * @returns {URL}
 */
export function assertLocalUrl(value, what = "the base URL") {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new GuardError(`${what} is not an absolute URL: ${value}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new GuardError(`${what} must be http:// or https://: ${value}`);
  }
  if (!isLoopbackHost(url.hostname)) {
    throw new GuardError(
      `${what} must be on this machine (localhost, 127.0.0.0/8 or ::1); refusing ${url.origin}`,
    );
  }
  return url;
}

/**
 * Starts the proxy that refuses every request it is sent, recording each target.
 *
 * @param {string[]} refused where each refused target is appended
 * @returns {Promise<{ url: string, close: () => Promise<void> }>}
 */
export async function startRefusingProxy(refused) {
  const server = createServer((request, response) => {
    refused.push(String(request.url));
    response.writeHead(403).end();
  });
  server.on("connect", (request, socket) => {
    refused.push(String(request.url));
    socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${String(port)}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** The launch options that send every non-loopback request to the refusing proxy. */
export function guardedLaunchOptions(proxyUrl) {
  return { proxy: { server: proxyUrl, bypass: LOOPBACK_BYPASS } };
}

/**
 * Aborts, and records, every request of `context` that leaves this machine. `data:` and `blob:`
 * stay inside the page and pass.
 *
 * @param {import("@playwright/test").BrowserContext} context
 * @param {string[]} refused where each refused target is appended
 */
export async function guardContext(context, refused) {
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    const inside = url.protocol === "data:" || url.protocol === "blob:";
    const local =
      (url.protocol === "http:" || url.protocol === "https:") && isLoopbackHost(url.hostname);
    if (inside || local) {
      await route.continue();
      return;
    }
    refused.push(url.origin === "null" ? url.protocol : url.origin);
    await route.abort("blockedbyclient");
  });
}

/**
 * Throws a GuardError when a request was refused or the page has left `origin`.
 *
 * @param {import("@playwright/test").Page} page
 * @param {string} origin the base origin
 * @param {string[]} refused the targets refused so far
 */
export function assertStillLocal(page, origin, refused) {
  if (refused.length > 0) {
    throw new GuardError(`blocked a request that would leave this machine: ${refused[0]}`);
  }
  const current = new URL(page.url());
  if (current.origin !== origin) {
    throw new GuardError(`the page left ${origin} for ${current.origin}`);
  }
}
