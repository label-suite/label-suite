import { CircleAlert } from "lucide-react";
import { memo, useId } from "react";
import { useTranslation } from "react-i18next";

import type { ArbitrationItemData } from "@/api/generated/label-suite.schemas";
import { LeavingRelations } from "@/components/ruling/leaving-relations";
import { ReasonAudienceNote } from "@/components/ruling/reason-audience-note";
import { RulingItem } from "@/components/ruling/ruling-item";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";
import type { AnnotationRunType } from "@/lib/annotation-address";
import type { Misfit } from "@/lib/final-answer";

import type { AnswerItem, OutputType } from "../../answering/answer-blocks";
import { limitFor } from "../../answering/output-rules";
import { countText } from "../../numbers";
import { AnswerRows } from "../result-rows";
import type { KeptReview } from "../review-snapshot";
import { changeRulings } from "../unsaved-reviews";
import { useRelationName } from "../use-mark-words";
import { useIsSending } from "../use-review";
import { finalAnswerOf } from "./disputes";
import { ItemName, SideWords } from "./side-words";
import { chosen, reasoned, rulingOf, type MadeRuling } from "./unsaved-rulings";

/** Props of {@link Dispute}. */
interface DisputeProps {
  /** The key of the unit. */
  reviewKey: string;
  /** What is in dispute. */
  disputed: ArbitrationItemData;
  /** Which one it is, from 0. */
  index: number;
  output: OutputType;
  item: AnswerItem;
  /** What he has chosen. */
  made: MadeRuling;
  /** Why the choice does not fit; undefined while nothing is said. */
  misfit: Misfit["code"] | undefined;
  /** The id of what says who will read the reason. */
  audienceId: string | undefined;
  /** The ruling is on its way. */
  readOnly: boolean;
}

/** One item; a unit may have hundreds, and only the one he works on is drawn again. */
const Dispute = memo(function Dispute(props: DisputeProps) {
  const { reviewKey: key, disputed, index, output, item, made, misfit } = props;
  const { t } = useTranslation("common");
  const { annotator, reviewer, isWhole, reviewerDecision, reviewerReason } = disputed;
  const reason =
    misfit === "too_many"
      ? t("ruling.tooMany", { n: countText(limitFor(output)) })
      : t("ruling.overlap");
  return (
    <RulingItem
      {...{ index, reviewerReason }}
      name={
        <ItemName
          {...{ output, item }}
          entry={isWhole ? null : (annotator.value ?? reviewer.value)}
        />
      }
      annotator={<SideWords {...{ output, item }} side={annotator} />}
      reviewer={<SideWords {...{ output, item }} side={reviewer} decision={reviewerDecision} />}
      choice={made.choice}
      reason={made.reason}
      conflict={misfit === undefined ? null : t("ruling.conflict", { reason })}
      audienceId={props.audienceId}
      readOnly={props.readOnly}
      onChoose={(choice) => {
        changeRulings(key, (now) => chosen(now, index, choice));
      }}
      onReason={(why) => {
        changeRulings(key, (now) => reasoned(now, index, why));
      }}
    />
  );
});

/** What the choices of now take out of the final answer besides. */
function Leaving({ review, outputTypes }: Pick<ArbitrationCardProps, "review" | "outputTypes">) {
  const write = useRelationName(review.item);
  const { leaving = [], undecidableWith = [] } = finalAnswerOf(review) ?? {};
  const nameOf = (type: string) => outputTypes.find(({ key }) => key === type)?.name ?? type;
  return (
    <LeavingRelations
      relations={leaving.flatMap(({ relation }) => relation.triples.map(write))}
      undecidableWith={undecidableWith.map(({ outputType, source }) => ({
        relation: nameOf(outputType),
        entity: nameOf(source),
      }))}
    />
  );
}

/** Props of {@link ArbitrationCard}. */
export interface ArbitrationCardProps {
  /** The key of the unit. */
  reviewKey: string;
  /** The unit, with what is in dispute and what he has chosen. */
  review: KeptReview;
  /** The task's output types with their names in the language of now, in order. */
  outputTypes: readonly OutputType[];
  /** The stage: only a dry run is shown to the annotator with the reasons. */
  runType: AnnotationRunType;
}

/**
 * A unit in dispute, for who can rule on it (spec 04-02 §仲裁版面): what the
 * annotator answered, to read, and for each item whose side is taken. Nothing is
 * annotated again, so there are no controls to answer with.
 */
export function ArbitrationCard(props: ArbitrationCardProps) {
  const { reviewKey: key, review, outputTypes, runType } = props;
  const { t } = useTranslation("annotationWorkspace");
  const id = useId();
  const isSending = useIsSending(key);
  const { unit, item, rulings } = review;
  const audienceId = runType === "dry_run" ? `${id}-audience` : undefined;
  return (
    <Card
      role="region"
      aria-labelledby={id}
      data-testid="ws-arbitration-card"
      className="block min-w-0 p-(--space-lg)"
    >
      <h3 id={id} className="mb-(--space-xs) text-(length:--text-caption) font-semibold">
        {t("review.arbitration.title")}
      </h3>
      <p
        data-testid="ws-arbitration-note"
        className="mb-2.5 text-(length:--text-label) text-muted-foreground"
      >
        {t("review.arbitration.note")}
      </p>
      {audienceId === undefined ? null : <ReasonAudienceNote id={audienceId} />}
      <AnswerRows
        stacked
        testId="ws-arbitration-agreed"
        label={t("review.arbitration.agreed")}
        {...{ outputTypes, item }}
        answers={unit.answer.outputs}
      />
      {(unit.arbitration?.items ?? []).map((disputed, index) => {
        const output = outputTypes.find((each) => each.key === disputed.outputType);
        // Of an output type that is not on the screen nothing can be read, and that is said.
        return output === undefined ? (
          <Alert key={disputed.outputType} variant="error" className="mt-2.5">
            <CircleAlert aria-hidden="true" />
            <AlertDescription>{t("question.incomplete")}</AlertDescription>
          </Alert>
        ) : (
          <Dispute
            key={`${disputed.outputType}${disputed.itemKey}`}
            {...{ disputed, index, output, item, audienceId }}
            reviewKey={key}
            made={rulingOf(rulings, index)}
            misfit={rulings.misfits.find((each) => each.item === index)?.code}
            readOnly={isSending}
          />
        );
      })}
      <Leaving {...{ review, outputTypes }} />
    </Card>
  );
}
