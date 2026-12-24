/** The room the browser leaves free when it brings something into sight. */
import { render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { useScrollRoom } from "./use-scroll-room";

function Row({ end }: { end: "top" | "bottom" }) {
  const ref = useRef<HTMLDivElement>(null);
  useScrollRoom(ref, end);
  return <div ref={ref} style={{ position: "sticky", [end]: 136 }} />;
}

const room = (end: string) =>
  document.documentElement.style.getPropertyValue(`scroll-padding-${end}`);

afterEach(() => {
  vi.restoreAllMocks();
});

it("is as high as the element and what is under it, and goes with it", () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 100, 77),
  );
  const { unmount } = render(<Row end="bottom" />);
  expect(room("bottom")).toBe("237px");
  unmount();
  expect(room("bottom")).toBe("");

  render(<Row end="top" />);
  expect(room("top")).toBe("301px");
});

it("keeps what is said about a selection in a dialogue 8px above the row", () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 100, 76.5),
  );
  const tray = () => document.documentElement.style.getPropertyValue("--selection-tray-bottom");
  const { unmount } = render(<Row end="top" />);
  expect(tray()).toBe("");
  unmount();

  const row = render(<Row end="bottom" />);
  expect(tray()).toBe("calc(213px + var(--space-sm))");
  row.unmount();
  expect(tray()).toBe("");
});
