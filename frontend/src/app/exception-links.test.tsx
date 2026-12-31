/**
 * The one way into a project leader's workspace is the pool of final exceptions
 * on the task detail page (leader-rulings specs exception-workspace 「例外處置的
 * 入口只有最終例外池」): only the module of the address and that card know how to
 * make such a link.
 */
import { expect, it } from "vitest";

/** Every module of the app, as text. */
const SOURCES = import.meta.glob<string>("../**/*.{ts,tsx}", {
  eager: true,
  query: "?raw",
  import: "default",
});

it("入口只有最終例外池: nothing else makes an address of an exception", () => {
  const uses = Object.entries(SOURCES).flatMap(([path, text]) =>
    /\.test(-helper)?\.tsx?$/.test(path) || !/\bexceptionHref\b/.test(text) ? [] : [path],
  );

  expect(uses).toEqual([
    "../features/annotation/leader-rulings/final-exception-card.tsx",
    "../lib/annotation-address.ts",
  ]);
});
