/**
 * useFocusOnMount reads `enabled` on mount only (app-shell-review-findings
 * design D6): the dashboard's retry flips it to true while an error block is
 * still mounted, and that block must not take focus a second time.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useFocusOnMount } from "./use-focus-on-mount";

/** Props of {@link FocusHarness}. */
interface FocusHarnessProps {
  /** Passed straight to the hook. */
  enabled: boolean;
}

/** A focusable heading wired to the hook, next to a button that can hold focus. */
function FocusHarness({ enabled }: FocusHarnessProps) {
  const ref = useFocusOnMount<HTMLHeadingElement>(enabled);
  return (
    <div>
      <button type="button">Elsewhere</button>
      <h2 ref={ref} tabIndex={-1}>
        Title
      </h2>
    </div>
  );
}

describe("useFocusOnMount", () => {
  it("moves focus to the element when enabled on mount", () => {
    render(<FocusHarness enabled />);

    expect(screen.getByRole("heading", { name: "Title" })).toHaveFocus();
  });

  it("leaves focus alone when disabled on mount", () => {
    render(<FocusHarness enabled={false} />);

    expect(screen.getByRole("heading", { name: "Title" })).not.toHaveFocus();
  });

  it("does not take focus when enabled turns true after mount", () => {
    const { rerender } = render(<FocusHarness enabled={false} />);
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    elsewhere.focus();

    rerender(<FocusHarness enabled />);

    expect(screen.getByRole("heading", { name: "Title" })).not.toHaveFocus();
    expect(elsewhere).toHaveFocus();
  });
});
