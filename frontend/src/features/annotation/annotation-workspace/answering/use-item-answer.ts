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
  /** The output type its entities come from is bypassed, so it is empty as well. */
  withheld: boolean;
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
  /**
   * Ticks 「無法判定」, which clears that one, or takes it back, which starts it
   * over. `follower` takes the entities of `key`: it is emptied and starts over
   * with it, and its own tick stays what it is.
   */
  bypass: (key: string, on: boolean, follower?: string) => void;
}

/** The output type as it starts: with its prefill, or empty while either of the two is on. */
function startedOver(
  { key, start }: OutputStart,
  { bypassed, withheld }: Pick<OutputAnswer, "bypassed" | "withheld">,
): OutputAnswer {
  const { value, refusedScores } = start;
  if (!bypassed && !withheld) return { key, value, refusedScores, bypassed, withheld, start };
  const empty =
    value.kind === "scores"
      ? { ...value, values: value.values.map(() => null) }
      : emptyValue(value.kind, { dimensions: [] });
  return {
    key,
    value: empty,
    refusedScores: refusedScores.map(() => null),
    bypassed,
    withheld,
    start,
  };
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
  const [outputs, setOutputs] = useState<readonly OutputAnswer[]>(() =>
    begin().map((start) => startedOver(start, { bypassed: false, withheld: false })),
  );

  const change = useCallback((key: string, value: AnswerValue) => {
    setOutputs((now) =>
      now.map((output) =>
        output.key === key && !output.bypassed && !output.withheld ? { ...output, value } : output,
      ),
    );
  }, []);
  const bypass = useCallback((key: string, on: boolean, follower?: string) => {
    setOutputs((now) =>
      now.map((output) => {
        if (output.key === key && output.bypassed !== on)
          return startedOver(output, { ...output, bypassed: on });
        if (output.key === follower && output.withheld !== on)
          return startedOver(output, { ...output, withheld: on });
        return output;
      }),
    );
  }, []);
  return { outputs, change, bypass };
}
