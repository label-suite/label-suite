import { CircleAlert, Info } from "lucide-react";
import { useEffect, useRef, type Ref, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty } from "@/components/ui/empty";
import type { SheetSide } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import type { AnnotationRunType } from "@/lib/annotation-address";

import type { OutputType } from "../answering/answer-blocks";
import { QuestionCard } from "../question-card";
import { QuestionSkeleton } from "../question-skeleton";
import { WorkspaceLoadError } from "../workspace-load-error";
import type { NotifyWorkspace } from "../workspace-notice";
import { AnswerText } from "./answer-text";
import { ArbitrationCard } from "./arbitration/arbitration-card";
import { RuledCard } from "./arbitration/ruled-card";
import { RulingResults } from "./arbitration/ruling-results";
import { FinalCard } from "./final-card";
import { ReviewCards } from "./review-cards";
import type { UnitState } from "./review-model";
import { canDecide, canRule, type KeptReview } from "./review-snapshot";
import { SubmittedReviewCard } from "./submitted-review-card";
import { UnitContext } from "./unit-context";
import { changeOwnReview, keepOwnReview } from "./unsaved-reviews";
import { useIsSending, useReview } from "./use-review";

const CARD = "min-w-0 p-(--space-lg)";

/** Props of {@link ReviewUnit}. */
export interface ReviewUnitProps {
  /** The unit, or why it is not there. */
  unit: UnitState;
  /** The task's output types with their names in the language of now, in order. */
  outputTypes: readonly OutputType[];
  /** The names of a pair's texts; empty when the item is not a pair. */
  itemNames: readonly string[];
  /** The stage. */
  runType: AnnotationRunType;
  /** The round of a dry run; null for the official one. */
  roundNo: number | null;
  /** Which edge the panel with the unit's way comes from. */
  sheetSide: SheetSide;
  /** Shows a notice. */
  notify: NotifyWorkspace;
  /** He left the field of a reason. */
  onReasonDone: () => void;
  /** The question's title, for the page that places the focus. */
  titleRef?: RefObject<HTMLHeadingElement | null>;
  /** The title of what a review came to, which gets the focus before the question's. */
  resultRef?: RefObject<HTMLHeadingElement | null>;
}

/** Props of {@link CannotReview}. */
interface CannotReviewProps {
  /** Why. */
  branch: "off_roster" | "not_assigned" | "annotated";
  /** Its title, which gets the focus when the unit changes while it is open. */
  titleRef?: Ref<HTMLHeadingElement>;
}

/** 「無法送出審核決策」 and why; what is under it can still be read. */
function CannotReview({ branch, titleRef }: CannotReviewProps) {
  const { t } = useTranslation("annotationWorkspace");
  return (
    <Alert role="note" variant="info" data-testid="ws-cannot-review">
      <Info aria-hidden="true" />
      <h2
        ref={titleRef}
        tabIndex={-1}
        className="col-start-2 min-h-4 font-semibold tracking-tight outline-none"
      >
        {t("review.blocked.title")}
      </h2>
      <AlertDescription>{t(`review.blocked.${branch}`)}</AlertDescription>
    </Alert>
  );
}

/**
 * The original answers of a unit that can only be read, one below the other, and
 * once somebody has ruled on it what became of each item.
 */
function ReadOnlyAnswers({
  review,
  outputTypes,
}: Pick<ReviewUnitProps, "outputTypes"> & {
  review: KeptReview;
}) {
  const { answer: submitted, ruling } = review.unit;
  const { outputs } = submitted;
  return (
    <Card data-testid="ws-readonly-answers" className={`${CARD} gap-3`}>
      {outputTypes.map((output) => {
        const answer = outputs.find(({ outputType }) => outputType === output.key);
        return answer === undefined ? null : (
          <AnswerText
            key={output.key}
            output={output}
            item={review.item}
            answer={answer}
            isNamed={outputTypes.length > 1}
          />
        );
      })}
      {ruling === null ? null : <RulingResults {...{ ruling, outputTypes }} item={review.item} />}
    </Card>
  );
}

