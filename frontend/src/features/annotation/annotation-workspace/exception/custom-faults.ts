/**
 * What is wrong with an answer a project leader wrote, in the words of an
 * annotator's own (annotation-submission ui-design §送出被擋). The errors have a
 * place and a code only, so the words come from the answer on the page.
 */
import type { TFunction } from "i18next";

import { faultsOf, noticeOfFaults, type OutputFault } from "../submission/answer-faults";
import type { AnswerError } from "../submission/check-sent-answer";
import type { CustomError } from "./custom-check";
import type { KeptException } from "./unsaved-exceptions";

/** The same place in an answer that has this output type alone. */
function asAnnotators({ field, code }: CustomError): AnswerError {
  return {
    field: field.replace(/^customAnswer/, "outputs.0"),
    // An empty control cannot make either, so there are no words for how it came about.
    code: code === "place_required" || code === "not_connectable" ? "invalid_shape" : code,
  };
}

/** What each fault says at the control, and the one notice of all of them. */
export function faultsOfCustom(
  errors: readonly CustomError[],
  { content, outputTypes, item, custom }: KeptException,
  t: TFunction<"annotationWorkspace">,
): { faults: ReadonlyMap<string, OutputFault>; notice: { message: string; description?: string } } {
  const type = content.items[content.openItem]?.outputType;
  const outputs = outputTypes.filter(({ key }) => key === type);
  const found = errors.map(asAnnotators);
  const faults = faultsOf(found, outputs, custom === null ? [] : [custom], item, t);
  return { faults, notice: noticeOfFaults(found, faults, item, t) };
}
