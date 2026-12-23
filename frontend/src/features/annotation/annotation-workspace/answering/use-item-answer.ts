import { useCallback, useState } from "react";

import { emptyValue, type AnswerValue } from "./answer-values";
import type { PrefillStart } from "./read-prefill";

/** One output type and its prefill. */
export interface OutputStart {
  /** The output type's key; it only tells one from another. */
  key: string;
  /** What the prefill gives it, or nothing. */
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
  /** Why it is; empty when it is not, and until a reason is written. */
  bypassReason: string;
  /**
   * The output type its entities come from is bypassed, so it is empty and
   * bypassed as well, for the same reason; its own tick and reason are gone.
   */
  withheld: boolean;
  /** How many of its relations were cleared when that happened; 0 when it is not known. */
  cleared: number;
  /** The prefilled scores out of range, by dimension; they count until that one is scored. */
  refusedScores: readonly (number | null)[];
  /** Its prefill was brought in, so what was left out of it is to be told. */
  prefilled: boolean;
  /** Its prefill, which it starts over with when 「無法判定」 is taken back; it never changes. */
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
   * over from its prefill. `follower` takes the entities of `key`: it is
   * emptied and starts over with it, and its own tick and reason go in both
   * cases (spec 04-02 §「無法判定」 第 13 條). Until then it cannot be ticked itself.
   */
  bypass: (key: string, on: boolean, follower?: string) => void;
  /** Writes the reason of an output type that is bypassed; does nothing to another one. */
  explain: (key: string, reason: string) => void;
}

/** The output type started over: with its prefill, or empty while either of the two is on. */
function startedOver(
  { key, value, start, prefilled }: OutputAnswer,
  { bypassed, withheld }: Pick<OutputAnswer, "bypassed" | "withheld">,
): OutputAnswer {
  const { value: held, refusedScores } = start;
  const cleared = withheld && value.kind === "triples" ? value.triples.length : 0;
  const rest = { key, bypassed, withheld, cleared, bypassReason: "", start };
  if (!bypassed && !withheld) return { ...rest, value: held, refusedScores, prefilled: true };
  const empty =
    held.kind === "scores"
      ? { ...held, values: held.values.map(() => null) }
      : emptyValue(held.kind, { dimensions: [] });
  return { ...rest, value: empty, refusedScores: refusedScores.map(() => null), prefilled };
}

/**
 * The whole answer of one item (annotation-answering design D5, ui-design
 * §答案放在哪裡). It is only here: not in the address, the browser's storage or
 * the query cache. What it begins with is read once, when the component that
 * calls this is mounted, so nothing that is read later changes what was answered; a
 * new item, or a task whose settings changed, mounts a new one.
 *
 * @param begin Gives the answer to begin with; called once.
 */
export function useItemAnswer(begin: () => readonly OutputAnswer[]): ItemAnswer {
  const [outputs, setOutputs] = useState(begin);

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
        if (output.key === key && output.bypassed !== on && !output.withheld)
          return startedOver(output, { bypassed: on, withheld: false });
        if (output.key === follower && output.withheld !== on)
          return startedOver(output, { bypassed: false, withheld: on });
        return output;
      }),
    );
  }, []);
  const explain = useCallback((key: string, reason: string) => {
    setOutputs((now) =>
      now.map((output) =>
        output.key === key && output.bypassed ? { ...output, bypassReason: reason } : output,
      ),
    );
  }, []);
  return { outputs, change, bypass, explain };
}
