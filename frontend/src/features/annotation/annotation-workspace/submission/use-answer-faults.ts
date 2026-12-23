/**
 * What is marked as wrong on the page (annotation-submission ui-design
 * §送出被擋). Nothing is marked before a button was pressed; what was marked is
 * looked at again with every change, and the mark goes with what was wrong. It
 * belongs to the item on the page and goes with it.
 */
import { useLayoutEffect, useMemo, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { sameValue } from "@/lib/same-value";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import type { OutputAnswer } from "../answering/use-item-answer";
import { faultsOf, noticeOfFaults, type OutputFault } from "./answer-faults";
import { checkSentAnswer, type AnswerError } from "./check-sent-answer";
import type { StoredOutput } from "./stored-answer";
import type { AnswerWrite } from "./unsaved-answers";

/** What was wrong when a button was pressed. */
interface Marked {
  action: AnswerWrite;
  /** The output types that were wrong and have not been put right since. */
  keys: ReadonlySet<string>;
  /** What the platform refused, with the answer it refused; the browser finds nothing wrong with it. */
  refused: readonly { error: AnswerError; output: StoredOutput | undefined }[];
}

/** What is marked, and the ways to mark it. */
export interface AnswerFaults {
  /** What is wrong with each output type that is marked. */
  faults: ReadonlyMap<string, OutputFault>;
  /**
   * Looks at the whole answer before it is written, and marks what is wrong.
   *
   * @returns The words of the notice; null when nothing is wrong.
   */
  check: (action: AnswerWrite, content: readonly StoredOutput[]) => FaultNotice | null;
  /** Marks what the platform found wrong with `content`. */
  refuse: (
    action: AnswerWrite,
    content: readonly StoredOutput[],
    errors: readonly AnswerError[],
  ) => void;
}

/** The words of the notice. */
export type FaultNotice = ReturnType<typeof noticeOfFaults>;

/** What is open. */
interface FaultOptions {
  outputs: readonly OutputType[];
  item: AnswerItem;
  /** What the controls hold. */
  answers: readonly OutputAnswer[];
  /** The same as it is sent. */
  content: readonly StoredOutput[];
  /** The middle column's part with the question and the answers. */
  area: RefObject<HTMLElement | null>;
}

const indexOf = ({ field }: AnswerError) => Number(/^outputs\.(\d+)/.exec(field)?.[1] ?? -1);

/** The sentence that stands where a pair's texts would be, or in the place of all answers. */
const WHOLE_ITEM = "[data-testid=ws-missing-content], [data-testid=ws-task-incomplete]";

/** What to go to in a block: its missing reason, the sentence it had already, or itself. */
function placeIn(block: HTMLElement): HTMLElement {
  if (block.querySelector("[data-testid=ws-output-error]") !== null) return block;
  return block.querySelector<HTMLElement>("textarea[aria-invalid=true], [role=alert]") ?? block;
}

/** Takes the focus to the first thing that is wrong, as it stands on the page. */
export function focusFault(area: HTMLElement | null, isWholeItem: boolean): void {
  const selector = isWholeItem ? `${WHOLE_ITEM}, [data-fault]` : "[data-fault]";
  const first = area?.querySelector<HTMLElement>(selector);
  if (first == null) return;
  const place = first.matches("[data-fault]") ? placeIn(first) : first;
  if (place.tabIndex < 0) place.tabIndex = -1;
  place.focus();
}

/** Marks what keeps the answer from being written. */
export function useAnswerFaults(options: FaultOptions): AnswerFaults {
  const { outputs, item, answers, content, area } = options;
  const { t } = useTranslation("annotationWorkspace");
  const [marked, setMarked] = useState<Marked | null>(null);
  const [press, setPress] = useState({ count: 0, isWholeItem: false });

  const errors = useMemo(() => {
    if (marked === null) return [];
    const isMarked = (error: AnswerError) => marked.keys.has(outputs[indexOf(error)]?.key ?? "");
    const refused = marked.refused.filter(({ error, output }) =>
      sameValue(content[indexOf(error)], output),
    );
    return [
      ...checkSentAnswer(content, outputs, item, marked.action).filter(isMarked),
      ...refused.map(({ error }) => error),
    ];
  }, [marked, content, outputs, item]);
  const faults = useMemo(
    () => faultsOf(errors, outputs, answers, item, t),
    [errors, outputs, answers, item, t],
  );

  // What was put right is not marked again before the next press.
  if (marked !== null && [...marked.keys].some((key) => !faults.has(key))) {
    const refused = marked.refused.filter(({ error }) => errors.includes(error));
    setMarked({ ...marked, keys: new Set(faults.keys()), refused });
  }

  useLayoutEffect(() => {
    if (press.count > 0) focusFault(area.current, press.isWholeItem);
  }, [press, area]);

  const mark = (next: Marked, isWholeItem: boolean) => {
    setMarked(next);
    setPress(({ count }) => ({ count: count + 1, isWholeItem }));
  };
  return {
    faults,
    check: (action, now) => {
      const found = checkSentAnswer(now, outputs, item, action);
      if (found.length === 0) {
        setMarked(null);
        return null;
      }
      const words = faultsOf(found, outputs, answers, item, t);
      const isWholeItem = found.some(({ code }) => code === "input_missing");
      mark({ action, keys: new Set(words.keys()), refused: [] }, isWholeItem);
      return noticeOfFaults(found, words, item, t);
    },
    refuse: (action, sent, found) => {
      const refused = found.map((error) => ({ error, output: sent[indexOf(error)] }));
      const keys = found.map((error) => outputs[indexOf(error)]?.key).filter((key) => key != null);
      mark({ action, keys: new Set(keys), refused }, false);
    },
  };
}
