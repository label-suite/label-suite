import { useTranslation } from "react-i18next";

import type { BooleanField } from "@/api/generated/label-suite.schemas";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

import { invalidProps, type FieldEditorProps } from "./field-a11y";

/**
 * A `boolean` field as a switch card (ui-design §設定面板「開關欄位」; the
 * prototype's `.schema-toggle-card`): the whole card is the label, with the
 * name and its state word on the left and the switch on the right; when on,
 * the card turns the primary soft fill with a primary 38% border (the
 * primary border colour in dark), as `.schema-toggle-card.is-on` does. The state word describes the switch.
 */
export function ToggleCard({
  field,
  outputType,
  settings,
  onChange,
  blocker,
}: FieldEditorProps<BooleanField>) {
  const { t } = useTranslation("taskNew");
  const id = `${outputType}-${field.key}`;
  const on = settings[field.key] === true;

  return (
    <label
      htmlFor={id}
      data-state={on ? "on" : "off"}
      className={cn(
        "mt-(--space-sm) flex cursor-pointer items-center justify-between gap-(--space-md) rounded-(--radius-md) border border-border px-(--space-md) py-3 transition-colors duration-(--dur-fast) motion-reduce:transition-none",
        on ? "border-ring/38 bg-accent dark:border-primary-border" : "bg-card",
      )}
    >
      <span className="flex flex-col gap-0.5">
        <span
          id={`${id}-name`}
          className="text-(length:--text-caption) font-medium text-foreground"
        >
          {field.label}
        </span>
        <span id={`${id}-state`} className="text-(length:--text-meta) text-muted-foreground">
          {on ? t("labelConfig.enabled") : t("labelConfig.disabled")}
        </span>
      </span>
      <Switch
        id={id}
        checked={on}
        aria-labelledby={`${id}-name`}
        aria-describedby={`${id}-state`}
        onCheckedChange={(checked) => {
          onChange(field.key, checked);
        }}
        {...invalidProps(blocker, [field.key])}
      />
    </label>
  );
}
