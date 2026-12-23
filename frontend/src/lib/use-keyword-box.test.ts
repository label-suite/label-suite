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
    /** The input method opens its candidates. */
    compose: () => {
      act(() => {
        view.result.current.composition.onCompositionStart();
      });
    },
    /** The input method closes, leaving `text` in the input. */
    settle: (text: string) => {
      act(() => {
        view.result.current.composition.onCompositionEnd({ currentTarget: { value: text } });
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
    arrive("");
    type("z");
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
    arrive("");
    type("z");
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

describe("useKeywordBox while an input method is choosing a word", () => {
  it("選字超過停頓的時間也不套用: neither the open letters nor the pause that ran before them", () => {
    const { apply, box, type, compose, pause } = boxAt("");
    type("a");
    compose();
    type("aㄊ");
    type("aㄊㄞ");
    pause(SEARCH_DELAY_MS * 3);
    expect(apply).not.toHaveBeenCalled();
    expect(box()).toMatchObject({ text: "aㄊㄞ", keyword: "a" });
  });

  it("選定後才開始算停頓，只套用一次: whether the last input event comes before or after the end", () => {
    const { apply, box, type, compose, settle, pause, arrive } = boxAt("");
    compose();
    type("ㄊㄞ");
    pause();
    type("台");
    settle("台");
    type("台");
    pause(SEARCH_DELAY_MS - 1);
    expect(apply).not.toHaveBeenCalled();
    pause(1);
    arrive("台");
    pause();
    expect(apply.mock.calls).toEqual([["台"]]);
    expect(box().text).toBe("台");
  });

  it("選字中網址從外面變了不改框裡的字, and another condition then carries the keyword of the address", () => {
    const { apply, box, type, compose, settle, pause, arrive } = boxAt("old");
    compose();
    type("oldㄒㄧ");
    arrive("other");
    expect(box()).toMatchObject({ text: "oldㄒㄧ", keyword: "other" });
    settle("old新");
    pause();
    expect(apply.mock.calls).toEqual([["old新"]]);
  });

  it("does not bring back the text from before the word when the filters are cleared", () => {
    const { box, type, compose, note, arrive } = boxAt("old");
    compose();
    type("oldㄒㄧ");
    note("");
    type("");
    arrive("");
    expect(box()).toMatchObject({ text: "", keyword: "" });
  });

  it("cuts the text to the limit once the word is chosen, not while it is being chosen", () => {
    const { box, type, compose, settle } = boxAt("", 3);
    type("abc");
    compose();
    type("abcㄒㄧ");
    expect(box()).toMatchObject({ text: "abcㄒㄧ", keyword: "abc" });
    settle("abc新");
    expect(box()).toMatchObject({ text: "abc", keyword: "abc" });
  });
});
