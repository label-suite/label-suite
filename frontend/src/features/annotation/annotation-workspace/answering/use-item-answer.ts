import { useMemo } from "react";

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
export interface ItemAnswer extends AnswerChanges {
  /** One entry per output type, in the settings' order. */
  outputs: readonly OutputAnswer[];
}

/** The ways to change an answer; the same functions whatever it holds. */
export interface AnswerChanges {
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

/** Puts a new value in the place of an output type's. */
function changed(outputs: readonly OutputAnswer[], key: string, value: AnswerValue) {
  return outputs.map((output) =>
    output.key === key && !output.bypassed && !output.withheld ? { ...output, value } : output,
  );
}

/** Ticks or unticks 「無法判定」, together with what takes its entities. */
function ticked(outputs: readonly OutputAnswer[], key: string, on: boolean, follower?: string) {
  return outputs.map((output) => {
    if (output.key === key && output.bypassed !== on && !output.withheld)
      return startedOver(output, { bypassed: on, withheld: false });
    if (output.key === follower && output.withheld !== on)
      return startedOver(output, { bypassed: false, withheld: on });
    return output;
  });
}

/** Writes the reason of an output type that is bypassed. */
function explained(outputs: readonly OutputAnswer[], key: string, reason: string) {
  return outputs.map((output) =>
    output.key === key && output.bypassed ? { ...output, bypassReason: reason } : output,
  );
}

/** Changes the whole answer: it is given the one of now, whatever is drawn. */
export type UpdateAnswer = (
  change: (outputs: readonly OutputAnswer[]) => readonly OutputAnswer[],
) => void;

/**
 * The whole answer of one item and the ways to change it (annotation-answering
 * design D5). Where it is kept is the caller's: it outlives the page, but it is
 * never in the address, the browser's storage or the query cache.
 *
 * @param outputs What the controls hold.
 * @param update Changes it; the same function while nothing changes.
 */
export function useItemAnswer(outputs: readonly OutputAnswer[], update: UpdateAnswer): ItemAnswer {
  const changes = useMemo<AnswerChanges>(
    () => ({
      change: (key, value) => {
        update((now) => changed(now, key, value));
      },
      bypass: (key, on, follower) => {
        update((now) => ticked(now, key, on, follower));
      },
      explain: (key, reason) => {
        update((now) => explained(now, key, reason));
      },
    }),
    [update],
  );
  return useMemo(() => ({ outputs, ...changes }), [outputs, changes]);
}
