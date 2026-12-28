/** How a unit and its annotator are called (annotation-review-unit ui-design §左欄, §字面). */
import type { TFunction } from "i18next";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import type { ReviewAnnotatorData } from "@/api/generated/label-suite.schemas";

import type { UnitTitle } from "./review-snapshot";

/** Calls an annotator by name, with the code that tells two of one name apart; a deleted account has only that. */
export function annotatorName(
  { name, code }: ReviewAnnotatorData,
  t: TFunction<"annotationWorkspace">,
): string {
  if (name === null) return t("review.deleted", { code: code ?? "" });
  return code === null ? name : t("review.nameWithCode", { name, code });
}

/** 「s-1 · 王小明」; without an annotator only what the item is called. */
export function unitName(
  { sampleId, annotator }: UnitTitle,
  t: TFunction<"annotationWorkspace">,
): string {
  if (annotator === null) return sampleId;
  return t("review.unit", { sample: sampleId, annotator: annotatorName(annotator, t) });
}

/** {@link unitName} in the interface language, for a page that has no words of its own. */
export function useUnitName(): (title: UnitTitle) => string {
  const { t } = useTranslation("annotationWorkspace");
  return useCallback((title) => unitName(title, t), [t]);
}
