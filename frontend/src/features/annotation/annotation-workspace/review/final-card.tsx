import { Fragment, useId, type Ref } from "react";
import { useTranslation } from "react-i18next";

import type {
  ReviewFinalCardData,
  ReviewFinalResultData,
} from "@/api/generated/label-suite.schemas";
import { Card } from "@/components/ui/card";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import { AnswerLine } from "./answer-text";
import { ItemName } from "./arbitration/side-words";
import { ConflictChain } from "./conflict-chain";
import { RemainingUnits } from "./remaining-units";
import { AnswerRows, ResultRows } from "./result-rows";
import { knownRoute } from "./review-route";
import type { KeptReview } from "./review-snapshot";
import { useRelationName } from "./use-mark-words";

/** What every part of the card needs. */
interface PartProps {
  /** The task's output types with their names in the language of now, in order. */
  outputTypes: readonly OutputType[];
  /** The item of the data. */
  item: AnswerItem;
}

/** The value, or null when nothing is in it: there is one way to write that. */
function filled(result: ReviewFinalResultData): ReviewFinalResultData {
  const { value } = result;
  const isFilled =
    value !== null &&
    Object.values(value).some((held: string | readonly unknown[]) => held.length > 0);
  return isFilled ? result : { ...result, value: null };
}

/**
 * What was left out of the dataset for good. Without an item it is the whole
 * output type when that has no answer at all; else it is one of several, which
 * whoever had no part in the unit is not told (Q17). An output type that became
 * 「無法判定」 with its entities has no value either, but says so.
 */
function LeftOut({
  output,
  item,
  entry,
  result: { value, bypassed },
}: Pick<PartProps, "item"> & {
  output: OutputType;
  entry: ReviewFinalResultData["excluded"][number];
  result: ReviewFinalResultData;
}) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  if (entry === null && (value !== null || bypassed))
    return t("review.result.oneExcluded", { name: output.name });
  return (
    <>
      <ItemName {...{ output, item, entry }} />
      {t("ruling.colon", { ns: "common" })}
      {t("ruling.excluded", { ns: "common" })}
    </>
  );
}

/** 「最終結果」: every output type under its name, and what was left out of the dataset for good. */
function FinalResults({
  outputTypes,
  item,
  results,
}: PartProps & Pick<ReviewFinalCardData, "results">) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  return (
    <ResultRows testId="ws-finalized-result" label={t("review.result.final")}>
      {outputTypes.map((output) => {
        const found = results.find(({ outputType }) => outputType === output.key);
        if (found === undefined) return null;
        const answer = filled(found);
        const isAllExcluded =
          answer.value === null && !answer.bypassed && answer.excluded.length > 0;
        return (
          <Fragment key={output.key}>
            {isAllExcluded ? null : (
              <div data-testid="ws-result-value" className="min-w-0">
                <AnswerLine
                  title={t("review.result.named", { name: output.name })}
                  {...{ output, item, answer }}
                />
              </div>
            )}
            {answer.excluded.map((entry, index) => (
              <div key={index} data-testid="ws-result-value" className="min-w-0">
                <LeftOut {...{ output, item, entry }} result={found} />
              </div>
            ))}
          </Fragment>
        );
      })}
    </ResultRows>
  );
}

/** 「定稿依據」: whose answers were taken, each once; nothing when nobody had to rule. */
function Basis({ basis }: Pick<ReviewFinalCardData, "basis">) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  if (basis.length === 0) return null;
  const words = basis.map((each) => t(`ruling.basis.${each}`, { ns: "common" }));
  return (
    <ResultRows testId="ws-finalized-basis" label={t("review.result.basis")}>
      <p data-testid="ws-result-value">{words.join(t("review.result.basisSeparator"))}</p>
    </ResultRows>
  );
}

