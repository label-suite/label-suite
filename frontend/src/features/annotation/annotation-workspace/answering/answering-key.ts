import type { OutputType } from "./answer-blocks";

/**
 * Tells one answering from another: the item, and what the settings hold. A
 * task that was republished with other labels starts over, because the old
 * answer does not fit; the names that follow the interface language do not
 * count, so changing it keeps what is marked (annotation-answering design D5).
 *
 * @param sample The item.
 * @param outputs The task's output types.
 * @param itemNames The names of a pair's texts.
 */
export function answeringKey(
  sample: string,
  outputs: readonly OutputType[],
  itemNames: readonly string[],
): string {
  return JSON.stringify([sample, outputs.map((output) => ({ ...output, name: "" })), itemNames]);
}
