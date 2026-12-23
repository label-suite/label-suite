import { Info } from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";

import type { ItemReading } from "../annotation-workspace-cache";
import { QuestionCard } from "../question-card";
import { ActionRow, type ActionButtons, type SaveState } from "../submission/action-row";
import type { AnswerWrite } from "../submission/unsaved-answers";
import { useAnswerFaults } from "../submission/use-answer-faults";
import type { AnswerWrites } from "../submission/use-answer-writes";
import { useOpenAnswer } from "../submission/use-open-answer";
import { AnnotationCard } from "./annotation-card";
import { answerItem, type OutputType } from "./answer-blocks";
import { canAnswer, questionParts } from "./output-controls";

/** Props of {@link ItemAnswering}. */
export interface ItemAnsweringProps {
  /** The item as it was read: its fields, its prefills and his own answer. */
  reading: ItemReading;
  /** Its own read has answered; false for a copy that stands in for it. */
  confirmed: boolean;
  /** The task's output types, in order. */
  outputs: readonly OutputType[];
  /** The names of a pair's texts; empty when the item is not a pair. */
  itemNames: readonly string[];
  /** Its place in his own list; null while it is not known. */
  position: number | null;
  /** Saves and submits. */
  writes: AnswerWrites;
  /** The two buttons, for the keys that press them. */
  buttons?: ActionButtons;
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

/** What the row says is stored; a change of his comes first. */
function stateOf(unsaved: boolean, savedAt: string | null): SaveState {
  if (unsaved) return { kind: "changed" };
  return savedAt === null ? { kind: "never" } : { kind: "saved", at: savedAt };
}

/** The one line above the buttons, by what comes first (ui-design §一行說明的先後). */
function useNote(
  { status, changeableAfterSubmission }: ItemReading["data"]["answer"],
  closed: boolean,
): string | null {
  const { t } = useTranslation("annotationWorkspace");
  if (closed) return t("notice.closed");
  const submitted = status === "submitted";
  if (!changeableAfterSubmission) return t(submitted ? "notice.final" : "notice.finalAhead");
  return submitted ? t("notice.alreadySubmitted") : null;
}

/**
 * One item being answered: its question, the answers, and the row that saves
 * and submits them (annotation-answering ui-design §中欄由上而下;
 * annotation-submission ui-design §操作列). The page mounts a new one for
 * another item or for other settings, and for nothing else.
 */
export function ItemAnswering(props: ItemAnsweringProps) {
  const { reading, confirmed, outputs, itemNames, position, writes, buttons, titleRef } = props;
  const { t } = useTranslation("annotationWorkspace");
  const { fields, answer: stored, datasetItemId } = reading.data;
  const item = useMemo(() => answerItem(fields, itemNames), [fields, itemNames]);
  const open = useOpenAnswer({
    answerKey: writes.keyOf(datasetItemId),
    reading,
    confirmed,
    outputs,
    itemNames,
    item,
    position,
    onLost: writes.tellLost,
  });
  const { answer, content, unsaved, writing, settings } = open;
  const area = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const marks = useAnswerFaults({ outputs, item, answers: answer.outputs, content, area });
  const [said, setSaid] = useState("");
  const announce = useCallback((sentence: string) => {
    // The same words again are read out only when the text changes.
    setSaid((now) => (now === sentence ? `${sentence} ` : sentence));
  }, []);
  useFirstTitle(card, titleRef);

  const closed = writes.isClosed(datasetItemId);
  const submitted = stored.status === "submitted";
  const locked = closed || (submitted && !stored.changeableAfterSubmission);
  const note = useNote(stored, closed);
  const press = async (action: AnswerWrite) => {
    const now = open.contentNow();
    const notice = marks.check(action, now);
    if (notice !== null) {
      writes.notify({ variant: "warning", ...notice });
      return;
    }
    const refused = await writes.write({ reading, action, content: now, settings, position });
    if (refused !== null) marks.refuse(action, now, refused);
  };
  return (
    <>
      <div ref={area} className="flex min-w-0 flex-col gap-(--space-md)">
        <QuestionCard
          fields={fields}
          itemNames={itemNames}
          {...questionParts(outputs, item)}
          titleRef={titleRef}
        />
        {canAnswer(outputs, item) ? null : (
          <Alert variant="info" role="note" data-testid="ws-read-only-note">
            <Info aria-hidden="true" />
            <AlertDescription>{t("question.readOnly")}</AlertDescription>
          </Alert>
        )}
        <AnnotationCard
          ref={card}
          outputs={outputs}
          item={item}
          answer={answer}
          announce={announce}
          faults={marks.faults}
          readOnly={locked}
        />
        <p role="status" data-testid="ws-answer-status" className="sr-only">
          {said}
        </p>
      </div>
      <ActionRow
        state={stateOf(unsaved, stored.savedAt)}
        writing={writing}
        note={note}
        saveOff={locked || submitted}
        submitOff={locked}
        buttons={buttons}
        onPress={(action) => void press(action)}
      />
    </>
  );
}
