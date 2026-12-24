/** The dialogue the tests of the span controls mark up, and the words a page gives with it. */
import { screen, within } from "@testing-library/react";

import type { DialogueWords } from "./dialogue-sources";
import type { SourceItem, SourceTurn } from "./source-text";

/** The page's words, as the annotation workspace says them. */
export const WORDS: DialogueWords = {
  empty: "沒有內容",
  crossTurn: "無法跨發言標記，請在同一則發言內選取",
  ambiguous: "選取的文字在這則發言中出現多次，無法判定位置，請改選更長的片段",
  view: "對話串的顯示方式",
  showMarks: "顯示已標實體",
  showPlain: "純文字",
  selected: (text) => `已選取「${text}」`,
};

/** A dialogue of these texts; its numbers begin at 0, as a dataset's may. */
export function dialogueOf(
  texts: readonly string[],
  given: Readonly<Record<number, Partial<SourceTurn>>> = {},
): SourceItem[] {
  return texts.map((text, segment) => ({
    segment,
    name: null,
    source: { kind: "text", text },
    turn: {
      number: String(segment),
      speaker: segment % 2 === 0 ? "王小明" : "Lin",
      indented: false,
      ...given[segment],
    },
  }));
}

/** The row of turn `index`, from 0. */
export function rowOf(index: number): HTMLElement {
  const row = screen.getAllByTestId("dialogue-thread-row")[index];
  if (row === undefined) throw new Error(`no turn ${String(index)}`);
  return row;
}

/** The text of turn `index`. */
export function turnText(index: number): HTMLElement {
  return within(rowOf(index)).getByTestId("dialogue-text");
}
