/**
 * The trace id line under a generic error (error-trace-id design D2, D6;
 * ui-design §元件樹 › 共用元件 `TraceIdLine`; spec error-trace-display). It
 * shows 「追蹤碼：{traceId}」 with a 「複製」 button, copies the id itself, falls
 * back to selecting it when the clipboard is refused or missing, and draws
 * nothing without an id. Each test stubs `navigator.clipboard` itself.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Toast, ToastProvider, ToastViewport } from "@/components/ui/toast";
import { i18n } from "@/lib/i18n";
import { accessibleText, liveRegionAround } from "@/test/trace-id-line-helpers";

import { TraceIdLine } from "./trace-id-line";

const TRACE_ID = "9c1d7e2a";
const LONG_TRACE_ID = "0123456789abcdef".repeat(4);

/** How the stubbed clipboard answers a write. */
type ClipboardMode = "allow" | "reject" | "missing";

const originalClipboard = Object.getOwnPropertyDescriptor(window.navigator, "clipboard");

/** Replaces `navigator.clipboard`; returns the write spy (unused for `missing`). */
function stubClipboard(mode: ClipboardMode) {
  const writeText = vi.fn((text: string) =>
    mode === "allow"
      ? Promise.resolve(text).then(() => undefined)
      : Promise.reject(new DOMException("Write permission denied.", "NotAllowedError")),
  );
  Object.defineProperty(window.navigator, "clipboard", {
    configurable: true,
    value: mode === "missing" ? undefined : { writeText },
  });
  return writeText;
}

/**
 * Focuses the button as a user's press would, then clicks it and lets the
 * clipboard's promise settle. user-event is not used here: its async wrapper
 * waits on a real `setTimeout(0)`, which the fake clock never fires.
 */
