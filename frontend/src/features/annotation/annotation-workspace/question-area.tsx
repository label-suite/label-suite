import { CircleAlert } from "lucide-react";
import { useRef, type Ref, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";

import { ActionRow, type ActionButtons } from "./submission/action-row";
import { focusFault } from "./submission/use-answer-faults";
import type { AnswerWrites } from "./submission/use-answer-writes";
import { answeringKey } from "./answering/answering-key";
import { ItemAnswering } from "./answering/item-answering";
import { QuestionSkeleton } from "./question-skeleton";
import { WorkspaceLoadError } from "./workspace-load-error";
import type { QuestionState } from "./workspace-model";

const CARD = "min-w-0 p-(--space-lg) [overflow-wrap:anywhere]";

/** Props of {@link QuestionArea}. */
export interface QuestionAreaProps {
  /** The item in the address. */
  sample: string;
  /** Its question, or why it is not there. */
  question: QuestionState;
  /** Its place in his own list; null while it is not known. */
  position: number | null;
  /** Saves and submits. */
  writes: AnswerWrites;
  /** The two buttons, for the keys that press them. */
  buttons?: ActionButtons;
  /** The 「重試」 button, for the page that places the focus. */
  retryRef?: Ref<HTMLButtonElement>;
  /** The first title of the question, for the page that places the focus. */
  titleRef?: RefObject<HTMLHeadingElement | null>;
}

/** Props of {@link IncompleteTask}. */
type IncompleteTaskProps = Pick<QuestionAreaProps, "writes" | "buttons">;

/**
 * A task without an output type: one sentence in the place of all. The buttons
 * are there and may be pressed; they say why nothing can be written (S05).
 */
function IncompleteTask({ writes, buttons }: IncompleteTaskProps) {
  const { t } = useTranslation("annotationWorkspace");
  const area = useRef<HTMLDivElement>(null);
  const sentence = t("question.incomplete");
  return (
    <>
      <div ref={area}>
        <Alert variant="error" data-testid="ws-task-incomplete">
          <CircleAlert aria-hidden="true" />
          <AlertDescription>{sentence}</AlertDescription>
        </Alert>
      </div>
      <ActionRow
        state={{ kind: "never" }}
        writing={null}
        note={null}
        buttons={buttons}
        onPress={() => {
          writes.notify({ variant: "warning", message: sentence });
          focusFault(area.current, true);
        }}
      />
    </>
  );
}

/**
 * The question and the answers under it (annotation-workspace-open ui-design
 * §中欄：題目; annotation-answering ui-design §元件樹). While the question is
 * read or could not be, a card stands alone: nobody answers on the settings of
 * the item before.
 */
export function QuestionArea(props: QuestionAreaProps) {
  const { sample, question, position, writes, buttons, retryRef, titleRef } = props;
  const { t } = useTranslation("annotationWorkspace");
  if (question.kind === "incomplete") {
    return <IncompleteTask writes={writes} buttons={buttons} />;
  }
  if (question.kind === "ready") {
    const { reading, confirmed, isHeld, outputTypes, itemNames } = question;
    return (
      <ItemAnswering
        key={answeringKey(sample, outputTypes, itemNames)}
        reading={reading}
        confirmed={confirmed}
        isHeld={isHeld}
        outputs={outputTypes}
        itemNames={itemNames}
        position={position}
        writes={writes}
        buttons={buttons}
        titleRef={titleRef}
      />
    );
  }
  return (
    <Card
      data-testid="ws-question-card"
      aria-busy={question.kind === "loading" ? true : undefined}
      className={CARD}
    >
      {question.kind === "loading" ? (
        <QuestionSkeleton />
      ) : (
        <WorkspaceLoadError
          title={t("question.loadError")}
          onRetry={question.retry}
          retrying={question.retrying}
          retryRef={retryRef}
        />
      )}
    </Card>
  );
}