/** 「衝突歷程」: a chain for each item that was in dispute, and then what left with an entity. */
function History({
  card: { conflicts, leftOut, undecidableWith },
  outputTypes,
  item,
  answers,
}: PartProps & {
  card: ReviewFinalCardData;
  /** What the annotator submitted. */
  answers: KeptReview["unit"]["answer"]["outputs"];
}) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const write = useRelationName(item);
  const nameOf = (type: string) => outputTypes.find(({ key }) => key === type)?.name ?? type;
  const left = [
    ...leftOut
      .flatMap(({ relation }) =>
        relation !== null && "triples" in relation ? relation.triples.map(write) : [],
      )
      .map((relation) => t("review.chain.left", { relation })),
    ...undecidableWith.map(({ outputType, source }) =>
      t("ruling.undecidableWith", {
        ...{ ns: "common", relation: nameOf(outputType), entity: nameOf(source) },
      }),
    ),
  ];
  if (conflicts.length + left.length === 0) return null;
  return (
    <ResultRows testId="ws-finalized-trace" label={t("review.result.conflicts")}>
      {conflicts.map((conflict, index) => {
        const isOf = ({ outputType }: { outputType: string }) => outputType === conflict.outputType;
        const output = outputTypes.find(({ key }) => key === conflict.outputType);
        return output === undefined ? null : (
          <ConflictChain
            key={`${conflict.outputType}${String(index)}`}
            {...{ conflict, output, item }}
            answer={answers.find(isOf)}
          />
        );
      })}
      {left.map((words, index) => (
        <p
          key={index}
          data-testid="ws-finalized-left-relation"
          className="min-w-0 [overflow-wrap:anywhere]"
        >
          {words}
        </p>
      ))}
    </ResultRows>
  );
}

/** Props of {@link FinalCard}. */
export interface FinalCardProps {
  /** The settled unit. */
  review: KeptReview;
  /** What the platform says of it besides the answer. */
  card: ReviewFinalCardData;
  /** The task's output types with their names in the language of now, in order. */
  outputTypes: readonly OutputType[];
  /** Its title, which gets the focus when his review settled the unit. */
  titleRef?: Ref<HTMLHeadingElement>;
}

/**
 * A settled unit (spec 04-02 §定稿結果卡; annotation-review-submission ui-design
 * §定稿卡; annotation-arbitration ui-design §定稿卡): what is left for him to
 * review, and the result as text. What the annotator had answered, and what
 * became of it, stand there only when something was in dispute, and what the
 * result rests on only when somebody took a side. Of a unit settled in a way this
 * version does not know no result is told.
 */
export function FinalCard({ review, card, outputTypes, titleRef }: FinalCardProps) {
  const { t } = useTranslation("annotationWorkspace");
  const id = useId();
  const { item, unit } = review;
  const { conflicts, remaining } = card;
  const answer = { outputTypes, item, answers: unit.answer.outputs };
  return (
    <Card
      role="region"
      aria-labelledby={id}
      data-testid="ws-review-finalized-card"
      className="block min-w-0 p-(--space-lg)"
    >
      <h3
        ref={titleRef}
        id={id}
        tabIndex={-1}
        className="mb-(--space-xs) text-(length:--text-caption) font-semibold outline-none"
      >
        {t("review.final.title")}
      </h3>
      <p
        data-testid="ws-review-finalized-note"
        className="mb-2.5 text-(length:--text-label) text-muted-foreground"
      >
        {t("review.final.note")}
      </p>
      <RemainingUnits remaining={remaining} />
      {conflicts.length === 0 ? null : (
        <AnswerRows
          testId="ws-finalized-original"
          label={t("review.result.original")}
          {...answer}
        />
      )}
      {knownRoute(unit.route) === null ? null : (
        <FinalResults {...{ outputTypes, item }} results={card.results} />
      )}
      <Basis basis={card.basis} />
      <History {...{ card, outputTypes, item }} answers={unit.answer.outputs} />
    </Card>
  );
}
