/**
 * The words of the label distribution (reviewer-list-rows ui-design
 * §標記分布統計的寫法; spec 04-01 第 72 條). How it is written goes by the form
 * the platform names, never by the output type (Hard Rule 5). The platform has
 * counted, ordered and cut; nothing is worked out here but the digits.
 */
import type { TFunction } from "i18next";

import type {
  ReviewListDimensionData,
  ReviewListStatisticsData,
} from "@/api/generated/label-suite.schemas";

/** One label with its count, in two parts: a line may break before the second, never inside it. */
export interface CountedLabel {
  /** The name without its last two characters. */
  head: string;
  /** The last two characters, ×N, and the dot when something follows. */
  tail: string;
}

/** What is written of one output type. */
export interface DistributionText {
  /** 「〈類型〉：」, only in a task with several output types. */
  prefix: string | null;
  /** The labels with their counts; empty when there is a sentence instead. */
  counts: CountedLabel[];
  /** There are labels that are not listed. */
  hasMore: boolean;
  /** The sentence of scores (a line for each dimension), of text, or that nothing counts. */
  sentence: string | null;
}

/** How much of a name stays with its count. */
const BOUND = 2;

/** The characters of a text as a person counts them, so that none is torn apart. */
function characters(text: string): string[] {
  return Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment);
}

/** A number with a fixed count of digits; one that rounds to nothing has no sign. */
function fixed(value: number, digits: number): string {
  const text = value.toFixed(digits);
  return Number(text) === 0 ? (0).toFixed(digits) : text;
}

function dimensionLine(
  { name, mean, std, lower, upper }: ReviewListDimensionData,
  t: TFunction<"annotationList">,
): string {
  const scores = t("review.distribution.scores", {
    mean: fixed(mean, 2),
    std: fixed(std, 2),
    lower: fixed(lower, 3),
    upper: fixed(upper, 3),
  });
  return name === null ? scores : t("review.distribution.named", { name }) + scores;
}

/**
 * Writes the statistics of one output type.
 *
 * @param statistics What the platform counted.
 * @param type The output type's name, or null in a task with only one.
 * @param t The words of `annotationList`.
 */
export function distributionText(
  { presentation, counts, hasMore, dimensions }: ReviewListStatisticsData,
  type: string | null,
  t: TFunction<"annotationList">,
): DistributionText {
  const prefix = type === null ? null : t("review.distribution.named", { name: type });
  const sentence = (text: string): DistributionText => ({
    prefix,
    counts: [],
    hasMore: false,
    sentence: text,
  });

  if (presentation === "text") return sentence(t("review.distribution.text"));
  if (dimensions.length > 0) {
    return sentence(dimensions.map((each) => dimensionLine(each, t)).join("\n"));
  }
  if (counts.length === 0) return sentence(t("review.none"));
  return {
    prefix,
    counts: counts.map(({ name, count }, index) => {
      const parts = characters(name);
      const isFollowed = index < counts.length - 1 || hasMore;
      return {
        head: parts.slice(0, -BOUND).join(""),
        tail: `${parts.slice(-BOUND).join("")}×${String(count)}${isFollowed ? " ·" : ""}`,
      };
    }),
    hasMore,
    sentence: null,
  };
}
