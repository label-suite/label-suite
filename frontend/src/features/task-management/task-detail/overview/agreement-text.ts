/**
 * How a round's IAA is written (ui-design §IAA 怎麼寫; spec 03-03 §每一種輸出
 * 類型的 IAA 怎麼寫). Pure. The backend decides what is met and what the round's
 * result is; this only words it. It looks at whether an output type has a
 * target, a value and an automatic metric, never at which type it is (Hard
 * Rule 5). A round still running, computing or failed has a dash and nothing
 * about its output types.
 */
import type {
  TaskOutputAgreementData,
  TaskTrialRoundData,
} from "@/api/generated/label-suite.schemas";

import { formatThreshold } from "../settings/sampling/agreement-rows";
import type { OverviewText } from "./overview-model";

/** A figure as shown in every language, or the words for having none. */
export type FigureText = string | OverviewText;

const EMPTY: OverviewText = { key: "overview.metrics.empty" };
const NOT_COMPUTABLE: OverviewText = { key: "overview.metrics.notComputable" };

/** Why there is no agreement at all with one annotator: the sampling settings' own sentence. */
export const SINGLE_ANNOTATOR_NOTE: OverviewText = {
  key: "settings.sampling.singleAnnotatorNote",
};

/** One output type's line in the round table. */
export interface AgreementLine {
  /** The type's key, unique in the round. */
  outputType: string;
  /** Its name; null when it is the round's only type. */
  name: string | null;
  /** Its IAA. */
  iaa: FigureText;
  /** The standard deviation beside it. */
  std: FigureText;
}

/** One reminder: the condition's name and what it says. */
export interface ReminderText {
  /** What it is about, unique in the round. */
  id: string;
  /** The row's name. */
  label: OverviewText;
  /** What it says. */
  value: OverviewText;
}

/** The result word of a round, a key of `overview.rounds.results`. */
export type RoundResult =
  "inProgress" | "computing" | "computationFailed" | "passed" | "failed" | "undetermined";

function iaaText({ status, value }: TaskOutputAgreementData): FigureText {
  if (status === "not_measured") return { key: "overview.rounds.notMeasured" };
  return value === null ? NOT_COMPUTABLE : formatThreshold(value);
}

function stdText({ status, std }: TaskOutputAgreementData): FigureText {
  if (status === "uncomputable") return NOT_COMPUTABLE;
  return std === null ? EMPTY : formatThreshold(std);
}

/** The latest round's figure: its one value, how many targets were met, or why there is none. */
export function latestIaaText(round: TaskTrialRoundData | null): FigureText {
  const agreement = round?.agreement ?? null;
  if (agreement === null) return EMPTY;
  const { metCount: passed, thresholdCount: total, outputs } = agreement;
  if (total === 0) return { key: "overview.metrics.notApplicable" };
  const [first] = outputs;
  if (outputs.length === 1 && first !== undefined) return iaaText(first);
  return { key: "overview.metrics.passedCount", values: { passed, total } };
}

/** The round's lines, one per output type; null while it has no IAA to write. */
export function agreementLines({ agreement }: TaskTrialRoundData): AgreementLine[] | null {
  if (agreement === null) return null;
  const { outputs } = agreement;
  return outputs.map((output) => ({
    outputType: output.outputType,
    name: outputs.length === 1 ? null : output.name,
    iaa: iaaText(output),
    std: stdText(output),
  }));
}

/** The round's result; the decision box and the table both follow it. */
export function roundResult({ iaaStatus, agreement }: TaskTrialRoundData): RoundResult {
  if (iaaStatus === null) return "inProgress";
  if (iaaStatus === "pending") return "computing";
  if (iaaStatus === "failed") return "computationFailed";
  return agreement?.result ?? "undetermined";
}

/** More decimals than any two different numbers from -1 to 1 worth telling apart need. */
const MAX_DECIMALS = 17;

/** Both numbers with two decimals, or with as many as it takes to tell them apart. */
function tellApart(value: number, target: number): { alpha: string; target: string } {
  let decimals = 2;
  while (
    decimals < MAX_DECIMALS &&
    formatThreshold(value, decimals) === formatThreshold(target, decimals)
  ) {
    decimals += 1;
  }
  return { alpha: formatThreshold(value, decimals), target: formatThreshold(target, decimals) };
}

function belowTarget(
  { outputType, name, value, threshold, met }: TaskOutputAgreementData,
  named: boolean,
): ReminderText[] {
  if (met !== false || value === null || threshold === null) return [];
  const numbers = tellApart(value, threshold);
  return [
    {
      id: outputType,
      label: { key: "overview.conditions.labels.iaaBelowTarget" },
      value: named
        ? {
            key: "overview.conditions.values.iaaBelowTargetNamed",
            values: { ...numbers, type: name },
          }
        : { key: "overview.conditions.values.iaaBelowTarget", values: numbers },
    },
  ];
}

/**
 * What to be reminded of before going on from this round: every output type
 * below its target, or that the round could not be decided; nothing when it
 * passed or has no IAA yet.
 *
 * @param singleAnnotator Whether the platform says one person did the whole
 *   round, which is then why it could not be decided.
 */
export function reminderTexts(round: TaskTrialRoundData, singleAnnotator = false): ReminderText[] {
  const { agreement, roundNo } = round;
  if (agreement === null) return [];
  if (agreement.result === "undetermined") {
    return [
      {
        id: "undetermined",
        label: { key: "overview.conditions.labels.iaaUndetermined" },
        value: singleAnnotator
          ? SINGLE_ANNOTATOR_NOTE
          : { key: "overview.conditions.values.iaaUndetermined", values: { round: roundNo } },
      },
    ];
  }
  const named = agreement.outputs.length > 1;
  return agreement.outputs.flatMap((output) => belowTarget(output, named));
}
