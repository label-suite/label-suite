/** What an exception is called in a list of several (spec 04-02 §例外處置畫面的外殼 第 8 條). */
import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import { personName } from "./exception-rules";
import type { UnsavedException } from "./unsaved-exceptions";

/**
 * 「s-1 · 王小明 · 實體辨識」, for a page that has no words of its own.
 *
 * @param outputTypes The task's output types with their names in the language of now.
 */
export function useExceptionName(
  outputTypes: readonly { key: string; name: string }[],
): (exception: UnsavedException) => string {
  const { t } = useTranslation("annotationWorkspace");
  return useCallback(
    ({ sampleId, annotator, outputType }) =>
      [
        sampleId,
        personName(annotator, t),
        outputTypes.find(({ key }) => key === outputType)?.name ?? outputType,
      ].join(" · "),
    [outputTypes, t],
  );
}
