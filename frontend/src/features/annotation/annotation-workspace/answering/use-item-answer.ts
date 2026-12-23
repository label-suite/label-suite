import { useCallback, useState } from "react";

import { emptyValue, type AnswerValue } from "./answer-values";
import type { PrefillStart } from "./read-prefill";

/** One output type and what its control starts with. */
export interface OutputStart {
  /** The output type's key; it only tells one from another. */
  key: string;
  /** What it starts with. */
  start: PrefillStart;
}

/** One output type's answer. */
export interface OutputAnswer {
  /** The output type's key. */
  key: string;
  /** What its control holds. */
  value: AnswerValue;
  /** 「無法判定」 is ticked, so nothing else is answered. */
  bypassed: boolean;
  /** The prefilled scores out of range, by dimension; they count until that one is scored. */
  refusedScores: readonly (number | null)[];
  /** What it started with; it never changes. */
  start: PrefillStart;
}

/** The whole answer of an item, and the ways to change it. */
export interface ItemAnswer {
  /** One entry per output type, in the settings' order. */
  outputs: readonly OutputAnswer[];
  /** Puts a new value in the place of an output type's; does nothing to one that is bypassed. */
  change: (key: string, value: AnswerValue) => void;
  /** Ticks 「無法判定」, which clears that one, or takes it back, which starts it over. */
  bypass: (key: string, on: boolean) => void;
}

function begun({ key, start }: OutputStart): OutputAnswer {
  const { value, refusedScores } = start;
  return { key, value, bypassed: false, refusedScores, start };
}

function cleared({ key, start }: OutputStart): OutputAnswer {
  const { value, refusedScores } = start;
  const empty =
    value.kind === "scores"
      ? { ...value, values: value.values.map(() => null) }
      : emptyValue(value.kind, { dimensions: [] });
  return { key, value: empty, bypassed: true, refusedScores: refusedScores.map(() => null), start };
}

/**
 * The whole answer of one item (annotation-answering design D5, ui-design
 * §答案放在哪裡). It is only here: not in the address, the browser's storage or
 * the query cache. The prefill is read once, when the component that calls
 * this is mounted, so nothing that is read later changes what was answered; a
 * new item, or a task whose settings changed, mounts a new one.
 *
 * @param begin Gives every output type and what it starts with; called once.
 */
export function useItemAnswer(begin: () => readonly OutputStart[]): ItemAnswer {
  const [starts] = useState(begin);
  const [outputs, setOutputs] = useState<readonly OutputAnswer[]>(() => starts.map(begun));

  const change = useCallback((key: string, value: AnswerValue) => {
    setOutputs((now) =>
      now.map((output) => (output.key === key && !output.bypassed ? { ...output, value } : output)),
    );
  }, []);
  const bypass = useCallback(
    (key: string, on: boolean) => {
      const start = starts.find((each) => each.key === key);
      if (start === undefined) return;
      setOutputs((now) =>
        now.map((output) =>
          output.key === key && output.bypassed !== on
            ? on
              ? cleared(start)
              : begun(start)
            : output,
        ),
      );
    },
    [starts],
  );
  return { outputs, change, bypass };
}
