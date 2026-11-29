/**
 * The workspace-tab keys (workspace-tabs design D8; spec 07-02 §快捷鍵): read
 * from the physical key (`code`), only with Alt and without Ctrl or Meta,
 * never from an editable field, and only on desktop.
 */
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readTabShortcut, useTabShortcuts } from "./tab-shortcuts";

function keydown(init: KeyboardEventInit, target: EventTarget = document.body): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("readTabShortcut", () => {
  it.each([
    [
      { code: "Digit1", key: "1", altKey: true },
      { type: "switch", position: 1 },
    ],
    [
      { code: "Digit8", key: "8", altKey: true },
      { type: "switch", position: 8 },
    ],
    [
      { code: "Digit1", key: "¡", altKey: true },
      { type: "switch", position: 1 },
    ],
    [{ code: "KeyW", key: "∑", altKey: true }, { type: "close" }],
    [{ code: "KeyT", key: "ˇ", altKey: true, shiftKey: true }, { type: "reopen" }],
  ])("reads %j", (init, expected) => {
    expect(readTabShortcut(new KeyboardEvent("keydown", init))).toEqual(expected);
  });

  it.each([
    [{ code: "Digit9", altKey: true }],
    [{ code: "Digit1" }],
    [{ code: "Digit1", altKey: true, ctrlKey: true }],
    [{ code: "KeyW", altKey: true, metaKey: true }],
    [{ code: "KeyT", altKey: true }],
    [{ code: "KeyW", altKey: true, shiftKey: true }],
  ])("ignores %j", (init) => {
    expect(readTabShortcut(new KeyboardEvent("keydown", init))).toBeNull();
  });
});

describe("useTabShortcuts", () => {
  function handlers() {
    return { switchTo: vi.fn(), closeActive: vi.fn(), reopen: vi.fn() };
  }

  it("handles the keys on desktop and prevents only what it handles", () => {
    const calls = handlers();
    renderHook(() => {
      useTabShortcuts("desktop", calls);
    });

    const handled = keydown({ code: "Digit3", key: "3", altKey: true });
    keydown({ code: "KeyW", altKey: true });
    keydown({ code: "KeyT", altKey: true, shiftKey: true });
    const ignored = keydown({ code: "KeyA", altKey: true });

    expect(calls.switchTo).toHaveBeenCalledWith(3);
    expect(calls.closeActive).toHaveBeenCalledTimes(1);
    expect(calls.reopen).toHaveBeenCalledTimes(1);
    expect(handled.defaultPrevented).toBe(true);
    expect(ignored.defaultPrevented).toBe(false);
  });

  it.each([
    ["an input", "input"],
    ["a textarea", "textarea"],
    ["an editable region", "div"],
  ])("does nothing while focus is in %s", (_label, tag) => {
    const calls = handlers();
    renderHook(() => {
      useTabShortcuts("desktop", calls);
    });
    const field = document.createElement(tag);
    if (tag === "div") field.setAttribute("contenteditable", "true");
    document.body.append(field);

    const events = [
      keydown({ code: "Digit2", altKey: true }, field),
      keydown({ code: "KeyW", altKey: true }, field),
      keydown({ code: "KeyT", altKey: true, shiftKey: true }, field),
    ];

    expect(calls.switchTo).not.toHaveBeenCalled();
    expect(calls.closeActive).not.toHaveBeenCalled();
    expect(calls.reopen).not.toHaveBeenCalled();
    expect(events.map((event) => event.defaultPrevented)).toEqual([false, false, false]);
  });

  it("小螢幕不攔截頁籤快捷鍵", () => {
    const calls = handlers();
    renderHook(() => {
      useTabShortcuts("mobile", calls);
    });

    const event = keydown({ code: "Digit2", altKey: true });
    keydown({ code: "KeyW", altKey: true });

    expect(calls.switchTo).not.toHaveBeenCalled();
    expect(calls.closeActive).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});
