import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { FilterPanel } from "./filter-panel";
import { OptionPanel, type FilterOption } from "./option-panel";
import { spacedLabel } from "./words";

/** Props of {@link PeopleFilter}. */
export interface PeopleFilterProps<T extends string> {
  /** The column's name, in the interface language. */
  label: string;
  /** Who can be chosen, in order; empty while it is not known yet. */
  options: readonly FilterOption<T>[];
  /** Who is chosen now; empty for nobody. */
  value: readonly T[];
  /** Others were chosen, in the order of the options; empty to clear it. */
  onChange: (value: T[]) => void;
}

/** The first chosen one, and how many there are; undefined when none of them is an option. */
function chosenText<T extends string>(
  t: TFunction<"listControls">,
  options: readonly FilterOption<T>[],
  value: readonly T[],
): string | undefined {
  const first = options.find((option) => value.includes(option.value))?.label;
  if (first === undefined || value.length < 2) return first;
  return t("several", { first, all: value.length, rest: value.length - 1 });
}

/**
 * A filter of several people (spec 03-01 §篩選按鈕): every tick applies at once
 * and the panel stays open. Like the filter of one choice it shows the value
 * the list gives and keeps none of its own.
 */
export function PeopleFilter<T extends string>({
  label,
  options,
  value,
  onChange,
}: PeopleFilterProps<T>) {
  const { t, i18n } = useTranslation("listControls");
  const chosen = chosenText(t, options, value);

  const toggle = (picked: T) => {
    const next = options
      .map((option) => option.value)
      .filter((each) => value.includes(each) !== (each === picked));
    // Somebody without an option still filters, and only the × takes them out.
    const unknown = value.filter((each) => !options.some((option) => option.value === each));
    onChange([...next, ...unknown]);
  };

  return (
    <FilterPanel
      role="group"
      label={label}
      trigger={{
        text: chosen ?? label,
        name: chosen === undefined ? label : t("named", { label, value: chosen }),
        disabled: options.length === 0,
        removal:
          value.length === 0
            ? undefined
            : {
                name: t("clear", { label: spacedLabel(label, i18n.language) }),
                onRemove: () => {
                  onChange([]);
                },
              },
      }}
    >
      {() => (
        <OptionPanel
          several
          options={options}
          isChosen={(each) => value.includes(each)}
          onPick={toggle}
        />
      )}
    </FilterPanel>
  );
}
