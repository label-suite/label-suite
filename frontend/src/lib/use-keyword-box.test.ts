/**
 * The search box shared by the task list and the user management
 * (list-page-stays-mounted system-design §搜尋框). The address is a value the
 * test sets, so a case can type between a write and the address that answers it.
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SEARCH_DELAY_MS, isWordAsTyped, useKeywordBox } from "./use-keyword-box";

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
    /** The input method now has `word` open and the input holds `text`, in the browser's order. */
    open: (word: string, text: string) => {
      act(() => {
        view.result.current.composition.onCompositionUpdate({ data: word });
      });
      act(() => {
        view.result.current.setText(text);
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

  it("does not write a keyword of the address back shorter, as the page may count otherwise", () => {
    const { apply, box, pause } = boxAt("😀".repeat(8), 10);
    pause();
    expect(box()).toMatchObject({ text: "😀".repeat(8), keyword: "😀".repeat(8) });
    expect(apply).not.toHaveBeenCalled();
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

describe("isWordAsTyped", () => {
  it.each([
    ["ㄊㄞ", false, "Bopomofo"],
    ["ㄊㄞˊ", false, "Bopomofo with its tone"],
    ["たい", false, "hiragana"],
    ["タイ", false, "katakana"],
    ["한", true, "a whole Korean syllable"],
    ["한국", true, "whole Korean syllables"],
    ["ㅎ", false, "a Korean letter"],
    ["한ㄱ", false, "a syllable and a letter"],
    ["日月", false, "Cangjie, Han characters"],
    ["nihao", true, "Pinyin"],
    ["ni好", false, "Pinyin chosen in part"],
    ["apple", true, "an English word"],
    ["apple-2", true, "with a digit and a mark"],
    ["don't", true, "with an apostrophe"],
    ["café", true, "an accented letter"],
    ["cafe\u0301", true, "an accent of its own"],
    ["", true, "nothing open"],
  ])("%j is %s: %s", (word, expected) => {
    expect(isWordAsTyped(word)).toBe(expected);
  });
});

describe("useKeywordBox with a word that is open but already what it says", () => {
  it("applies an English word that stays open after the pause, once for each pause", () => {
    const { apply, box, compose, open, settle, pause, arrive } = boxAt("");
    compose();
    open("appl", "appl");
    pause(SEARCH_DELAY_MS - 1);
    open("apple", "apple");
    pause(SEARCH_DELAY_MS - 1);
    expect(apply).not.toHaveBeenCalled();
    pause(1);
    arrive("apple");
    expect(box()).toMatchObject({ text: "apple", keyword: "apple" });
    open("apples", "apples");
    pause();
    arrive("apples");
    settle("apples");
    pause();
    expect(apply.mock.calls).toEqual([["apple"], ["apples"]]);
  });

  it("judges the open word, not the rest of the box", () => {
    const { apply, compose, open, pause, arrive } = boxAt("台灣 ");
    compose();
    open("tea", "台灣 tea");
    pause();
    arrive("台灣 tea");
    compose();
    open("ㄊ", "台灣 teaㄊ");
    pause(SEARCH_DELAY_MS * 3);
    expect(apply.mock.calls).toEqual([["台灣 tea"]]);
  });

  it("waits again once the letters turn into characters, keeping what was applied", () => {
    const { apply, box, compose, open, settle, pause, arrive } = boxAt("");
    compose();
    open("nihao", "nihao");
    pause();
    arrive("nihao");
    open("你好", "你好");
    pause(SEARCH_DELAY_MS * 3);
    expect(box()).toMatchObject({ text: "你好", keyword: "nihao" });
    settle("你好");
    pause();
    expect(apply.mock.calls).toEqual([["nihao"], ["你好"]]);
  });

  it("applies the rest when the open word is emptied, and nothing when a chosen word is opened again", () => {
    const { apply, box, type, compose, open, settle, pause } = boxAt("台");
    compose();
    open("台", "台");
    pause();
    settle("台");
    pause();
    expect(apply).not.toHaveBeenCalled();
    type("台a");
    compose();
    open("ㄊ", "台aㄊ");
    pause();
    expect(apply).not.toHaveBeenCalled();
    open("", "台a");
    pause();
    expect(apply.mock.calls).toEqual([["台a"]]);
    expect(box().text).toBe("台a");
  });
});

describe("useKeywordBox with a word open while something else would change the text", () => {
  /** An open `word` after "old ", and the address changed to "other" under it. */
  function changedUnder(word: string) {
    const view = boxAt("old");
    view.type("old ");
    view.compose();
    view.open(word, `old ${word}`);
    view.arrive("other");
    view.pause(SEARCH_DELAY_MS * 3);
    expect(view.box()).toMatchObject({ text: `old ${word}`, keyword: "other" });
    expect(view.apply).not.toHaveBeenCalled();
    return view;
  }

  describe.each([
    ["the last change comes before the end", false],
    ["the last change comes after the end", true],
  ])("when %s", (_name, changeAfter) => {
    it.each([
      ["apple", "apple"],
      ["apple", "apples"],
      ["한", "한국"],
      ["ㄊㄞ", "台"],
    ])("keeps the text and applies it once when an open %s is chosen as %s", (word, chosen) => {
      const { apply, box, type, settle, pause, arrive } = changedUnder(word);
      const text = `old ${chosen}`;
      if (!changeAfter) type(text);
      settle(text);
      if (changeAfter) type(text);
      expect(box().text).toBe(text);
      pause();
      arrive(text);
      pause();
      expect(apply.mock.calls).toEqual([[text]]);
      expect(box().text).toBe(text);
    });

    it.each(["apple", "한", "ㄊㄞ"])(
      "keeps the rest of the text and applies it once when an open %s is given up",
      (word) => {
        const { apply, box, type, settle, pause, arrive } = changedUnder(word);
        if (!changeAfter) type("old ");
        settle("old ");
        if (changeAfter) type("old ");
        expect(box().text).toBe("old ");
        pause();
        arrive("old");
        pause();
        expect(apply.mock.calls).toEqual([["old"]]);
        expect(box().text).toBe("old ");
      },
    );
  });

  it("leaves the text alone when the address changes to the very text that is open", () => {
    const { apply, box, compose, open, settle, pause, arrive } = boxAt("");
    compose();
    open("apple", "apple");
    arrive("apple");
    settle("apple");
    pause();
    expect(box().text).toBe("apple");
    expect(apply).not.toHaveBeenCalled();
  });

  it("does not cut an open English word at the limit, only the keyword and the chosen word", () => {
    const { apply, box, type, compose, open, settle, pause } = boxAt("", 200);
    const start = "x".repeat(197);
    type(start);
    compose();
    open("apple", `${start}apple`);
    expect(box().text).toBe(`${start}apple`);
    pause();
    expect(apply.mock.calls).toEqual([[`${start}app`]]);
    settle(`${start}apple`);
    expect(box().text).toBe(`${start}app`);
  });
});
