import { CircleAlert, Info } from "lucide-react";
import { useEffect, useRef, type Ref, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { FinalCard } from "./final-card";
import { ReviewCards } from "./review-cards";
import type { UnitState } from "./review-model";
import type { KeptReview } from "./review-snapshot";
import { UnitContext } from "./unit-context";
import { useReview } from "./use-review";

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
  branch: "off_roster" | "not_assigned";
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

/** The original answers of a unit that can only be read, one below the other. */
function ReadOnlyAnswers({
  review,
  outputTypes,
}: Pick<ReviewUnitProps, "outputTypes"> & {
  review: KeptReview;
}) {
  const { outputs } = review.unit.answer;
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

/** A unit that is there; the platform's branch alone says what is drawn of it. */
function OpenUnit(props: ReviewUnitProps & { reviewKey: string }) {
  const { reviewKey: key, outputTypes, itemNames, runType, roundNo, sheetSide, notify } = props;
  const review = useReview(key);
  const blocked = useRef<HTMLHeadingElement>(null);
  const ownTitle = useRef<HTMLHeadingElement>(null);
  const title = props.titleRef ?? ownTitle;
  const ownResult = useRef<HTMLHeadingElement>(null);
  const result = props.resultRef ?? ownResult;
  useBranchFocus(key, review?.unit.branch, [blocked, result, title]);
  if (review === null) return null;
  const { branch, state, fields, answer, route, finalCard } = review.unit;
  const isReviewable = branch === "reviewable";
  return (
    <>
      <UnitContext {...{ runType, roundNo, state, route, isReviewable, sheetSide }} />
      {isReviewable ? (
        <ReviewCards
          // Another version of the answer is another review: no control keeps what it was doing.
          key={`${key}${answer.revision}`}
          reviewKey={key}
          outputTypes={outputTypes}
          itemNames={itemNames}
          isDryRun={runType === "dry_run"}
          notify={notify}
          onReasonDone={props.onReasonDone}
          titleRef={title}
        />
      ) : (
        <>
          {branch === "off_roster" || branch === "not_assigned" ? (
            <CannotReview branch={branch} titleRef={blocked} />
          ) : null}
          <QuestionCard fields={fields} itemNames={itemNames} titleRef={title} />
          {finalCard === null ? (
            <ReadOnlyAnswers review={review} outputTypes={outputTypes} />
          ) : (
            <FinalCard {...{ review, outputTypes }} card={finalCard} titleRef={result} />
          )}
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
