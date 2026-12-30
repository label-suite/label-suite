import { CircleAlert } from "lucide-react";
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";

import type { AnnotationRunType } from "@/lib/annotation-address";

import type { OutputType } from "../answering/answer-blocks";
import { questionParts } from "../answering/output-controls";
import { QuestionCard } from "../question-card";
import { QuestionSkeleton } from "../question-skeleton";
import { focusFault } from "../submission/use-answer-faults";
import { WorkspaceLoadError } from "../workspace-load-error";
import { ExceptionCard } from "./exception-card";
import type { ExceptionState } from "./exception-model";
import { useException } from "./use-exception";
import { useSteadyChoices } from "./use-steady-choices";

const CARD = "min-w-0 p-(--space-lg)";

/** Props of {@link ExceptionArea}. */
export interface ExceptionAreaProps {
  /** The exception, or why it is not there. */
  exception: ExceptionState;
  /** The task's output types with their names in the language of now, in order. */
  outputTypes: readonly OutputType[];
  /** The names of a pair's texts; empty when the item is not a pair. */
  itemNames: readonly string[];
  /** The stage. */
  runType: AnnotationRunType;
  /** 「確認處置」 was pressed; it is given what to do when something about the decision keeps it. */
  onConfirm: (onBlocked: () => void) => void;
  /** 「重新載入」 was pressed, after somebody was first. */
  onReload: () => void;
  /** It is being read again. */
  isReloading: boolean;
  /** The item's name, for the page that places the focus. */
  titleRef: RefObject<HTMLHeadingElement | null>;
}

/** Takes the focus to what keeps the decision: the answer he writes, or the side he took. */
function focusProblem(area: HTMLElement | null): void {
  // What was found is drawn first.
  requestAnimationFrame(() => {
    if (area?.querySelector("[data-fault]") != null) focusFault(area, false);
    else area?.querySelector<HTMLElement>("[role=group] > [aria-pressed=true]")?.focus();
  });
}

/** The whole of the question stands on its card. */
const NO_CONTROL = questionParts([]);

/**
 * The question above and the one card of the exception below. The text stands
 * once: while the controls of an answer of his own show it themselves, it is not
 * on the card (spec 04-02 §例外處置畫面的外殼 第 15 條).
 */
function OpenedException(props: ExceptionAreaProps & { exceptionKey: string }) {
  const { exceptionKey: key, itemNames, outputTypes } = props;
  const exception = useException(key);
  const { area, choices, hold } = useSteadyChoices(exception?.action);
  if (exception === null) return null;
  const { content, action } = exception;
  const type = content.items[content.openItem]?.outputType;
  const parts =
    action === "custom"
      ? questionParts(outputTypes.filter((each) => each.key === type))
      : NO_CONTROL;
  return (
    <div ref={area} className="flex min-w-0 flex-col gap-(--space-md)">
      <QuestionCard fields={content.item} itemNames={itemNames} {...parts} />
      <ExceptionCard
        {...props}
        exception={exception}
        choicesRef={choices}
        onChoosing={hold}
        onConfirm={() => {
          props.onConfirm(() => {
            focusProblem(area.current);
          });
        }}
      />
    </div>
  );
}

/** The exception in the middle column, or why it is not there. */
export function ExceptionArea(props: ExceptionAreaProps) {
  const { exception } = props;
  const { t } = useTranslation("annotationWorkspace");
  switch (exception.kind) {
    case "loading":
      return (
        <Card aria-hidden="true" className={CARD}>
          <QuestionSkeleton />
        </Card>
      );
    case "failed":
      return (
        <Card className={CARD}>
          <WorkspaceLoadError
            title={t("question.loadError")}
            onRetry={exception.retry}
            retrying={exception.retrying}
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
    case "ready":
      // Another exception is another card: nothing of the one before is still open in it.
      return <OpenedException key={exception.key} {...props} exceptionKey={exception.key} />;
  }
}
