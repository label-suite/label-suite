/** Why the side he takes does not fit, in one sentence (spec 04-02 §最終例外池 第 12 條). */
import type { TFunction } from "i18next";

import type { Misfit } from "@/lib/final-answer";

import { misfitWords } from "../review/arbitration/misfit-words";
import type { KeptException } from "./unsaved-exceptions";

/** The sentence, which every page shares; empty for an output type the task does not have. */
export function misfitOf(
  { content, outputTypes }: KeptException,
  code: Misfit["code"],
  t: TFunction<"common">,
): string {
  const type = content.items[content.openItem]?.outputType;
  const output = outputTypes.find(({ key }) => key === type);
  return output === undefined ? "" : misfitWords(code, output, t);
}
