/** Why choices do not fit together, in one sentence (spec 04-02 §仲裁版面 第 19 條). */
import type { TFunction } from "i18next";

import type { Misfit } from "@/lib/final-answer";

import type { OutputType } from "../../answering/answer-blocks";
import { limitFor } from "../../answering/output-rules";
import { countText } from "../../numbers";

/**
 * The sentence for an item.
 *
 * @param code What is wrong.
 * @param output The item's output type with its settings.
 * @param t The words every page shares.
 */
export function misfitWords(
  code: Misfit["code"],
  output: OutputType,
  t: TFunction<"common">,
): string {
  const reason =
    code === "too_many"
      ? t("ruling.tooMany", { n: countText(limitFor(output)) })
      : t("ruling.overlap");
  return t("ruling.conflict", { reason });
}