/** Takes the focus to what is said about a unit once it changes into another branch while it is open. */
function useBranchFocus(
  key: string,
  branch: string | undefined,
  targets: readonly RefObject<HTMLElement | null>[],
): void {
  const before = useRef({ key, branch });
  const latest = useRef(targets);
  latest.current = targets;
  useEffect(() => {
    const was = before.current;
    before.current = { key, branch };
    if (was.key !== key || was.branch === undefined || was.branch === branch) return;
    latest.current.find(({ current }) => current !== null)?.current?.focus();
  }, [key, branch]);
}

/** Props of the two faces of a unit that is there. */
interface FaceProps extends ReviewUnitProps {
  /** The key of what is kept of it. */
  reviewKey: string;
  review: KeptReview;
}

/**
 * What becomes of the focus when he begins to change his review, and when he does
 * not after all, or cannot any more because somebody has ruled on the unit.
 */
function useChangingFocus(isChanging: boolean, result: RefObject<HTMLElement | null>) {
  const area = useRef<HTMLDivElement>(null);
  const change = useRef<HTMLButtonElement>(null);
  const before = useRef(isChanging);
  useEffect(() => {
    if (before.current === isChanging) return;
    before.current = isChanging;
    if (!isChanging) {
      // Gone with the card when the unit has another face by now.
      (change.current ?? result.current)?.focus();
      return;
    }
    const first = area.current?.querySelector<HTMLElement>("[data-testid=ws-review-card]");
    if (first == null) return;
    first.tabIndex = -1;
    first.focus();
  }, [isChanging, result]);
  return { area, change };
}

/** The cards of a unit he decides on; his own review that he changes can be left as it was. */
function Deciding(props: FaceProps & { area: Ref<HTMLDivElement> }) {
  const { reviewKey: key, review, outputTypes, itemNames, runType, notify, titleRef, area } = props;
  const { t } = useTranslation("annotationWorkspace");
  const isSending = useIsSending(key);
  return (
    <div ref={area} className="flex min-w-0 flex-col gap-(--space-md) outline-none">
      <ReviewCards
        // Another version of the answer is another review: no control keeps what it was doing.
        key={`${key}${review.unit.answer.revision}`}
        reviewKey={key}
        outputTypes={outputTypes}
        itemNames={itemNames}
        isDryRun={runType === "dry_run"}
        notify={notify}
        onReasonDone={props.onReasonDone}
        titleRef={titleRef}
      />
      {review.changing === null ? null : (
        <Button
          type="button"
          variant="neutral-outline"
          size="xs"
          data-testid="ws-review-cancel-edit-btn"
          aria-disabled={isSending}
          onClick={() => {
            keepOwnReview(key);
          }}
        >
          {t("review.own.cancel")}
        </Button>
      )}
    </div>
  );
}

/** Props of {@link Result}. */
interface ResultProps extends FaceProps {
  /** Its title, for the focus. */
  resultRef: RefObject<HTMLHeadingElement | null>;
  /** 「修改我的審核」. */
  changeRef: Ref<HTMLButtonElement>;
}

/** What stands in the place of the cards: the result, the review he sent, or the answers alone. */
function Result(props: ResultProps) {
  const { reviewKey: key, review, outputTypes, runType, resultRef, changeRef } = props;
  if (canRule(review))
    return <ArbitrationCard {...{ review, outputTypes, runType }} reviewKey={key} />;
  const { branch, finalCard, review: own, ruling } = review.unit;
  if (finalCard !== null)
    return <FinalCard {...{ review, outputTypes }} card={finalCard} titleRef={resultRef} />;
  if (branch === "ruled" && ruling !== null)
    return <RuledCard {...{ review, ruling, outputTypes }} titleRef={resultRef} />;
  // Who arbitrates between the two sees his own side there, not here.
  if (own === null || branch === "arbitration")
    return <ReadOnlyAnswers review={review} outputTypes={outputTypes} />;
  return (
    <SubmittedReviewCard
      {...{ review, own, outputTypes, changeRef }}
      titleRef={resultRef}
      isFrozen={branch === "own_dispute" && ruling !== null}
      onChange={
        branch === "own_dispute" && ruling === null
          ? () => {
              changeOwnReview(key);
            }
          : undefined
      }
    />
  );
}

