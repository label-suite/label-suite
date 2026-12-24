import { describe, expect, it } from "vitest";

import { headingAnchors } from "./heading-anchors";

describe("the anchors of the headings", () => {
  it("固定的例子: keeps letters and numbers, and has a name for a heading without any", () => {
    expect(headingAnchors(["正向（positive）的判準", "Bold Title", "!!!"])).toEqual([
      "正向-positive-的判準",
      "bold-title",
      "section",
    ]);
  });

  it("[04-02-S57] 錨點穩定: the same guidelines give the same anchors, also below a new heading", () => {
    const texts = ["判準", "Edge cases", "判準"];

    const first = headingAnchors(texts);

    expect(headingAnchors(texts)).toEqual(first);
    expect(headingAnchors(["前言", ...texts])).toEqual(["前言", ...first]);
  });

  it("[04-02-S58] 同名標題錨點不撞: counts on until the anchor is free", () => {
    expect(headingAnchors(["判準", "判準", "判準-2"])).toEqual(["判準", "判準-2", "判準-2-2"]);
    expect(headingAnchors(["判準-2", "判準", "判準"])).toEqual(["判準-2", "判準", "判準-3"]);
  });

  it("takes a letter written in two characters for the one it is", () => {
    expect(headingAnchors(["Café", "Café"])).toEqual(["café", "café-2"]);
  });

  it("makes English letters small, and leaves those of every other script", () => {
    expect(headingAnchors(["ABC Xyz", "ΑΒΓ", "Правила", "École", "İstanbul", "ＡＢ"])).toEqual([
      "abc-xyz",
      "ΑΒΓ",
      "Правила",
      "École",
      "İstanbul",
      "ＡＢ",
    ]);
  });

  it("is not confused by the names every object has", () => {
    expect(headingAnchors(["constructor", "__proto__"])).toEqual(["constructor", "proto"]);
  });
});
