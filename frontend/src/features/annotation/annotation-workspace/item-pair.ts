/**
 * The texts of an item (annotation-answering ui-design §中欄由上而下「配對」):
 * their small titles, and which of a pair has nothing in it. The names come with
 * the task, so whether there are any says whether the item is a pair; nothing
 * here looks at the input type (Hard Rule 5).
 */
import type { ItemFieldData } from "@/api/generated/label-suite.schemas";

/** The item's own texts, in the task's order; a segment is the index in this list. */
export function inputFields(fields: readonly ItemFieldData[]): ItemFieldData[] {
  return fields.filter(({ role }) => role === "input");
}

/**
 * The small title of each text of a pair: the task's name for it, or the
 * field's own when that is blank (S76). Empty for an item that is not a pair.
 *
 * @param inputs The item's texts, from {@link inputFields}.
 * @param itemNames The names the task gives; empty when it is not a pair.
 */
export function segmentNames(
  inputs: readonly ItemFieldData[],
  itemNames: readonly string[],
): string[] {
  if (itemNames.length === 0) return [];
  return inputs.map(({ name }, segment) => {
    const given = itemNames[segment] ?? "";
    return given.trim() === "" ? name : given;
  });
}

/** The fields of a pair that have no content (S75); empty for an item that is not a pair. */
export function missingInputs(
  inputs: readonly ItemFieldData[],
  itemNames: readonly string[],
): string[] {
  if (itemNames.length === 0) return [];
  return inputs.filter(({ text }) => text.trim() === "").map(({ name }) => name);
}
