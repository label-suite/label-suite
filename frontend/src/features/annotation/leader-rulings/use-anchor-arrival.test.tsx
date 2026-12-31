/**
 * Coming to a place the address names (leader-rulings ui-design §頁面與路由): it is in
 * view after everything above it has its height, and nobody is held there. jsdom has
 * no layout, so where things are is told here; the journeys measure it.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { MemoryRouter, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAnchorArrival } from "./use-anchor-arrival";

/** Where the place is on the page, and how far the page is scrolled. */
let placeAt = 300;
let pageHeight = 2_000;
let isWatched = false;
let resized: () => void = () => undefined;
let frames = new Map<number, () => void>();
/** The next frame comes. */
const nextFrame = () => {
  const now = frames;
  frames = new Map();
  act(() => {
    for (const run of now.values()) run();
  });
};
const scrolled = vi.fn(() => {
  window.scrollY = placeAt;
});

beforeEach(() => {
  placeAt = 300;
  pageHeight = 2_000;
  isWatched = false;
  window.scrollY = 0;
  scrolled.mockClear();
  frames = new Map();
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => {
    const id = frames.size + 1;
    frames.set(id, run);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    frames.delete(id);
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(tell: () => void) {
        resized = tell;
      }
      observe() {
        isWatched = true;
      }
      disconnect() {
        isWatched = false;
      }
    },
  );
  vi.spyOn(document.documentElement, "scrollHeight", "get").mockImplementation(() => pageHeight);
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(scrolled);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    () => ({ top: placeAt - window.scrollY }) as DOMRect,
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Page({ isReady }: { isReady: boolean }) {
  const title = useRef<HTMLHeadingElement>(null);
  const navigate = useNavigate();
  useAnchorArrival("pool", isReady, title);
  return (
    <>
      <h2 ref={title} tabIndex={-1}>
        例外池
      </h2>
      <input />
      <button onClick={() => void navigate("/x?tidy=1#pool", { replace: true })}>整理</button>
      <button onClick={() => void navigate("/x")}>離開</button>
    </>
  );
}
const page = (isReady: boolean, url = "/x#pool") => (
  <MemoryRouter useTransitions={false} initialEntries={[url]}>
    <Page isReady={isReady} />
  </MemoryRouter>
);
const title = () => screen.getByRole("heading");
/** What is above the place gets another height. */
const grow = (by: number) => {
  placeAt += by;
  if (isWatched) act(resized);
};

describe("useAnchorArrival", () => {
  it("what is above comes later, or says that it could not be read: the place is in view all the same", () => {
    const { rerender } = render(page(false));
    expect(scrolled).not.toHaveBeenCalled();
    rerender(page(true));
    expect(title()).toHaveFocus();
    expect(window.scrollY).toBe(300);

    // The skeleton gives way to a unit, and a long text goes on being laid out.
    for (const by of [900, 40, 40, -200]) {
      grow(by);
      expect(title().getBoundingClientRect().top).toBe(0);
    }
    expect(title()).toHaveFocus();
  });

  it.each([
    ["the wheel", () => fireEvent.wheel(window)],
    ["a finger", () => fireEvent.touchStart(window)],
    ["a press", () => fireEvent.pointerDown(document.body)],
    ["a key", () => fireEvent.keyDown(title(), { key: "PageUp" })],
    [
      "the scroll bar",
      () => {
        window.scrollY = 120;
        fireEvent.scroll(window);
      },
    ],
    [
      "the focus elsewhere",
      () => {
        act(() => {
          screen.getByRole("textbox").focus();
        });
      },
    ],
  ])("the first sign of him ends it: %s", (_name, move) => {
    render(page(true));
    nextFrame();
    move();
    const { scrollY } = window;
    scrolled.mockClear();
    grow(900);

    expect(scrolled).not.toHaveBeenCalled();
    expect(window.scrollY).toBe(scrollY);
    expect(isWatched).toBe(false);
  });

  it("its own scrolling, and the browser's that keeps the place, are no sign of him", () => {
    render(page(true));
    nextFrame();
    fireEvent.scroll(window);
    // The browser held on to what is in view while something above it grew.
    placeAt += 50;
    window.scrollY += 50;
    fireEvent.scroll(window);
    grow(900);

    expect(title().getBoundingClientRect().top).toBe(0);
  });

  it("the shell puts back where the tab was left, one frame later: that is no sign of him either", () => {
    // The page is shown, and the shell has asked for the next frame before anything arrives.
    requestAnimationFrame(() => {
      window.scrollY = 40;
    });
    render(page(true));
    nextFrame();
    expect(title().getBoundingClientRect().top).toBe(0);
    fireEvent.scroll(window);
    grow(900);

    expect(title().getBoundingClientRect().top).toBe(0);
  });

  it("the page gets shorter and the browser moves up from its end: that is no sign of him", () => {
    render(page(true));
    nextFrame();
    pageHeight = 1_900;
    window.scrollY -= 73;
    fireEvent.scroll(window);
    grow(900);

    expect(title().getBoundingClientRect().top).toBe(0);
  });

  it("a press before that frame counts, too", () => {
    render(page(true));
    fireEvent.wheel(window);
    window.scrollY = 10;
    nextFrame();
    grow(900);

    expect(window.scrollY).toBe(10);
  });

  it("tidying the address is no sign of him, and another address ends it", () => {
    render(page(true));
    act(() => {
      screen.getByRole("button", { name: "整理" }).click();
    });
    grow(900);
    expect(window.scrollY).toBe(1200);
    act(() => {
      screen.getByRole("button", { name: "離開" }).click();
    });

    expect(isWatched).toBe(false);
  });

  it("who did not come by it is never moved, and nothing is left when the page goes", () => {
    const { unmount } = render(page(true, "/x"));
    expect(isWatched).toBe(false);
    expect(scrolled).not.toHaveBeenCalled();
    unmount();
    render(page(true)).unmount();

    expect(isWatched).toBe(false);
  });
});
