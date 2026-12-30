/**
 * The answer of the item on the page (annotation-submission design D4, D5;
 * ui-design §還沒存的內容). It starts from what was not saved, else from what is
 * stored, else from the prefills; from then on it is kept outside the page, so
 * a change is never lost with the page.
 */
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import { answeringKey } from "../answering/answering-key";
import { prefilledAnswer, startsOf, storedAnswer } from "../answering/output-starts";
import { useItemAnswer, type ItemAnswer, type OutputAnswer } from "../answering/use-item-answer";
import type { ItemReading } from "../annotation-workspace-cache";
import { IsReadingFirst } from "../guideline-files-context";
import { roundOf } from "../workspace-rules";
import { reviewLockOf, type ReviewLock } from "./answer-lock";
import { sentAnswer } from "./sent-answer";
import type { StoredOutput } from "./stored-answer";
import {
  discardAnswer,
  getAnswer,
  isUnsaved,
  keptAnswer,
  placeAnswer,
  refreshAnswer,
  startAnswer,
  subscribeUnsavedAnswers,
  updateAnswer,
  writeUnderWay,
  type AnswerRead,
  type AnswerWrite,
} from "./unsaved-answers";
import { leadClock, useLeadTime } from "./use-lead-time";

/** What is open. */
export interface OpenAnswerOptions {
  /** The key of what is kept of the item. */
  answerKey: string;
  /** The item as it was read. */
  reading: ItemReading;
  /** Its own read has answered; false for a copy that stands in for it. */
  confirmed: boolean;
  /** The task's output types, in order. */
  outputs: readonly OutputType[];
  /** The names of a pair's texts. */
  itemNames: readonly string[];
  /** The item as the controls look at it. */
  item: AnswerItem;
  /** Its place in his own list; null while it is not known. */
  position: number | null;
  /** What he had filled in could not be kept: tells him, and which lock of a review took it. */
  onLost: (lock: ReviewLock | null) => void;
  /** A later reading has a lock of a review, and nothing of his is lost: tells who cannot see it. */
  onLocked: (lock: ReviewLock) => void;
}

/** The answer of the item on the page. */
export interface OpenAnswer {
  /** The whole answer, and the ways to change it. */
  answer: ItemAnswer;
  /** The same as it is sent, by now. */
  contentNow: () => readonly StoredOutput[];
  /** The same as it is sent, as it is drawn. */
  content: readonly StoredOutput[];
  /** It has changes that are not saved. */
  unsaved: boolean;
  /** What is being written of it. */
  writing: AnswerWrite | null;
  /** What the settings hold, as one string. */
  settings: string;
}

/**
 * Whether what he changed has to go: a review has locked the item, or it is
 * submitted and final. A round that has ended comes before the latter and
 * leaves his words to be read.
 */
function isGivenUp({ data: { answer } }: ItemReading): boolean {
  if (answer.lock !== null) return reviewLockOf(answer.lock) !== null;
  return answer.status === "submitted" && !answer.changeableAfterSubmission;
}

/** What the reading alone gives the controls. */
function useReadAnswer({ reading, outputs, item }: OpenAnswerOptions) {
  const { prefills } = reading.data;
  const stored = reading.data.answer.outputs;
  return useMemo(() => {
    const held =
      stored === null
        ? prefilledAnswer(startsOf(outputs, item, prefills))
        : storedAnswer(outputs, item, prefills, stored);
    return { outputs: held, content: sentAnswer(held, outputs, item) };
  }, [stored, prefills, outputs, item]);
}

/** Opens the item, and takes what is read of it later. */
function useOpening(
  options: OpenAnswerOptions,
  fresh: ReturnType<typeof useReadAnswer>,
  settings: string,
): void {
  const { answerKey: key, reading, confirmed, position, onLost, onLocked } = options;
  const { status, revision } = reading.data.answer;
  const read: AnswerRead = { status, revision, settings, round: roundOf(reading.data) };
  const lock = reviewLockOf(reading.data.answer.lock);
  const lockBefore = useRef(lock);

  const start = () => {
    const clock = leadClock({ timestamp: reading.meta.timestamp, receivedAt: reading.receivedAt });
    startAnswer(key, { ...read, ...fresh, position, clock });
  };
  const startOver = () => {
    discardAnswer(key);
    // What was sent of it is told once its answer is there.
    if (writeUnderWay(key) === null) onLost(lock);
    start();
  };
  // The page is mounted anew for another item and for other settings, so this is the opening.
  useLayoutEffect(() => {
    const found = keptAnswer(key, read);
    if (found.kind === "outdated") startOver();
    else if (found.kind === "none") start();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for an opening; a later reading is the next effect's
  }, [key]);

  useEffect(() => {
    if (!confirmed) return;
    const found = keptAnswer(key, read);
    const isNews = lock !== null && lockBefore.current === null;
    lockBefore.current = lock;
    if (found.kind === "outdated" || (found.kind === "kept" && isGivenUp(reading))) {
      // Within a round a write under way finds that out for itself.
      const isOfRound = getAnswer(key)?.round === read.round;
      if (writeUnderWay(key) === null || !isOfRound) startOver();
      return;
    }
    if (isNews && writeUnderWay(key) === null) onLocked(lock);
    if (getAnswer(key) === null) start();
    else refreshAnswer(key, { ...read, ...fresh, position });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for a reading
  }, [key, confirmed, reading, settings]);

  useEffect(() => {
    placeAnswer(key, position);
  }, [key, position]);
}

/** Opens the item's answer; the caller is mounted anew for another item and for other settings. */
export function useOpenAnswer(options: OpenAnswerOptions): OpenAnswer {
  const { answerKey: key, outputs, itemNames, item } = options;
  const settings = useMemo(() => answeringKey("", outputs, itemNames), [outputs, itemNames]);
  const fresh = useReadAnswer(options);
  useOpening(options, fresh, settings);

  const kept = useSyncExternalStore(subscribeUnsavedAnswers, () => getAnswer(key));
  const unsaved = useSyncExternalStore(subscribeUnsavedAnswers, () => isUnsaved(key));
  const writing = useSyncExternalStore(subscribeUnsavedAnswers, () => writeUnderWay(key));
  const isReadingFirst = useContext(IsReadingFirst);
  useLeadTime(isReadingFirst ? null : (kept?.clock ?? null));

  const contentOf = useCallback(
    (held: readonly OutputAnswer[]) => sentAnswer(held, outputs, item),
    [outputs, item],
  );
  const update = useCallback(
    (change: (now: readonly OutputAnswer[]) => readonly OutputAnswer[]) => {
      updateAnswer(key, change, contentOf);
    },
    [key, contentOf],
  );
  // What was kept under other settings has no place in these controls; the opening clears it.
  const shown = kept?.settings === settings ? kept : fresh;
  return {
    answer: useItemAnswer(shown.outputs, update),
    content: shown.content,
    contentNow: () => getAnswer(key)?.content ?? fresh.content,
    unsaved,
    writing,
    settings,
  };
}
