/**
 * The search box shared by the task list and the user management
 * (list-page-stays-mounted system-design §搜尋框). The address is a value the
 * test sets, so a case can type between a write and the address that answers it.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SEARCH_DELAY_MS, useKeywordBox } from "./use-keyword-box";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

/** A box over the applied keyword `applied`. */
function boxAt(applied: string, maxLength?: number) {
  const apply = vi.fn<(keyword: string) => void>();
  const view = renderHook(
    (props: { applied: string }) => useKeywordBox({ applied: props.applied, apply, maxLength }),
    { initialProps: { applied } },
  );
  return {
    apply,
    box: () => view.result.current,
    type: (text: string) => {
      act(() => {
        view.result.current.setText(text);
      });
    },
    note: (keyword?: string) => {
      act(() => {
        view.result.current.noteWrite(keyword);
      });
    },
    /** The address now holds `keyword`. */
    arrive: (keyword: string) => {
      view.rerender({ applied: keyword });
    },
    pause: (ms = SEARCH_DELAY_MS) => {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    },
  };
}

describe("useKeywordBox", () => {
  it("applies the text once it has paused, starting the pause anew with every letter", () => {
    const { apply, type, pause } = boxAt("");
    type("a");
    pause(SEARCH_DELAY_MS - 1);
    type("ab");
    pause(SEARCH_DELAY_MS - 1);
    expect(apply).not.toHaveBeenCalled();
    pause(1);
    expect(apply.mock.calls).toEqual([["ab"]]);
  });

  it("keeps what is typed between a write and the address that answers it, and applies it next", () => {
    const { apply, box, type, pause, arrive } = boxAt("");
    type("ab");
    pause();
    type("abc");
    arrive("ab");
    expect(box().text).toBe("abc");
    pause();
    expect(apply.mock.calls).toEqual([["ab"], ["abc"]]);
  });

  it("keeps the space at the end in the box and leaves it out of the keyword", () => {
    const { apply, box, type, pause, arrive } = boxAt("");
    type("news ");
    pause();
    arrive("news");
    expect(apply.mock.calls).toEqual([["news"]]);
    expect(box()).toMatchObject({ text: "news ", keyword: "news" });
    type("news item");
    expect(box().text).toBe("news item");
  });

  it("shows a keyword that changed from outside, dropping the waiting text", () => {
    const { apply, box, type, pause, arrive } = boxAt("old");
    type("older");
    arrive("other");
    expect(box().text).toBe("other");
    pause();
    expect(apply).not.toHaveBeenCalled();
  });

  it("shows a keyword it wrote itself when the address comes back to it later", () => {
    const { box, type, pause, arrive } = boxAt("");
    type("ab");
    pause();
    arrive("ab");
    type("abc");
    pause();
    arrive("abc");
    type("abcd");
    arrive("ab");
    expect(box().text).toBe("ab");
  });

  it("does so too when only a filter or the page changed in between", () => {
    const { box, type, pause, note, arrive } = boxAt("");
    type("ab");
    pause();
    arrive("ab");
    // A page change that carries the keyword the address has already.
    note();
    type("abc");
    pause();
    arrive("abc");
    type("abcd");
    arrive("ab");
    expect(box().text).toBe("ab");
  });

  it("forgets an earlier write when the next one carries the keyword of the address", () => {
    const { box, type, note, arrive } = boxAt("ab");
    type("abc");
    note();
    // Changed back before the first write landed: the address stays at "ab".
    type("ab");
    note();
    type("x");
    arrive("abc");
    expect(box().text).toBe("abc");
  });

  it("keeps what is typed right after the filters were cleared", () => {
    const { box, type, note, arrive } = boxAt("old");
    note("");
    type("");
    type("n");
    arrive("");
    expect(box().text).toBe("n");
  });

  it("holds at most the page's limit, or any length without one", () => {
    const long = "x".repeat(12);
    const limited = boxAt("", 10);
    limited.type(long);
    expect(limited.box()).toMatchObject({ text: "x".repeat(10), keyword: "x".repeat(10) });
    const free = boxAt("");
    free.type(long);
    expect(free.box()).toMatchObject({ text: long, keyword: long });
  });

  it("never changes the text of an input method still composing", () => {
    const { apply, box, type, pause, arrive } = boxAt("");
    type("ㄒ");
    type("ㄒㄧ");
    pause();
    arrive("ㄒㄧ");
    expect(apply.mock.calls).toEqual([["ㄒㄧ"]]);
    expect(box().text).toBe("ㄒㄧ");
    type("ㄒㄧㄣ");
    arrive("ㄒㄧ");
    expect(box().text).toBe("ㄒㄧㄣ");
    type("新");
    expect(box().text).toBe("新");
  });
});