/** A unit that is there; the platform's branch alone says what is drawn of it. */
function OpenUnit(props: ReviewUnitProps & { reviewKey: string }) {
  const { reviewKey: key, itemNames, runType, roundNo, sheetSide } = props;
  const review = useReview(key);
  const blocked = useRef<HTMLHeadingElement>(null);
  const ownTitle = useRef<HTMLHeadingElement>(null);
  const title = props.titleRef ?? ownTitle;
  const ownResult = useRef<HTMLHeadingElement>(null);
  const result = props.resultRef ?? ownResult;
  useBranchFocus(key, review?.unit.branch, [blocked, result, title]);
  const { area, change } = useChangingFocus((review?.changing ?? null) !== null, result);
  if (review === null) return null;
  const { branch, state, fields, route, ruledAs, ruling } = review.unit;
  const isWithLeader = (ruling?.pendingCount ?? 0) > 0;
  const isReviewable = canDecide(review);
  return (
    <>
      <UnitContext
        {...{ runType, roundNo, state, route, ruledAs, isWithLeader, isReviewable, sheetSide }}
      />
      {isReviewable ? (
        <Deciding {...{ ...props, review, area }} titleRef={title} />
      ) : (
        <>
          {branch === "off_roster" || branch === "not_assigned" || branch === "annotated" ? (
            <CannotReview branch={branch} titleRef={blocked} />
          ) : null}
          <QuestionCard fields={fields} itemNames={itemNames} titleRef={title} />
          <Result {...{ ...props, review }} resultRef={result} changeRef={change} />
        </>
      )}
    </>
  );
}

/** The unit before it is there: the banner and a card, the same for every one, so they say nothing. */
function UnitSkeleton() {
  return (
    <div
      aria-hidden="true"
      data-testid="ws-unit-skeleton"
      className="flex flex-col gap-(--space-md)"
    >
      <div className="flex gap-(--space-sm)">
        <Skeleton className="h-6 w-16 rounded-full" />
        <Skeleton className="h-6 w-16 rounded-full" />
        <Skeleton className="h-6 w-28 rounded-full" />
      </div>
      <Card className={CARD}>
        <QuestionSkeleton />
      </Card>
    </div>
  );
}

/**
 * The unit in the middle column (annotation-review-unit ui-design §各分支). Which
 * of its faces is drawn is decided by the platform; what cannot be decided on
 * has no buttons, not even ones that are off.
 */
export function ReviewUnit(props: ReviewUnitProps) {
  const { unit, runType, roundNo, sheetSide } = props;
  const { t } = useTranslation("annotationWorkspace");
  switch (unit.kind) {
    case "loading":
      return <UnitSkeleton />;
    case "failed":
      return (
        <Card data-testid="ws-question-card" className={CARD}>
          <WorkspaceLoadError
            title={t("question.loadError")}
            onRetry={unit.retry}
            retrying={unit.retrying}
          />
        </Card>
      );
    case "incomplete":
      return (
        <Alert variant="error" data-testid="ws-task-incomplete">
          <CircleAlert aria-hidden="true" />
          <AlertDescription>{t("question.incomplete")}</AlertDescription>
        </Alert>
      );
    case "empty":
      return (
        <>
          <UnitContext {...{ runType, roundNo, sheetSide }} state={null} isReviewable={false} />
          {unit.branch === "empty" ? (
            <Empty title={t("review.empty.title")} description={t("review.empty.description")} />
          ) : (
            <CannotReview branch={unit.branch} />
          )}
        </>
      );
    case "ready":
      return <OpenUnit {...props} reviewKey={unit.key} />;
  }
}
