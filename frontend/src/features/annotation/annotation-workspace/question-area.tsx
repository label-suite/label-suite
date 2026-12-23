import { CircleAlert } from "lucide-react";
import type { Ref, RefObject } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card } from "@/components/ui/card";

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
  /** The 「重試」 button, for the page that places the focus. */
  retryRef?: Ref<HTMLButtonElement>;
  /** The first title of the question, for the page that places the focus. */
  titleRef?: RefObject<HTMLHeadingElement | null>;
}

/**
 * The question and the answers under it (annotation-workspace-open ui-design
 * §中欄：題目; annotation-answering ui-design §元件樹). While the question is
 * read or could not be, a card stands alone: nobody answers on the settings of
 * the item before. A task without an output type has nothing to answer: one
 * sentence stands in the place of all.
 */
export function QuestionArea({ sample, question, retryRef, titleRef }: QuestionAreaProps) {
  const { t } = useTranslation("annotationWorkspace");
  if (question.kind === "incomplete") {
    return (
      <Alert variant="error" data-testid="ws-task-incomplete">
        <CircleAlert aria-hidden="true" />
        <AlertDescription>{t("question.incomplete")}</AlertDescription>
      </Alert>
    );
  }
  if (question.kind === "ready") {
    const { fields, prefills, outputTypes, itemNames } = question;
    return (
      <ItemAnswering
        key={answeringKey(sample, outputTypes, itemNames)}
        fields={fields}
        prefills={prefills}
        outputs={outputTypes}
        itemNames={itemNames}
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
