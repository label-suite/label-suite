import { Fragment } from "react";
import { useTranslation } from "react-i18next";

import type {
  OutputTypeOption,
  ReviewListStatisticsData,
} from "@/api/generated/label-suite.schemas";

import { distributionText, type DistributionText } from "./distribution-text";

/** A part that breaks inside only when it is wider than the cell. */
const PIECE = "inline-block max-w-full [overflow-wrap:anywhere]";

/** Props of {@link Distribution}. */
export interface DistributionProps {
  /** The item's statistics, one for each output type; every row of the item has the same. */
  statistics: readonly ReviewListStatisticsData[];
  /** What the task's output types are called. */
  outputTypes: readonly OutputTypeOption[];
}

/** The cell 「標記分布統計」: a paragraph for each output type, in the settings' order. */
export function Distribution({ statistics, outputTypes }: DistributionProps) {
  const { t } = useTranslation("annotationList");
  const nameOf = (key: string) => outputTypes.find((each) => each.key === key)?.name ?? key;

  return (
    <div
      data-testid="list-review-stats"
      className="font-mono text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground"
    >
      {statistics.map((each) => (
        <Paragraph
          key={each.outputType}
          text={distributionText(each, statistics.length > 1 ? nameOf(each.outputType) : null, t)}
        />
      ))}
    </div>
  );
}

/** What is written of one output type. The dots at the end are for the eye; the words say it. */
function Paragraph({ text: { prefix, counts, hasMore, sentence } }: { text: DistributionText }) {
  const { t } = useTranslation("annotationList");
  return (
    <p className="[overflow-wrap:anywhere] whitespace-pre-line">
      {prefix === null ? null : <span className={PIECE}>{prefix.trimEnd()}</span>}
      {/* The space of an English prefix; at the end of the box above it would have no width. */}
      {prefix?.endsWith(" ") ? " " : null}
      {sentence}
      {counts.map(({ head, tail }, index) => (
        <Fragment key={index}>
          {index === 0 ? null : " "}
          <span className={PIECE}>
            {head}
            <span className="whitespace-nowrap">{tail}</span>
          </span>
        </Fragment>
      ))}
      {hasMore ? (
        <>
          {" "}
          <span aria-hidden="true">…</span>
          <span className="sr-only">{t("review.distribution.more")}</span>
        </>
      ) : null}
    </p>
  );
}
