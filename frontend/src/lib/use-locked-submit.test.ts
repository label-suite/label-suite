import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { createElement, type KeyboardEvent } from "react";
import { describe, expect, it, vi } from "vitest";

import { closeEvents, useLockedSubmit, type LockedSubmitOutcome } from "./use-locked-submit";

interface PendingWrite {
  write: () => Promise<LockedSubmitOutcome>;
  finish: (outcome: LockedSubmitOutcome) => Promise<void>;
  calls: () => number;
}

/** A write that stays in flight until the test finishes it. */
function pendingWrite(): PendingWrite {
  let settle: (outcome: LockedSubmitOutcome) => void = () => undefined;
  const write = vi.fn(
    () =>
      new Promise<LockedSubmitOutcome>((resolve) => {
        settle = resolve;
      }),
  );
  return {
    write,
    calls: () => write.mock.calls.length,
    finish: async (outcome) => {
      await act(async () => {
        settle(outcome);
        await Promise.resolve();
      });
    },
  };
}

function cancelable(): Event {
  return new Event("pointerdown", { cancelable: true });
}

/** Presses Esc on an element that takes `onKeyDown`, then removes it. */
function pressEscape(onKeyDown: (event: KeyboardEvent) => void): void {
  const view = render(createElement("div", { role: "dialog", tabIndex: -1, onKeyDown }));
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  view.unmount();
}

describe("useLockedSubmit", () => {
  it("sends once when the submit is pressed twice before the dialog re-renders", async () => {
    const pending = pendingWrite();
    const { result } = renderHook(() => useLockedSubmit(vi.fn()));
    const { run } = result.current;

    await act(async () => {
      void run(pending.write);
      void run(pending.write);
      await Promise.resolve();
    });

    expect(pending.calls()).toBe(1);
    expect(result.current.submitting).toBe(true);
    await pending.finish("keep");
  });

  it("closes the dialog when the write says close", async () => {
    const onClose = vi.fn();
    const pending = pendingWrite();
    const { result } = renderHook(() => useLockedSubmit(onClose));

    await act(async () => {
      void result.current.run(pending.write);
      await Promise.resolve();
    });
    await pending.finish("close");

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("unlocks, refocuses the submit button and accepts a new submit when the write keeps the dialog", async () => {
    const onClose = vi.fn();
    const first = pendingWrite();
    const second = pendingWrite();
    const button = document.createElement("button");
    document.body.append(button);
    const { result } = renderHook(() => useLockedSubmit(onClose));
    result.current.submitRef.current = button;

    await act(async () => {
      void result.current.run(first.write);
      await Promise.resolve();
    });
    await first.finish("keep");

    expect(onClose).not.toHaveBeenCalled();
    expect(result.current.submitting).toBe(false);
    expect(document.activeElement).toBe(button);

    await act(async () => {
      void result.current.run(second.write);
      await Promise.resolve();
    });
    expect(second.calls()).toBe(1);
    await second.finish("keep");
    button.remove();
  });
});

describe("closeEvents", () => {
  it("blocks Esc and a click outside while sending", () => {
    const onClose = vi.fn();
    const events = closeEvents({ submitting: true, onClose, returnFocus: null, maskCloses: true });

    const escape = new globalThis.KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    events.onEscapeKeyDown(escape);
    pressEscape(events.onKeyDown);
    const outside = cancelable();
    events.onPointerDownOutside(outside);

    expect(escape.defaultPrevented).toBe(true);
    expect(outside.defaultPrevented).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes on Esc when nothing is sending, and keeps a click outside per maskCloses", () => {
    const onClose = vi.fn();
    const masked = closeEvents({
      submitting: false,
      onClose,
      returnFocus: null,
      maskCloses: false,
    });
    const open = closeEvents({ submitting: false, onClose, returnFocus: null, maskCloses: true });

    pressEscape(masked.onKeyDown);
    const blocked = cancelable();
    masked.onPointerDownOutside(blocked);
    const allowed = cancelable();
    open.onPointerDownOutside(allowed);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(blocked.defaultPrevented).toBe(true);
    expect(allowed.defaultPrevented).toBe(false);
  });

  it("returns focus to the opener on close", () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    const events = closeEvents({
      submitting: false,
      onClose: vi.fn(),
      returnFocus: opener,
      maskCloses: true,
    });
    const closing = new Event("focusout", { cancelable: true });

    events.onCloseAutoFocus(closing);

    expect(closing.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
