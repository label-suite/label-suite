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

/**
 * The most decimals `Intl.NumberFormat` takes. Fewer would write a very small
 * threshold as 0 (design D4).
 */
const ALL_DECIMALS = 100;

// Thresholds are plain decimals in both languages. `toFixed(2)` is not an
// option: it writes 0.745 as 0.74 (design D4).
const TWO_DECIMALS = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const AT_LEAST_TWO_DECIMALS = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: ALL_DECIMALS,
});
const AS_STORED = new Intl.NumberFormat("en-US", {
  useGrouping: false,
  maximumFractionDigits: ALL_DECIMALS,
});

/** A threshold in the view and in a field's placeholder: two decimals, rounded. */
export function formatThreshold(value: number): string {
  return TWO_DECIMALS.format(value);
}

/** A threshold in the impact question: whole, with at least two decimals. */
export function formatFullThreshold(value: number): string {
  return AT_LEAST_TWO_DECIMALS.format(value);
}

/** A stored threshold as a field's text: whole, never in scientific notation. */
export function thresholdText(value: number): string {
  return AS_STORED.format(value);
}
