import { useCallback, useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import type { ItemReading } from "../annotation-workspace-cache";
import { QuestionCard } from "../question-card";
import { ActionRow, type ActionButtons, type SaveState } from "../submission/action-row";
import { lockReasonIds, reviewLockOf } from "../submission/answer-lock";
import { LockNotice } from "../submission/lock-notice";
import type { AnswerWrite } from "../submission/unsaved-answers";
import { useAnswerFaults } from "../submission/use-answer-faults";
import type { AnswerWrites } from "../submission/use-answer-writes";
import { useOpenAnswer } from "../submission/use-open-answer";
import { roundOf } from "../workspace-rules";
import { AnnotationCard } from "./annotation-card";
import { answerItem, type OutputType } from "./answer-blocks";
import { questionParts } from "./output-controls";
import { useFirstTitle } from "./use-first-title";

/** His own answer as it was read. */
type OwnAnswer = ItemReading["data"]["answer"];

/** Props of {@link ItemAnswering}. */
export interface ItemAnsweringProps {
  /** The item as it was read: its fields, its prefills and his own answer. */
  reading: ItemReading;
  /** Its own read has answered; false for a copy that stands in for it. */
  confirmed: boolean;
  /** Whether it may be changed is not known yet: it can only be looked at. */
  isHeld: boolean;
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

/** What the row says is stored: the lock of a review first, then a change of his. */
function stateOf({ savedAt, lock }: OwnAnswer, unsaved: boolean): SaveState {
  const locked = reviewLockOf(lock);
  if (locked !== null) return { kind: "locked", lock: locked };
  if (unsaved) return { kind: "changed" };
  return savedAt === null ? { kind: "never" } : { kind: "saved", at: savedAt };
}

/** The one line above the buttons, by what comes first; a lock of a review is said above the question. */
function useNote(
  { status, changeableAfterSubmission, lock }: OwnAnswer,
  closed: boolean,
): string | null {
  const { t } = useTranslation("annotationWorkspace");
  if (reviewLockOf(lock) !== null) return null;
  if (closed) return t("notice.closed");
  const submitted = status === "submitted";
  if (!changeableAfterSubmission) return t(submitted ? "notice.final" : "notice.finalAhead");
  return submitted ? t("notice.alreadySubmitted") : null;
}

/** What the status line says, and the way to have it say something. */
function useAnnouncement(): [string, (sentence: string) => void] {
  const [said, setSaid] = useState("");
  const announce = useCallback((sentence: string) => {
    // The same words again are read out only when the text changes.
    setSaid((now) => (now === sentence ? `${sentence} ` : sentence));
  }, []);
  return [said, announce];
}

/** Whether this opening of the item is on the page: a new one is mounted for every other. */
function useStillOpen(): () => boolean {
  const isOpen = useRef(false);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);
  return useCallback(() => isOpen.current, []);
}

/**
 * One item being answered: its question, the answers, and the row that saves
 * and submits them (annotation-answering ui-design §中欄由上而下;
 * annotation-submission ui-design §操作列). The page mounts a new one for
 * another item or for other settings, and for nothing else.
 */
export function ItemAnswering(props: ItemAnsweringProps) {
  const { reading, confirmed, isHeld, outputs, itemNames, position, writes, buttons, titleRef } =
    props;
  const { fields, answer: stored, datasetItemId } = reading.data;
  const item = useMemo(() => answerItem(fields, itemNames), [fields, itemNames]);
  const { t } = useTranslation("annotationWorkspace");
  const [said, announce] = useAnnouncement();
  const open = useOpenAnswer({
    answerKey: writes.keyOf(datasetItemId, roundOf(reading.data)),
    reading,
    confirmed,
    outputs,
    itemNames,
    item,
    position,
    onLost: writes.tellLost,
    onLocked: (now) => {
      announce(t(`lock.${now}.title`));
    },
  });
  const { answer, content, unsaved, writing, settings } = open;
  const area = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const marks = useAnswerFaults({ outputs, item, answers: answer.outputs, content, area });
  useFirstTitle(card, titleRef);

  const { lock } = stored;
  const closed = lock === "round_closed" || writes.isClosed(datasetItemId, roundOf(reading.data));
  const submitted = stored.status === "submitted";
  const locked =
    isHeld || lock !== null || closed || (submitted && !stored.changeableAfterSubmission);
  const note = useNote(stored, closed);
  const noticeId = useId();
  const isStillOpen = useStillOpen();
  const press = async (action: AnswerWrite) => {
    const now = open.contentNow();
    const notice = marks.check(action, now);
    if (notice !== null) {
      writes.notify({ variant: "warning", ...notice });
      return;
    }
    const order = { reading, action, content: now, settings, position, isStillOpen };
    const refused = await writes.write(order);
    if (refused !== null) marks.refuse(action, now, refused);
  };
  return (
    <>
      <div ref={area} className="flex min-w-0 flex-col gap-(--space-md)">
        <LockNotice id={noticeId} lock={lock} />
        <QuestionCard
          fields={fields}
          itemNames={itemNames}
          {...questionParts(outputs)}
          titleRef={titleRef}
        />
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
        state={stateOf(stored, unsaved)}
        writing={writing}
        note={note}
        reasonIds={reviewLockOf(lock) === null ? undefined : lockReasonIds(noticeId)}
        saveOff={locked || submitted}
        submitOff={locked}
        buttons={buttons}
        onPress={(action) => void press(action)}
      />
    </>
  );
}
