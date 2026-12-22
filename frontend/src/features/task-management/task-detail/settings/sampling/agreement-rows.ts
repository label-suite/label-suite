/**
 * What the sampling section shows for each output type's agreement metric
 * (iaa-metric-registry design D4; ui-design §每一列怎麼呈現). The task's
 * settings, the options' metrics and the stored thresholds become one ordered
 * list that the view and the editor both read. Its three states — a default
 * threshold, a metric without one yet, no automatic metric — follow from the
 * data alone, so registering a threshold later changes no code (Hard Rule 5).
 */
import type {
  TaskCreationOptionsData,
  TaskSettingsDetailData,
} from "@/api/generated/label-suite.schemas";

/** One output type of the task with its metric and threshold. */
export interface AgreementRow {
  /** The output type's key. */
  outputType: string;
  /** Its name in the interface language. */
  typeName: string;
  /** Its metric's name from the platform; null when it never has an automatic one. */
  metricName: string | null;
  /** The registered default threshold; null while there is none. */
  defaultThreshold: number | null;
  /** The threshold in force, as the platform worked it out; null when there is none. */
  effectiveThreshold: number | null;
  /** True while a basics save reset its target and no sampling save followed. */
  wasReset: boolean;
}

/** The task's output types in the task's order, each with its metric and threshold. */
export function agreementRows(
  detail: TaskSettingsDetailData,
  options: TaskCreationOptionsData,
): AgreementRow[] {
  const types = new Map(
    options.categories.flatMap((category) =>
      category.outputTypes.map((type) => [type.key, type] as const),
    ),
  );
  return detail.sampling.agreementThresholds.map((stored) => {
    const type = types.get(stored.outputType);
    const metric = type?.agreementMetric ?? null;
    return {
      outputType: stored.outputType,
      typeName: type?.name ?? stored.outputType,
      metricName: metric?.name ?? null,
      defaultThreshold: metric?.defaultThreshold ?? null,
      effectiveThreshold: stored.effectiveThreshold,
      wasReset: stored.wasReset,
    };
  });
}

/** The output types that take a target threshold: those with a registered default. */
export function fillableTypes(rows: readonly AgreementRow[]): string[] {
  return rows.filter((row) => row.defaultThreshold !== null).map((row) => row.outputType);
}

// `toFixed(2)` is not an option: it writes 0.745 as 0.74 (design D4).
function fixedDecimals(decimals: number): Intl.NumberFormat {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

const TWO_DECIMALS = fixedDecimals(2);

/**
 * A threshold in the view and in a field's placeholder: two decimals, rounded.
 *
 * @param decimals More of them, where two numbers would look the same.
 */
export function formatThreshold(value: number, decimals = 2): string {
  return (decimals === 2 ? TWO_DECIMALS : fixedDecimals(decimals)).format(value);
}

/**
 * A stored threshold, from 0 to 1, as a field's text: whole, never in
 * scientific notation. It writes out the exponent of the number's shortest
 * text, so the text reads back as the same number; `Intl.NumberFormat` stops at
 * 100 decimals and would write 1e-101 as 0.
 */
export function thresholdText(value: number): string {
  const [mantissa = "", exponent] = String(value).split("e-");
  if (exponent === undefined) return mantissa;
  return `0.${"0".repeat(Number(exponent) - 1)}${mantissa.replace(".", "")}`;
}

/** A threshold in the impact question: whole, with at least two decimals. */
export function formatFullThreshold(value: number): string {
  const [whole = "", decimals = ""] = thresholdText(value).split(".");
  return `${whole}.${decimals.padEnd(2, "0")}`;
}
