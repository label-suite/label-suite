import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { deviceToday } from "@/lib/date";

import { FilterPanel } from "./filter-panel";
import { MonthPanel, type DateRange } from "./month-panel";
import { spacedLabel } from "./words";

export type { DateRange } from "./month-panel";

/** Props of {@link DateRangeFilter}. */
export interface DateRangeFilterProps {
  /** The column's name, in the interface language. */
  label: string;
  /** The range chosen now, `YYYY-MM-DD`; null where that end is open. */
  value: DateRange;
  /** Another range was chosen, or both ends null to clear it. Not called for the same one again. */
  onChange: (value: DateRange) => void;
  /** The day it is, `YYYY-MM-DD`, where the list goes by a place's day; the device's when omitted. */
  today?: string;
}

/** The range in words; undefined when there is none. */
function rangeText(t: TFunction<"listControls">, { from, to }: DateRange): string | undefined {
  if (from !== null && to !== null) return t("between", { from, to });
  if (from !== null) return t("since", { from });
  return to === null ? undefined : t("until", { to });
}

/**
 * A filter of a range of days (spec 03-01 §篩選按鈕): two picks in a calendar,
 * and nothing is told before the second. It shows the value the list gives and
 * keeps none of its own.
 */
export function DateRangeFilter({ label, value, onChange, today }: DateRangeFilterProps) {
  const { t, i18n } = useTranslation("listControls");
  const chosen = rangeText(t, value);
  return (
    <FilterPanel
      role="dialog"
      label={label}
      className="w-73 p-3"
      trigger={{
        text: chosen ?? label,
        name: chosen === undefined ? label : t("named", { label, value: chosen }),
        removal:
          chosen === undefined
            ? undefined
            : {
                name: t("clear", { label: spacedLabel(label, i18n.language) }),
                onRemove: () => {
                  onChange({ from: null, to: null });
                },
              },
      }}
    >
      {(close) => (
        <MonthPanel
          value={value}
          today={today ?? deviceToday()}
          onPick={(range) => {
            close();
            if (range.from !== value.from || range.to !== value.to) onChange(range);
          }}
        />
      )}
    </FilterPanel>
  );
}
