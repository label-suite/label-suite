/** Building the next-step card's condition rows out of `taskDetail` texts. Pure. */
import type { i18n as I18n } from "i18next";

import type { ConditionItem, ConditionPlace } from "./condition-list";
import { conditionRowId } from "./next-step-ids";
import type { OverviewText } from "./overview-model";

/** The `taskDetail` translate function. */
export type Translate = (key: string, options?: Record<string, unknown>) => string;

/**
 * Translates in the language of the moment it is called. A hook's own `t`
 * keeps the language of its render, which a request can outlast.
 */
export function currentTranslate(i18n: I18n): Translate {
  return (key, options) => i18n.t(key, { ...options, ns: "taskDetail" });
}

/** One condition before it is worded. */
export interface ConditionRow {
  /** The row's name, unique in the card. */
  name: string;
  /** What is required. */
  label: OverviewText;
  /** Why it is not met, or null once it is. */
  unmet: OverviewText | null;
  /** The value once it is met; left out when the label says it all. */
  met?: OverviewText;
  /** Where it can be dealt with while it is not met; null for nowhere. */
  place?: ConditionPlace | null;
}

/** The text of a condition that does not hold. */
export function gap(name: string, values?: OverviewText["values"]): OverviewText {
  return { key: `overview.conditions.gaps.${name}`, ...(values === undefined ? {} : { values }) };
}

/** One row: unmet with its gap and where to deal with it, or met with its current value, if it has one. */
export function conditionItem(
  t: Translate,
  { name, label, unmet, met, place = null }: ConditionRow,
): ConditionItem {
  const value = unmet ?? met;
  return {
    id: conditionRowId(name),
    status: unmet === null ? "met" : "unmet",
    label: t(label.key, { ...label.values }),
    ...(value === undefined ? {} : { value: t(value.key, { ...value.values }) }),
    ...(unmet === null || place === null
      ? {}
      : { link: { to: place, label: t(`overview.conditions.links.${place}`) } }),
  };
}
