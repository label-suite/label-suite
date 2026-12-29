/**
 * The four keys of the workspace (spec 04-02 §鍵盤快捷鍵; annotation-workspace-open
 * ui-design §換一筆): each is kept from the browser first, then it is a press of
 * the button, or nothing.
 */
import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";

import { Button } from "@/components/ui/button";

import { useSampleShortcuts, type SampleShortcut } from "./use-sample-shortcuts";

interface PageProps {
  onStep: (by: -1 | 1) => void;
  first?: boolean;
  onSave?: () => void;
  onSubmit?: () => void;
  /** Neither of the two that write may be pressed. */
  off?: boolean;
  /** Told of a key whose button is off. */
  onOff?: (shortcut: SampleShortcut) => void;
  /** Something is open on top of the page. */
  overlay?: "dialog" | "alertdialog" | "menu" | "listbox";
}

function Page({ onStep, first = false, onSave, onSubmit, off = false, onOff, overlay }: PageProps) {
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  const submit = useRef<HTMLButtonElement>(null);
  useSampleShortcuts({ previous, next, save, submit }, onOff);
  return (
    <>
      <Button
        ref={previous}
        aria-disabled={first}
        onClick={() => {
          onStep(-1);
        }}
      >
        上一筆
      </Button>
      <Button
        ref={next}
        onClick={() => {
          onStep(1);
        }}
      >
        下一筆
      </Button>
      <Button ref={save} aria-disabled={off} onClick={onSave}>
        儲存草稿
      </Button>
      <Button ref={submit} aria-disabled={off} onClick={onSubmit}>
        送出標記
      </Button>
      <input aria-label="輸入框" />
      {overlay === undefined ? null : <div role={overlay}>開著</div>}
    </>
  );
}

/** Presses a key and says whether the browser was kept from its own action. */
function press(init: KeyboardEventInit, on: Element = document.body): boolean {
  const event = createEvent.keyDown(on, { bubbles: true, cancelable: true, ...init });
  fireEvent(on, event);
  return event.defaultPrevented;
}

const ON = { key: "ArrowRight", code: "ArrowRight", altKey: true };
const BACK = { key: "ArrowLeft", code: "ArrowLeft", altKey: true };

describe("四個快捷鍵真的有效", () => {
  it("Alt with an arrow is a press of 「下一筆」 or 「上一筆」, and never the browser's history", () => {
    const onStep = vi.fn();
    render(<Page onStep={onStep} />);

    expect(press(ON)).toBe(true);
    expect(press(BACK)).toBe(true);
    expect(onStep.mock.calls).toEqual([[1], [-1]]);
  });

  it.each([
    ["Ctrl+S", { key: "s", code: "KeyS", ctrlKey: true }, [1, 0]],
    ["Cmd+S", { key: "s", code: "KeyS", metaKey: true }, [1, 0]],
    ["Ctrl+Enter", { key: "Enter", code: "Enter", ctrlKey: true }, [0, 1]],
    ["Cmd+Enter", { key: "Enter", code: "Enter", metaKey: true }, [0, 1]],
  ] as const)(
    "%s is a press of its button once, and nothing while that is off",
    (_name, keys, times) => {
      const [onSave, onSubmit] = [vi.fn(), vi.fn()];
      const calls = () => [onSave.mock.calls.length, onSubmit.mock.calls.length];
      const page = { onStep: vi.fn(), onSave, onSubmit };
      const { rerender } = render(<Page {...page} />);

      expect(press(keys)).toBe(true);
      expect(press({ ...keys, repeat: true })).toBe(true);
      expect(calls()).toEqual(times);
      rerender(<Page {...page} off />);
      expect(press(keys)).toBe(true);
      expect(calls()).toEqual(times);
    },
  );

  it("works while the focus is in a field, and does not take the focus away", () => {
    const onStep = vi.fn();
    render(<Page onStep={onStep} />);
    const field = screen.getByRole("textbox");
    field.focus();

    expect(press(ON, field)).toBe(true);
    expect(onStep).toHaveBeenCalledExactlyOnceWith(1);
    expect(field).toHaveFocus();
  });
});

