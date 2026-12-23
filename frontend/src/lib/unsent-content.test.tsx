/** What the forms of a page report as not sent yet (dataset-classify design D17). */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { hasUnsentContent, useUnsentContent, type UnsentContent } from "./unsent-content";

/** A form that hands its reports out, by name. */
function Form({ unsent, on }: { unsent: boolean; on?: (content: UnsentContent) => void }) {
  const content = useUnsentContent(unsent);
  return <button onClick={() => on?.(content)}>form</button>;
}

/** Renders one form and returns its reports. */
function renderForm(unsent: boolean) {
  let content: UnsentContent | undefined;
  const take = (next: UnsentContent) => {
    content = next;
  };
  const view = render(<Form unsent={unsent} on={take} />);
  view.getByRole("button").click();
  if (content === undefined) throw new Error("no reports");
  const { onSent, onSettled } = content;
  return {
    onSent,
    onSettled,
    set: (next: boolean) => {
      view.rerender(<Form unsent={next} on={take} />);
    },
    unmount: view.unmount,
  };
}

describe("useUnsentContent", () => {
  it("counts a form only while it holds something", () => {
    const form = renderForm(false);
    expect(hasUnsentContent()).toBe(false);

    form.set(true);
    expect(hasUnsentContent()).toBe(true);

    form.set(false);
    expect(hasUnsentContent()).toBe(false);
  });

  it("does not count a form that is gone", () => {
    const form = renderForm(true);
    expect(hasUnsentContent()).toBe(true);

    form.unmount();

    expect(hasUnsentContent()).toBe(false);
  });

  it("does not count what is on its way, and counts what is left once the request is over", () => {
    const form = renderForm(true);

    form.onSent();
    expect(hasUnsentContent()).toBe(false);

    form.onSettled();
    expect(hasUnsentContent()).toBe(true);
  });

  it("keeps the forms apart: one sent or gone leaves the other counting", () => {
    const first = renderForm(true);
    const { unmount } = render(<Form unsent />);

    first.onSent();
    expect(hasUnsentContent()).toBe(true);

    unmount();
    expect(hasUnsentContent()).toBe(false);
  });
});
