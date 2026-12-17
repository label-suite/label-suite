import { useTranslation } from "react-i18next";

import { guidelineLength, guidelineTextTooLong } from "./attachment-rules";
import type { GuidelinesState } from "./task-new-guidelines-store";

/**
 * The sentence for a guideline text over its limit, or null within it (C2):
 * the same sentence goes under the field and in the banner.
 */
export function useGuidelineTextMessage(
  format?: (count: number, max: number) => string,
): (text: string, max: number) => string | null {
  const { t } = useTranslation("taskNew");
  return (text, max) => {
    if (!guidelineTextTooLong(text, max)) return null;
    const count = guidelineLength(text);
    return format === undefined ? t("guidelines.tooLong", { max, count }) : format(count, max);
  };
}

/** The first group's sentence over its limit, for the banner; null when both fit. */
export function useFirstGuidelineMessage(guidelines: GuidelinesState, max: number): string | null {
  const messageOf = useGuidelineTextMessage();
  return messageOf(guidelines.annotator.text, max) ?? messageOf(guidelines.reviewer.text, max);
}
