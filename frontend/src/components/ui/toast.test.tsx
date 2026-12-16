/**
 * The Toast primitive (workspace-tabs design D11; design/system Toast, UXC-07):
 * four variants with their own lifetimes, one toast per page (a new key
 * replaces the old one), a named close button on every toast, and a polite
 * live container that never takes focus. The test owns the "current toast"
 * the way the shell's host will (task 3.2); the primitive holds no state.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Toast, ToastProvider, ToastViewport, toastDurations, toastVariantValues } from "./toast";
import type { ToastNotice, ToastVariant } from "./toast";

/** One shown toast: which variant, and the key that makes it a new one. */
interface Shown {
  /** The toast's variant. */
  variant: ToastVariant;
  /** A new key for every show, so a later toast replaces the earlier one. */
  key: number;
}

/** A host with one button per variant, holding only the current toast. */
function Host() {
  const [shown, setShown] = useState<Shown | null>(null);

  return (
    <ToastProvider>
      {toastVariantValues.map((variant) => (
        <button
          key={variant}
          type="button"
          onClick={() => {
            setShown((previous) => ({ variant, key: (previous?.key ?? 0) + 1 }));
          }}
        >
          {`show ${variant}`}
        </button>
      ))}
      {shown === null ? null : (
        <Toast
          key={shown.key}
          variant={shown.variant}
          message={`${shown.variant} message`}
          onOpenChange={(open) => {
            if (!open) setShown(null);
          }}
        />
      )}
      <ToastViewport />
    </ToastProvider>
  );
}

