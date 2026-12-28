import { useTranslation } from "react-i18next";

import { FilterPanel } from "./filter-panel";
import { OptionPanel, type FilterOption } from "./option-panel";
import { spacedLabel } from "./words";

/** Props of {@link SingleFilter}. */
export interface SingleFilterProps<T extends string> {
  /** The column's name, in the interface language. */
  label: string;
  /** What can be chosen, in order; empty while it is not known yet. */
  options: readonly FilterOption<T>[];
  /** What is chosen now; null for nothing. */
  value: T | null;
  /** Another value was chosen, or null to clear it. Not called for the same one again. */
  onChange: (value: T | null) => void;
}

/**
 * A filter of one choice (spec 03-01 §篩選按鈕). It shows the value the list
 * gives and keeps none of its own; the address is the list's.
 */
export function SingleFilter<T extends string>({
  label,
  options,
  value,
  onChange,
}: SingleFilterProps<T>) {
  const { t, i18n } = useTranslation("listControls");
  // A value without an option still filters: it stays chosen, under the column's name.
  const chosen = options.find((option) => option.value === value)?.label;
  return (
    <FilterPanel
      role="listbox"
      label={label}
      trigger={{
        text: chosen ?? label,
        name: chosen === undefined ? label : t("named", { label, value: chosen }),
        disabled: options.length === 0,
        removal:
          value === null
            ? undefined
            : {
                name: t("clear", { label: spacedLabel(label, i18n.language) }),
                onRemove: () => {
                  onChange(null);
                },
              },
      }}
    >
      {(close) => (
        <OptionPanel
          options={options}
          isChosen={(each) => each === value}
          onPick={(picked) => {
            close();
            if (picked !== value) onChange(picked);
          }}
        />
      )}
    </FilterPanel>
  );
}