async function press(button: HTMLElement): Promise<void> {
  button.focus();
  await act(async () => {
    fireEvent.click(button);
    await Promise.resolve();
  });
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function copyButton(name = "複製追蹤碼"): HTMLElement {
  return screen.getByRole("button", { name });
}

/** The line's own status region; a Toast adds a status announcer of its own. */
function statusRegion(): HTMLElement {
  const region = screen
    .getAllByRole("status")
    .find((element) => element.getAttribute("data-slot") === "trace-id-status");
  if (region === undefined) throw new Error("no trace id status region");
  return region;
}

beforeEach(() => {
  // Only the component's own clock: React's scheduler keeps its other timers real.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
  window.getSelection()?.removeAllRanges();
  if (originalClipboard === undefined) {
    Reflect.deleteProperty(window.navigator, "clipboard");
  } else {
    Object.defineProperty(window.navigator, "clipboard", originalClipboard);
  }
});

describe("TraceIdLine", () => {
  it("[07-01-S74] shows 追蹤碼：{id} with a 複製 button", () => {
    render(<TraceIdLine traceId={TRACE_ID} />);

    expect(screen.getByText(TRACE_ID).parentElement).toHaveTextContent(`追蹤碼：${TRACE_ID}`);
    expect(copyButton()).toHaveTextContent(/^複製$/);
    expect(copyButton()).toHaveAttribute("type", "button");
  });

  it("[07-01-S74] shows a 64-character id in full, with no ellipsis", () => {
    render(<TraceIdLine traceId={LONG_TRACE_ID} />);

    const value = screen.getByText(LONG_TRACE_ID);
    expect(value).toHaveTextContent(new RegExp(`^${LONG_TRACE_ID}$`));
    expect(value.parentElement).not.toHaveTextContent("…");
  });

  it.each([
    ["null", null],
    ["an empty string", ""],
  ])("[07-01-S75] draws nothing for %s", (_label, traceId) => {
    const { container } = render(<TraceIdLine traceId={traceId} />);

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText(/追蹤碼/)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("[07-01-S76] copies the id itself and shows 已複製 for 2000 ms", async () => {
    const writeText = stubClipboard("allow");
    render(<TraceIdLine traceId={TRACE_ID} />);

    await press(copyButton());

    expect(writeText).toHaveBeenCalledExactlyOnceWith(TRACE_ID);
    expect(copyButton()).toHaveTextContent(/^已複製$/);
    advance(1999);
    expect(copyButton()).toHaveTextContent(/^已複製$/);
    advance(1);
    expect(copyButton()).toHaveTextContent(/^複製$/);
  });

  it("[07-01-S76] writes again and restarts the 2000 ms when pressed a second time", async () => {
    const writeText = stubClipboard("allow");
    render(<TraceIdLine traceId={TRACE_ID} />);

    await press(copyButton());
    advance(1500);
    await press(copyButton());

    expect(writeText).toHaveBeenCalledTimes(2);
    advance(1999);
    expect(copyButton()).toHaveTextContent(/^已複製$/);
    advance(1);
    expect(copyButton()).toHaveTextContent(/^複製$/);
  });

  it("[07-01-S76] goes back to 複製 when another failure's id takes the place", async () => {
    stubClipboard("allow");
    const { rerender } = render(<TraceIdLine traceId={TRACE_ID} />);

    await press(copyButton());
    expect(copyButton()).toHaveTextContent(/^已複製$/);
    rerender(<TraceIdLine traceId="7b6a5c4d" />);

    expect(screen.getByText("7b6a5c4d").parentElement).toHaveTextContent("追蹤碼：7b6a5c4d");
    expect(copyButton()).toHaveTextContent(/^複製$/);
    expect(statusRegion()).toBeEmptyDOMElement();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("[07-01-S76] stops its timer and updates nothing once unmounted", async () => {
    stubClipboard("allow");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { unmount } = render(<TraceIdLine traceId={TRACE_ID} />);

    await press(copyButton());
    unmount();

    expect(vi.getTimerCount()).toBe(0);
    advance(2000);
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("[07-01-S76] updates nothing when the write settles after unmounting", async () => {
    stubClipboard("allow");
    let settle: () => void = () => undefined;
    Object.defineProperty(window.navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: () =>
          new Promise<void>((resolve) => {
            settle = resolve;
          }),
      },
    });
    const { unmount } = render(<TraceIdLine traceId={TRACE_ID} />);

    fireEvent.click(copyButton());
    unmount();
    await act(async () => {
      settle();
      await Promise.resolve();
    });

    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["reject", "missing"] as const)(
    "[07-01-S77] selects exactly the id and keeps 複製 when the clipboard is %s",
    async (mode) => {
      stubClipboard(mode);
      render(<TraceIdLine traceId={TRACE_ID} />);

      await press(copyButton());

      expect(window.getSelection()?.toString()).toBe(TRACE_ID);
      expect(copyButton()).toHaveTextContent(/^複製$/);
      expect(copyButton()).toHaveFocus();
      expect(statusRegion()).toBeEmptyDOMElement();
      advance(2000);
      expect(copyButton()).toHaveTextContent(/^複製$/);
      expect(statusRegion()).toBeEmptyDOMElement();
    },
  );

  it("[07-01-S82] names the button 複製追蹤碼, and Copy trace ID in English", async () => {
    const { rerender } = render(<TraceIdLine traceId={TRACE_ID} />);

    expect(copyButton("複製追蹤碼")).toBeInTheDocument();

    await act(async () => {
      await i18n.changeLanguage("en");
    });
    rerender(<TraceIdLine traceId={TRACE_ID} />);

    expect(screen.getByText(TRACE_ID).parentElement).toHaveTextContent(`Trace ID: ${TRACE_ID}`);
    expect(copyButton("Copy trace ID")).toHaveTextContent(/^Copy$/);
  });

  it("[07-01-S82] announces 已複製 once in its status region and keeps the button's name", async () => {
    stubClipboard("allow");
    render(<TraceIdLine traceId={TRACE_ID} />);

    expect(statusRegion()).toBeEmptyDOMElement();
    await press(copyButton());

    expect(statusRegion()).toHaveTextContent(/^已複製$/);
    expect(statusRegion()).toHaveAttribute("aria-live", "polite");
    expect(copyButton("複製追蹤碼")).toHaveFocus();
    advance(2000);
    expect(statusRegion()).toBeEmptyDOMElement();
  });

  it("[07-01-S82] does not take focus when it appears", () => {
    render(<TraceIdLine traceId={TRACE_ID} />);

    expect(copyButton()).not.toHaveFocus();
  });

  it("[07-01-S82] does not submit the form around it", async () => {
    stubClipboard("allow");
    const onSubmit = vi.fn((event: React.SyntheticEvent) => {
      event.preventDefault();
    });
    render(
      <form onSubmit={onSubmit}>
        <TraceIdLine traceId={TRACE_ID} />
      </form>,
    );

    await press(copyButton());

    expect(onSubmit).not.toHaveBeenCalled();
    expect(copyButton()).toHaveFocus();
  });
});

/** A clipboard whose writes settle only when the test says so, in any order. */
function controllableClipboard() {
  const pending: { resolve: () => void; reject: () => void }[] = [];
  Object.defineProperty(window.navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: () =>
        new Promise<void>((resolve, reject) => {
          pending.push({
            resolve,
            reject: () => {
              reject(new DOMException("Write permission denied.", "NotAllowedError"));
            },
          });
        }),
    },
  });
  return pending;
}

/** Settles one pending write inside act and lets its handlers run. */
async function settle(action: () => void): Promise<void> {
  await act(async () => {
    action();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("TraceIdLine with writes settling out of order", () => {
  it("[07-01-S76] ignores an older id's write that settles after the new id was copied", async () => {
    const pending = controllableClipboard();
    const { rerender } = render(<TraceIdLine traceId={TRACE_ID} />);
    await press(copyButton());
    rerender(<TraceIdLine traceId="7b6a5c4d" />);
    await press(copyButton());

    await settle(() => pending[1]?.resolve());
    expect(copyButton()).toHaveTextContent(/^已複製$/);
    await settle(() => pending[0]?.reject());

    expect(copyButton()).toHaveTextContent(/^已複製$/);
    expect(statusRegion()).toHaveTextContent(/^已複製$/);
    expect(window.getSelection()?.toString()).toBe("");
  });

  it("[07-01-S76] ignores an older id's write that succeeds after the id changed", async () => {
    const pending = controllableClipboard();
    const { rerender } = render(<TraceIdLine traceId={TRACE_ID} />);
    await press(copyButton());
    rerender(<TraceIdLine traceId="7b6a5c4d" />);

    await settle(() => pending[0]?.resolve());

    expect(copyButton()).toHaveTextContent(/^複製$/);
    expect(statusRegion()).toBeEmptyDOMElement();
  });

  it("[07-01-S77] accepts only the latest press for the same id", async () => {
    const pending = controllableClipboard();
    render(<TraceIdLine traceId={TRACE_ID} />);
    await press(copyButton());
    await press(copyButton());

    await settle(() => pending[1]?.reject());
    expect(window.getSelection()?.toString()).toBe(TRACE_ID);
    await settle(() => pending[0]?.resolve());

    expect(copyButton()).toHaveTextContent(/^複製$/);
    expect(statusRegion()).toBeEmptyDOMElement();
  });
});

describe("TraceIdLine announcements inside the error containers (07-01-S82)", () => {
  it("keeps 已複製 out of an Alert and leaves the alert's accessible text unchanged", async () => {
    stubClipboard("allow");
    render(
      <Alert variant="error">
        <AlertDescription>
          平台暫時沒有回應，請稍後再試。
          <TraceIdLine traceId={TRACE_ID} />
        </AlertDescription>
      </Alert>,
    );
    const alert = screen.getByRole("alert");
    const before = accessibleText(alert);

    await press(copyButton());

    expect(statusRegion()).toHaveTextContent(/^已複製$/);
    expect(alert).not.toContainElement(statusRegion());
    expect(liveRegionAround(statusRegion())).toBeNull();
    expect(accessibleText(alert)).toBe(before);
  });

  it("keeps 已複製 out of a Toast's live list and leaves the toast's accessible text unchanged", async () => {
    stubClipboard("allow");
    render(
      <ToastProvider>
        <Toast
          variant="error"
          message="這次的變更沒有儲存"
          trace={<TraceIdLine traceId={TRACE_ID} />}
        />
        <ToastViewport />
      </ToastProvider>,
    );
    const toast = document.querySelector<HTMLElement>('[data-slot="toast"]');
    expect(toast).not.toBeNull();
    if (toast === null) return;
    const before = accessibleText(toast);

    await press(copyButton());

    expect(statusRegion()).toHaveTextContent(/^已複製$/);
    expect(toast).not.toContainElement(statusRegion());
    expect(liveRegionAround(statusRegion())).toBeNull();
    expect(accessibleText(toast)).toBe(before);
  });
});

describe("TraceIdLine layout (ui-design §元件樹 › 共用元件 TraceIdLine, 2026-12-06)", () => {
  it("keeps 複製 on the line's right end: the row never wraps, the text takes the rest, the button never shrinks", () => {
    render(<TraceIdLine traceId={LONG_TRACE_ID} />);

    const line = document.querySelector<HTMLElement>('[data-slot="trace-id-line"]');
    expect(line).not.toBeNull();
    if (line === null) return;
    expect(line).not.toHaveClass("flex-wrap");
    expect(line).toHaveClass("flex", "w-full", "items-start");
    const text = screen.getByText(LONG_TRACE_ID).parentElement;
    expect(text).toHaveClass("min-w-0", "flex-1", "[overflow-wrap:anywhere]");
    expect(copyButton()).toHaveClass("flex-none");
    expect(line.lastElementChild).toBe(copyButton());
  });

  it("sizes the button for both 複製 and 已複製, so the label change keeps its width", async () => {
    render(<TraceIdLine traceId={TRACE_ID} />);

    const label = copyButton().querySelector<HTMLElement>("[data-copy-label]");
    expect(label).not.toBeNull();
    expect(label).toHaveAttribute("data-copy-label", "複製");
    expect(label).toHaveAttribute("data-copied-label", "已複製");
    expect(label).toHaveAttribute("aria-hidden", "true");

    await act(async () => {
      await i18n.changeLanguage("en");
    });

    expect(label).toHaveAttribute("data-copy-label", "Copy");
    expect(label).toHaveAttribute("data-copied-label", "Copied");
  });
});
