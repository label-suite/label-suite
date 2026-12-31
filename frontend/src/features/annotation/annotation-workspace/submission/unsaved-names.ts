/** How what is not saved is named before a tab is closed (spec 04-02 §決策草稿 第 10 條). */
import type { TFunction } from "i18next";

import { countText } from "../numbers";
import type { UnsavedItem } from "./unsaved-answers";

/** How many items are named; more of them are only counted. */
const MOST_NAMED = 5;

/** The first items by name, and that there are more. */
export function unsavedNames(
  items: readonly UnsavedItem[],
  t: TFunction<"annotationWorkspace">,
): string {
  const named = items
    .slice(0, MOST_NAMED)
    .map(
      ({ position, name }) =>
        name ?? t("unsaved.item", { position: position === null ? "?" : countText(position) }),
    )
    .join(t("unsaved.separator"));
  return items.length > MOST_NAMED ? `${named}${t("unsaved.more")}` : named;
}