describe("[04-02-S30] 首筆的方向鍵無作用", () => {
  it("does nothing where the button is off, but still keeps the browser from going back", () => {
    const onStep = vi.fn();
    render(<Page onStep={onStep} first />);

    expect(press(BACK)).toBe(true);
    expect(onStep).not.toHaveBeenCalled();
  });
});

describe("按鈕停用時", () => {
  const SAVE = { key: "s", code: "KeyS", ctrlKey: true };

  it("tells which key it was, once for a press, and presses nothing", () => {
    const [onOff, onSave] = [vi.fn(), vi.fn()];
    render(<Page onStep={vi.fn()} onSave={onSave} off onOff={onOff} />);

    expect(press(SAVE)).toBe(true);
    expect(press({ ...SAVE, repeat: true })).toBe(true);
    expect(onOff.mock.calls).toEqual([["save"]]);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("tells nothing of a button that is on, and nothing under a dialog", () => {
    const onOff = vi.fn();
    const { rerender } = render(<Page onStep={vi.fn()} onOff={onOff} />);
    press(SAVE);
    rerender(<Page onStep={vi.fn()} off onOff={onOff} overlay="dialog" />);
    press(SAVE);

    expect(onOff).not.toHaveBeenCalled();
  });
});

describe("輸入法組字中", () => {
  const KEYS = [
    ["Alt+→", ON],
    ["Alt+←", BACK],
    ["Ctrl+S", { key: "s", code: "KeyS", ctrlKey: true }],
    ["Cmd+Enter", { key: "Enter", code: "Enter", metaKey: true }],
  ] as const;

  it.each(KEYS)("leaves %s to the input method while it composes", (_name, keys) => {
    const onStep = vi.fn();
    render(<Page onStep={onStep} />);
    const field = screen.getByRole("textbox");
    field.focus();

    expect(press({ ...keys, isComposing: true }, field)).toBe(false);
    // Safari's last one says so only by its key code.
    const last = createEvent.keyDown(field, { bubbles: true, cancelable: true, ...keys });
    Object.defineProperty(last, "keyCode", { value: 229 });
    fireEvent(field, last);
    expect(last.defaultPrevented).toBe(false);
    expect(onStep).not.toHaveBeenCalled();
  });
});

describe("其他情況", () => {
  it("按住只算一次: a key held down moves one item, and stays kept from the browser", () => {
    const onStep = vi.fn();
    render(<Page onStep={onStep} />);

    press(ON);
    for (let time = 0; time < 5; time += 1) expect(press({ ...ON, repeat: true })).toBe(true);
    expect(onStep).toHaveBeenCalledTimes(1);
  });

  it.each(["dialog", "alertdialog", "menu", "listbox"] as const)(
    "對話框開著時只攔下: with a %s open nothing moves",
    (overlay) => {
      const onStep = vi.fn();
      render(<Page onStep={onStep} overlay={overlay} />);

      expect(press(ON)).toBe(true);
      expect(onStep).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["an arrow alone", { key: "ArrowRight", code: "ArrowRight" }],
    ["Alt+Shift+arrow", { ...ON, shiftKey: true }],
    ["Ctrl+Alt+arrow", { ...ON, ctrlKey: true }],
    ["Enter alone", { key: "Enter", code: "Enter" }],
    ["S alone", { key: "s", code: "KeyS" }],
    ["Ctrl+Shift+S", { key: "S", code: "KeyS", ctrlKey: true, shiftKey: true }],
  ])("%s is none of its business", (_name, keys) => {
    const onStep = vi.fn();
    render(<Page onStep={onStep} />);

    expect(press(keys)).toBe(false);
    expect(onStep).not.toHaveBeenCalled();
  });

  it("lets go of the keys once the page is gone", () => {
    const { unmount } = render(<Page onStep={vi.fn()} />);
    unmount();

    expect(press(ON)).toBe(false);
  });
});
