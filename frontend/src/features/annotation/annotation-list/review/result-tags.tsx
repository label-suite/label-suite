import { useTranslation } from "react-i18next";

import type {
  ReviewListResultData,
  ReviewListStatisticsData,
} from "@/api/generated/label-suite.schemas";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Tone = NonNullable<ReviewListResultData["tone"]>;

/** How far a score is off the mean, as colours; the words are said to a screen reader (F9). */
const TONES: Readonly<Record<Tone, BadgeVariant>> = {
  within: "success",
  over_one: "info",
  over_one_and_half: "error",
};

/** The forms that are written one item a line; which one it is comes from the platform (Hard Rule 5). */
const LISTED: ReadonlySet<ReviewListStatisticsData["presentation"]> = new Set([
  "spans",
  "relations",
]);

/** Props of {@link ResultTags}. */
export interface ResultTagsProps {
  /** The annotator's answers, one for each output type. */
  results: readonly ReviewListResultData[];
  /** The statistics of the same output types, which name the form of each. */
  statistics: readonly ReviewListStatisticsData[];
}

/**
 * The cell 「標記結果」 (reviewer-list-rows ui-design §九欄): the row's own
 * annotator's answers, one tag for each output type in the settings' order.
 * The platform has written and cut them; a word or a relation has a line of
 * its own here. The tag is a badge that may be as tall as its text.
 */
export function ResultTags({ results, statistics }: ResultTagsProps) {
  return (
    <div
      data-testid="list-review-answer"
      className="flex flex-wrap items-center gap-1.5 text-(length:--text-meta)"
    >
      {results.map((result) => {
        const form = statistics.find(({ outputType }) => outputType === result.outputType);
        return (
          <ResultTag
            key={result.outputType}
            result={result}
            isListed={form !== undefined && LISTED.has(form.presentation)}
          />
        );
      })}
    </div>
  );
}

/** One answer; without one it says so, and an answer that could not be given says that. */
function ResultTag({ result, isListed }: { result: ReviewListResultData; isListed: boolean }) {
  const { t } = useTranslation("annotationList");
  const { lines, bypassed, tone } = result;
  const isList = isListed && lines !== null && !bypassed;
  const text = bypassed ? t("bypass.label", { ns: "answerControls" }) : t("review.none");

  return (
    <Badge
      variant={tone === null ? "role" : TONES[tone]}
      data-slot="result-tag"
      data-output-key={result.outputType}
      data-tone={tone ?? undefined}
      className={cn(
        "max-w-full min-w-20 shrink rounded-md py-0.75 font-mono text-(length:--text-meta) font-normal wrap-break-word whitespace-normal",
        isList ? "flex-col items-start gap-1.5 px-2 text-left" : "inline-block px-3 text-center",
        tone === null ? "border-info-border" : null,
      )}
    >
      {lines === null || bypassed
        ? text
        : lines.map((pieces, line) => (
            <span key={line} className={isList ? "block" : undefined}>
              {pieces.map((piece, index) => (
                <span
                  key={index}
                  className={
                    isList ? "inline-block max-w-full [overflow-wrap:anywhere]" : undefined
                  }
                >
                  {piece}
                </span>
              ))}
            </span>
          ))}
      {tone === null ? null : <span className="sr-only">{t(`review.tones.${tone}`)}</span>}
    </Badge>
  );
}
