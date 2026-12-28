/**
 * Selection snapping (spec task-label-config 「選取吸附只影響落點」): `word`
 * widens a drag to the word boundaries around it; without `Intl.Segmenter` the
 * drag lands where it was, and the setting is never rewritten.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { snapSelection } from "./snap-selection";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("snapSelection", () => {
  it("keeps a character selection as dragged", () => {
    expect(
      snapSelection("hello brave world", { segment: null, start: 7, end: 9 }, "character", "en"),
    ).toEqual({
      segment: null,
      start: 7,
      end: 9,
    });
  });

  it("widens a word selection to the words around its ends", () => {
    expect(
      snapSelection("hello brave world", { segment: null, start: 7, end: 13 }, "word", "en"),
    ).toEqual({
      segment: null,
      start: 6,
      end: 17,
    });
  });

  it("leaves a selection already on word boundaries alone", () => {
    expect(
      snapSelection("hello brave world", { segment: null, start: 6, end: 11 }, "word", "en"),
    ).toEqual({
      segment: null,
      start: 6,
      end: 11,
    });
  });

  it("吸附到詞界後位置仍以字元計: a word after two emoji keeps its place in characters", () => {
    expect(
      snapSelection(
        "\u{1F44D}\u{1F3FD} hello brave \u{1F600} world",
        { segment: null, start: 10, end: 18 },
        "word",
        "en",
      ),
    ).toEqual({ segment: null, start: 9, end: 22 });
  });

  it("環境判斷不出詞界就退回不吸附: falls back to no snapping without Intl.Segmenter, and the setting stays word", () => {
    vi.stubGlobal("Intl", { ...Intl, Segmenter: undefined });
    const setting = "word";

    expect(
      snapSelection("hello brave world", { segment: null, start: 2, end: 5 }, setting, "en"),
    ).toEqual({
      segment: null,
      start: 2,
      end: 5,
    });
    expect(setting).toBe("word");
  });

  it("falls back to no snapping when the segmenter cannot be built", () => {
    function Broken(): never {
      throw new RangeError("unsupported");
    }
    vi.stubGlobal("Intl", { ...Intl, Segmenter: Broken });

    expect(
      snapSelection("hello brave world", { segment: null, start: 2, end: 5 }, "word", "en"),
    ).toEqual({
      segment: null,
      start: 2,
      end: 5,
    });
  });

  it.each(["character", "word"])("keeps the text the selection is in: %s", (unit) => {
    expect(
      snapSelection("hello brave world", { segment: 1, start: 6, end: 11 }, unit, "en"),
    ).toEqual({ segment: 1, start: 6, end: 11 });
  });
});
