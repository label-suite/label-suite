import type { TFunction } from "i18next";

import type { SkippedPrefill } from "./read-prefill";

/**
 * The sentence for one pre-annotation that was not brought in: its place and
 * why, never its label or text (Hard Rule 6).
 *
 * @param skipped Where it says it is, and the reason.
 * @param names What the page calls each text; empty when there is one.
 * @param t The workspace's words.
 */
export function skippedText(
  { reason, segment, start, end }: SkippedPrefill,
  names: readonly string[],
  t: TFunction<"annotationWorkspace">,
): string {
  const name = segment === null ? undefined : names[segment];
  switch (reason) {
    case "missingSegment":
      return t("prefill.missingSegment", { start, end });
    case "missingTurn":
      return t("prefill.missingTurn", { start, end });
    case "unknownSegment":
      return t("prefill.unknownSegment", { start, end });
    case "overlap":
      return t("prefill.overlap", { start, end });
    case "pastEnd":
      return name === undefined
        ? t("prefill.pastEnd", { start, end })
        : t("prefill.pastEndNamed", { name, start, end });
    case "invalidRange":
      return name === undefined
        ? t("prefill.invalidRange", { start, end })
        : t("prefill.invalidRangeNamed", { name, start, end });
  }
}