function show(variant: ToastVariant): void {
  fireEvent.click(screen.getByRole("button", { name: `show ${variant}` }));
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function container(): HTMLElement {
  return screen.getByRole("region", { name: "通知（F8）" });
}

function shownToasts(): HTMLElement[] {
  return within(container()).queryAllByRole("listitem");
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Toast", () => {
  it("declares exactly success, info, warning and error, lasting 3, 5, 8 seconds and forever", () => {
    expect(toastVariantValues).toEqual(["success", "info", "warning", "error"]);
    expect(toastDurations).toEqual({ success: 3000, info: 5000, warning: 8000, error: 0 });
  });

  it("replaces an info toast with a later warning one, which leaves at 8 seconds", () => {
    render(<Host />);

    show("info");
    expect(shownToasts()).toHaveLength(1);
    show("warning");

    const toasts = shownToasts();
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toHaveAttribute("data-variant", "warning");
    expect(toasts[0]).toHaveTextContent("warning message");
    expect(screen.queryByText("info message")).toBeNull();
    expect(within(container()).getByRole("button", { name: "關閉通知" })).toBeInTheDocument();

    advance(7999);
    expect(shownToasts()).toHaveLength(1);
    advance(1);
    expect(shownToasts()).toHaveLength(0);
  });

  it.each([
    ["success", 3000],
    ["info", 5000],
  ] as const)("leaves a %s toast after %i ms", (variant, ms) => {
    render(<Host />);

    show(variant);
    advance(ms - 1);
    expect(shownToasts()).toHaveLength(1);
    advance(1);
    expect(shownToasts()).toHaveLength(0);
  });

  it("keeps an error toast after 60 seconds until its close button is pressed", () => {
    render(<Host />);

    show("error");
    advance(60_000);
    expect(shownToasts()).toHaveLength(1);

    fireEvent.click(within(container()).getByRole("button", { name: "關閉通知" }));
    expect(shownToasts()).toHaveLength(0);
  });

  it("gives every variant a close button named 關閉通知", () => {
    render(<Host />);

    for (const variant of toastVariantValues) {
      show(variant);
      const toast = shownToasts()[0];
      expect(toast).toHaveAttribute("data-variant", variant);
      if (toast === undefined) continue;
      expect(within(toast).getByRole("button", { name: "關閉通知" })).toBeInTheDocument();
    }
  });

  it("announces politely and does not move focus into the toast", () => {
    render(<Host />);
    const trigger = screen.getByRole("button", { name: "show warning" });
    trigger.focus();

    show("warning");

    expect(within(container()).getByRole("list")).toHaveAttribute("aria-live", "polite");
    expect(trigger).toHaveFocus();
  });

  it("does not close on Esc", () => {
    render(<Host />);

    show("error");
    fireEvent.keyDown(document.body, { key: "Escape" });
    const toast = shownToasts()[0];
    if (toast !== undefined) fireEvent.keyDown(toast, { key: "Escape" });

    expect(shownToasts()).toHaveLength(1);
  });

  it("animates its entrance only when the user has not asked for less motion", () => {
    render(<Host />);

    show("info");

    const classes = shownToasts()[0]?.className.split(/\s+/) ?? [];
    const animations = classes.filter((name) => name.includes("animate-"));
    expect(animations.length).toBeGreaterThan(0);
    for (const name of animations) {
      expect(name.startsWith("motion-safe:")).toBe(true);
    }
  });

  it("shows an optional supporting line under the message, inside the same announced text", () => {
    render(
      <ToastProvider>
        <Toast variant="success" message="User created" description="Password setup email sent" />
        <ToastViewport />
      </ToastProvider>,
    );

    const toast = document.querySelector<HTMLElement>('[data-slot="toast"]');
    expect(toast).not.toBeNull();
    if (toast === null) return;
    const title = within(toast).getByText("User created");
    const line = within(toast).getByText("Password setup email sent");
    expect(title.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(title).toHaveClass("font-semibold");
  });

  it("keeps the supporting text's line breaks, one line per row", () => {
    const lines = "「a.docx」不是支援的格式。\n「b.gif」不是支援的格式。";
    render(
      <ToastProvider>
        <Toast variant="error" message="m" description={lines} />
        <ToastViewport />
      </ToastProvider>,
    );

    const description = document.querySelector('[data-slot="toast-description"]');
    expect(description).toHaveClass("whitespace-pre-line");
    expect(description?.textContent).toBe(lines);
  });

  it("leaves a one-line supporting text as it was", () => {
    render(
      <ToastProvider>
        <Toast variant="success" message="User created" description="Password setup email sent" />
        <ToastViewport />
      </ToastProvider>,
    );

    const description = document.querySelector('[data-slot="toast-description"]');
    expect(description?.textContent).toBe("Password setup email sent");
    expect(description?.className.split(/\s+/).sort()).toEqual(
      [
        "block",
        "mt-0.5",
        "text-(length:--text-label)",
        "text-muted-foreground",
        "whitespace-pre-line",
      ].sort(),
    );
  });

  it("draws no supporting line when none is given", () => {
    render(
      <ToastProvider>
        <Toast variant="info" message="Only a title" />
        <ToastViewport />
      </ToastProvider>,
    );

    expect(document.querySelector('[data-slot="toast-description"]')).toBeNull();
  });

  it("draws the trace slot as the text column's last row, below the supporting line, apart from the close button", () => {
    render(
      <ToastProvider>
        <Toast
          variant="error"
          message="這次的變更沒有儲存"
          description="平台暫時沒有回應"
          trace={<span>trace slot</span>}
        />
        <ToastViewport />
      </ToastProvider>,
    );

    const toast = document.querySelector<HTMLElement>('[data-slot="toast"]');
    const slot = document.querySelector<HTMLElement>('[data-slot="toast-trace"]');
    expect(toast).not.toBeNull();
    expect(slot).not.toBeNull();
    if (toast === null || slot === null) return;
    expect(slot).toHaveTextContent("trace slot");
    const line = within(toast).getByText("平台暫時沒有回應");
    expect(line.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const close = within(toast).getByRole("button", { name: "關閉通知" });
    const column = slot.parentElement;
    expect(column).not.toBeNull();
    expect(column).toContainElement(line);
    expect(column).not.toContainElement(close);
  });

  it("lets the trace slot's text be selected though Radix makes the toast unselectable", () => {
    render(
      <ToastProvider>
        <Toast variant="error" message="這次的變更沒有儲存" trace={<span>9c1d7e2a</span>} />
        <ToastViewport />
      </ToastProvider>,
    );

    const toast = document.querySelector<HTMLElement>('[data-slot="toast"]');
    const slot = document.querySelector<HTMLElement>('[data-slot="toast-trace"]');
    expect(toast?.style.userSelect).toBe("none");
    expect(slot).toHaveClass("select-text");
  });

  it("draws no trace slot when none is given", () => {
    render(
      <ToastProvider>
        <Toast variant="error" message="Only a title" />
        <ToastViewport />
      </ToastProvider>,
    );

    expect(document.querySelector('[data-slot="toast-trace"]')).toBeNull();
  });

  describe("dragging across the toast", () => {
    /** Props of {@link DraggableToast}. */
    interface DraggableToastProps {
      /** Called when the toast closes. */
      onClose: () => void;
    }

    /** An error toast with a trace slot, reporting when it closes. */
    function DraggableToast({ onClose }: DraggableToastProps) {
      return (
        <ToastProvider>
          <Toast
            variant="error"
            message="這次的變更沒有儲存"
            trace={<span>9c1d7e2a</span>}
            onOpenChange={(open) => {
              if (!open) onClose();
            }}
          />
          <ToastViewport />
        </ToastProvider>
      );
    }

    /** Presses on `target`, moves 120px to the right and lets go. */
    function drag(target: HTMLElement): void {
      const at = { pointerId: 1, button: 0, pointerType: "mouse" };
      fireEvent.pointerDown(target, { ...at, clientX: 10, clientY: 10 });
      fireEvent.pointerMove(target, { ...at, clientX: 20, clientY: 10 });
      fireEvent.pointerMove(target, { ...at, clientX: 130, clientY: 10 });
      fireEvent.pointerUp(target, { ...at, clientX: 130, clientY: 10 });
    }

    it("closes when the pointer goes down outside the trace slot and swipes past the threshold", () => {
      const onClose = vi.fn();
      render(<DraggableToast onClose={onClose} />);

      drag(screen.getByText("這次的變更沒有儲存"));

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("stays when the pointer goes down inside the trace slot, so the id can be selected by dragging", () => {
      const onClose = vi.fn();
      render(<DraggableToast onClose={onClose} />);

      drag(screen.getByText("9c1d7e2a"));

      expect(onClose).not.toHaveBeenCalled();
      expect(shownToasts()).toHaveLength(1);
    });
  });

  describe("ToastNotice", () => {
    it("describes a notice of every variant, with or without a trace id", () => {
      const notices: ToastNotice[] = toastVariantValues.map((variant) => ({
        variant,
        message: "m",
      }));
      notices.push(
        { variant: "error", message: "m", description: "d", traceId: null },
        { variant: "error", message: "m", traceId: "9c1d7e2a", placement: "bottom-end" },
      );

      expect(notices).toHaveLength(toastVariantValues.length + 2);
    });
  });
});
