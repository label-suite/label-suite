import { Info } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import type {
  AnnotationWorkspacePrefillData,
  ItemFieldData,
} from "@/api/generated/label-suite.schemas";
import { Alert, AlertDescription } from "@/components/ui/alert";

import { QuestionCard } from "../question-card";
import { AnnotationCard } from "./annotation-card";
import { answerItem, type OutputType } from "./answer-blocks";
import { canAnswer, questionParts } from "./output-controls";
import { startsOf } from "./output-starts";
import { useItemAnswer } from "./use-item-answer";

/** Props of {@link ItemAnswering}. */
export interface ItemAnsweringProps {
  /** The item's fields, whole, in the task's order. */
  fields: readonly ItemFieldData[];
  /** What the item starts with; read once. */
  prefills: readonly AnnotationWorkspacePrefillData[];
  /** The task's output types, in order. */
  outputs: readonly OutputType[];
  /** The names of a pair's texts; empty when the item is not a pair. */
  itemNames: readonly string[];
  /** Where the focus goes after a retry: the first title there is. */
  titleRef?: RefObject<HTMLHeadingElement | null>;
}

/**
 * Hands the page the first title of the answers when the question has no card
 * of its own, because a control shows it.
 */
function useFirstTitle(
  card: RefObject<HTMLElement | null>,
  titleRef: RefObject<HTMLHeadingElement | null> | undefined,
): void {
  useLayoutEffect(() => {
    if (titleRef === undefined || titleRef.current !== null) return;
    const first = card.current?.querySelector<HTMLHeadingElement>("h2, h3") ?? null;
    if (first === null) return;
    first.tabIndex = -1;
    titleRef.current = first;
    return () => {
      titleRef.current = null;
    };
  }, [card, titleRef]);
}

/**
 * One item being answered: its question, the sentence that nothing is saved
 * yet, and the answers (annotation-answering ui-design §中欄由上而下). The whole
 * answer lives here, so the page mounts a new one for another item or for
 * other settings, and for nothing else.
 */
export function ItemAnswering({
  fields,
  prefills,
  outputs,
  itemNames,
  titleRef,
}: ItemAnsweringProps) {
  const { t } = useTranslation("annotationWorkspace");
  const item = useMemo(() => answerItem(fields, itemNames), [fields, itemNames]);
  const answer = useItemAnswer(() => startsOf(outputs, item, prefills));
  const card = useRef<HTMLDivElement>(null);
  useFirstTitle(card, titleRef);
  return (
    <>
      <QuestionCard
        fields={fields}
        itemNames={itemNames}
        {...questionParts(outputs, item)}
        titleRef={titleRef}
      />
      <Alert variant="info" role="note" data-testid="ws-read-only-note">
        <Info aria-hidden="true" />
        <AlertDescription>
          {canAnswer(outputs, item) ? t("question.notSaved") : t("question.readOnly")}
        </AlertDescription>
      </Alert>
      <AnnotationCard ref={card} outputs={outputs} item={item} answer={answer} />
    </>
  );
}
