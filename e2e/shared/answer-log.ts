/**
 * What one person's browser can reach (Hard Rule 6): the page, its address, the
 * browser storage and every answer of the API, searched for a made-up canary.
 */
import { randomUUID } from "node:crypto";

import type { BrowserContext, Page } from "@playwright/test";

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
   * answered and no API request is still out, then checks that no answer so
   * far holds the canary.
   */
  expectClean: (...expected: string[]) => Promise<void>;
}

/**
 * Follows every API request of `context` from now on. Each answer is read here
 * before the page gets it, so none is lost when the page is left meanwhile, as
 * a body asked for afterwards can be. `canary` is the text none may hold. The
 * context joins {@link followed}, which the spec closes.
 */
export async function followAnswers(context: BrowserContext, canary: string): Promise<AnswerLog> {
  followed.push(context);
  const out = new Set<string>();
  const answered: { path: string; body: string }[] = [];

  await context.route(
    (url) => url.pathname.startsWith("/api/v1/"),
    async (route) => {
      const { pathname } = new URL(route.request().url());
      const id = `${pathname} ${randomUUID()}`;
      out.add(id);
      try {
        // A connection the backend closed while idle is not an answer: ask again.
        const response = await route.fetch({ maxRetries: 2 });
        answered.push({ path: pathname, body: (await response.body()).toString("utf8") });
        await route.fulfill({ response });
      } catch {
        // The page was left before the answer came: nothing reached it. An
        // endpoint the journey counts on is then missing below. The route still
        // has to end: when only its fetch failed, `unrouteAll` waits for it for ever.
        await route.abort().catch(() => undefined);
      } finally {
        out.delete(id);
      }
    },
  );

  return {
    expectClean: async (...expected) => {
      await expect
        .poll(() => ({
          missing: expected.filter((end) => !answered.some(({ path }) => path.endsWith(end))),
          out: [...out],
        }))
        .toEqual({ missing: [], out: [] });
      for (const { path, body } of answered) {
        expect(body.includes(canary), `the canary in an answer of ${path}`).toBe(false);
      }
    },
  };
}
