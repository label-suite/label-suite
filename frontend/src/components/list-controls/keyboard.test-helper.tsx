/** What the tests of the list controls share: a control between two buttons, and where it stands. */
import { act, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect } from "vitest";

/** Renders `control` with a button before it and one after it, as a toolbar would. */
export function renderBetween(control: ReactNode) {
  return render(between(control));
}

/** `control` between the two buttons, for a second render. */
export function between(control: ReactNode) {
  return (
    <>
      <button type="button">before</button>
      {control}
      <button type="button">after</button>
    </>
  );
}

/** Puts the focus on `element`, as an earlier key would have. */
export function focusOn(element: HTMLElement): void {
  act(() => {
    element.focus();
  });
  expect(element).toHaveFocus();
}

/** The button of the control is `trigger`; its panel is there and it says so, or neither. */
export function expectOpen(trigger: HTMLElement, open: boolean): void {
  expect(trigger).toHaveAttribute("aria-expanded", String(open));
  expect(document.querySelectorAll('[data-slot="popover-content"]')).toHaveLength(open ? 1 : 0);
}

/** The button before or after the control. */
export function neighbour(name: "before" | "after"): HTMLElement {
  return screen.getByRole("button", { name });
}
