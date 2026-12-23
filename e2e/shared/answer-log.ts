/**
 * What one person's browser can reach (Hard Rule 6): the page, its address, the
 * browser storage and every answer of the API, searched for a made-up canary.
 */
import { randomUUID } from "node:crypto";

import type { BrowserContext, Page, Request } from "@playwright/test";

import { expect } from "./fixtures/index.ts";

/**
 * The browsers followed in the journey running now. The spec empties it in its
 * own `afterEach`, where the static checks look for the end of every route.
 */
export const followed: BrowserContext[] = [];

/** Everything `page`'s person can read of the page now: its document, address and storage. */
export async function reachable(page: Page): Promise<string> {
  const storage = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
  return `${await page.content()}${page.url()}${storage}`;
}

/** The API answers a person's browser got. */
export interface AnswerLog {
  /**
   * Waits until every endpoint in `expected` (the end of its path) has
   * answered with a body and no API request is still out, then gives every
   * body so far as one text. An answer that could not be read fails it.
   */
  read: (...expected: string[]) => Promise<string>;
  /** Waits like {@link AnswerLog.read}, then checks that no answer so far holds the canary. */
  expectClean: (...expected: string[]) => Promise<void>;
}

/** Whether `request` sends files, whose bytes Playwright does not hand on: the page has to send it itself. */
async function sendsFiles(request: Request): Promise<boolean> {
  return ((await request.headerValue("content-type")) ?? "").startsWith("multipart/form-data");
}

/** The body of the answer the page itself got; empty for a 204, which has none. */
async function bodyForPage(request: Request): Promise<string> {
  const response = await request.response();
  if (response === null) throw new Error("no answer");
  return response.status() === 204 ? "" : response.text();
}

/**
 * Follows every API request of `context` from now on. Each answer is read here
 * before the page gets it, so none is lost when the page is left meanwhile, as
 * a body asked for afterwards can be; only a request with files goes out by
 * itself, and its answer is read behind the page. `canary` is the text none may
 * hold in {@link AnswerLog.expectClean}. The context joins {@link followed},
 * which the spec cleans up.
 */
export async function followAnswers(context: BrowserContext, canary: string): Promise<AnswerLog> {
  followed.push(context);
  const out = new Set<string>();
  const unread: string[] = [];
  const answered: { path: string; body: string }[] = [];

  await context.route(
    (url) => url.pathname.startsWith("/api/v1/"),
    async (route) => {
      const { pathname } = new URL(route.request().url());
      const id = `${pathname} ${randomUUID()}`;
      out.add(id);
      if (await sendsFiles(route.request())) {
        await route.continue();
        void bodyForPage(route.request())
          .then(
            (body) => answered.push({ path: pathname, body }),
            () => unread.push(pathname),
          )
          .finally(() => out.delete(id));
        return;
      }
      // A connection the backend closed while idle is not an answer: ask again.
      const response = await route.fetch({ maxRetries: 2 }).catch(() => null);
      if (response === null) {
        // The page was left before the answer came: nothing reached it. An
        // endpoint the journey counts on is then missing below. The route still
        // has to end: when only its fetch failed, `unrouteAll` waits for it for ever.
        await route.abort().catch(() => undefined);
      } else {
        await response.body().then(
          (body) => answered.push({ path: pathname, body: body.toString("utf8") }),
          () => unread.push(pathname),
        );
        // The page may have been left meanwhile; the answer is on record either way.
        await route.fulfill({ response }).catch(() => route.abort().catch(() => undefined));
      }
      out.delete(id);
    },
  );

  const settled = async (expected: string[]) => {
    await expect
      .poll(() => ({
        missing: expected.filter(
          (end) => !answered.some(({ path, body }) => path.endsWith(end) && body !== ""),
        ),
        out: [...out],
        unread,
      }))
      .toEqual({ missing: [], out: [], unread: [] });
  };

  return {
    read: async (...expected) => {
      await settled(expected);
      return answered.map(({ body }) => body).join("\n");
    },
    expectClean: async (...expected) => {
      await settled(expected);
      for (const { path, body } of answered) {
        expect(body.includes(canary), `the canary in an answer of ${path}`).toBe(false);
      }
    },
  };
}
