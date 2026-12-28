/**
 * Reduced motion on New Task (ui-design §design token 對應「過場」, E8; spec
 * task-creation 「深色模式、減少動畫與手機」): changing steps jumps to the top
 * without a smooth scroll when the system asks for less motion. The banner
 * never scrolls the page; the switches' slide is the Switch primitive's.
 */
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { server } from "@/test/msw-server";

import { optionsHandler } from "./task-new-fixtures.test-helper";
import { reachStep, renderTaskNewHost } from "./task-new-host.test-helper";

type MediaQueryStandIn = Pick<
  MediaQueryList,
  "matches" | "media" | "addEventListener" | "removeEventListener"
>;

function prefersReducedMotion(reduce: boolean): void {
  vi.stubGlobal("matchMedia", (query: string): MediaQueryStandIn => ({
    matches: reduce && query.includes("prefers-reduced-motion: reduce"),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

beforeEach(() => {
  server.use(optionsHandler());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("changing steps", () => {
  it.each([
    [true, "auto"],
    [false, "smooth"],
  ] as const)("with reduced motion %s scrolls to the top with %s", async (reduce, behavior) => {
    prefersReducedMotion(reduce);
    const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    const host = await renderTaskNewHost();
    await reachStep(host, "startup");
    scroll.mockClear();

    await host.user.click(screen.getByRole("button", { name: "下一步" }));

    expect(scroll).toHaveBeenCalledWith({ top: 0, behavior });
  });
});
