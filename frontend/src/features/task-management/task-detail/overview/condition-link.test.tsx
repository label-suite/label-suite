/**
 * The link of a condition that is dealt with elsewhere (next-step-links ui-design
 * §鍵盤與螢幕閱讀器): a real link, whose plain click switches in place.
 */
import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ConditionLink } from "./condition-link";
import type { ConditionPlace } from "./condition-list";

const HREF = "/task-management/task-detail?task_id=T&tab=settings&section=review";

function renderLink() {
  const onGo = vi.fn<(to: ConditionPlace) => void>();
  render(
    <ConditionLink
      target={{ to: "review", label: "前往審核設定" }}
      travel={{ hrefFor: (to) => (to === "review" ? HREF : "/elsewhere"), onGo }}
    />,
  );
  return { link: screen.getByRole("link", { name: "前往審核設定" }), onGo };
}

describe("ConditionLink", () => {
  it("has the address of where it goes", () => {
    const { link } = renderLink();

    expect(link).toHaveAttribute("href", HREF);
    expect(link).toHaveAttribute("data-testid", "condition-link");
  });

  it("switches in place on a click and on Enter, and the browser does not follow it", async () => {
    const user = userEvent.setup();
    const { link, onGo } = renderLink();
    const click = createEvent.click(link);

    fireEvent(link, click);
    expect(click.defaultPrevented).toBe(true);
    await user.tab();
    expect(link).toHaveFocus();
    await user.keyboard("{Enter}");

    expect(onGo.mock.calls).toEqual([["review"], ["review"]]);
  });

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["Command", { metaKey: true }],
    ["Shift", { shiftKey: true }],
    ["Alt", { altKey: true }],
    ["the middle button", { button: 1 }],
  ])("連結可以另開: leaves a click with %s to the browser", (_name, how) => {
    const { link, onGo } = renderLink();
    const click = createEvent.click(link, how);

    fireEvent(link, click);

    expect(click.defaultPrevented).toBe(false);
    expect(onGo).not.toHaveBeenCalled();
  });
});
