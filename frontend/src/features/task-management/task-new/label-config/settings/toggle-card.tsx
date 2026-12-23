import { useTranslation } from "react-i18next";

import type { BooleanField } from "@/api/generated/label-suite.schemas";
import { FieldError } from "@/components/field-error";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

import { errorIdOf, FIELD_ERROR_TEST_ID, invalidProps, type FieldEditorProps } from "./field-a11y";

/**
 * A `boolean` field as a switch card (ui-design §設定面板「開關欄位」; the
 * prototype's `.schema-toggle-card`): the whole card is the label, with the
 * name and its state word on the left and the switch on the right; when on,
 * the card turns the primary soft fill with a primary 38% border (the
 * primary border colour in dark), as `.schema-toggle-card.is-on` does. The
 * state word describes the switch.
 *
 * A switch the platform keeps on (`alwaysOn`, spec 03-02 S273) is on and
 * faded, and nothing the card takes changes it. It is `aria-disabled`, not
 * `disabled`, so Tab still reaches it and the sentence below, outside the
 * label so it stays out of the name, is read as the reason.
 */
export function ToggleCard({
  field,
  outputType,
  settings,
  onChange,
  messageAt,
}: FieldEditorProps<BooleanField>) {
  const { t } = useTranslation("taskNew");
  const id = `${outputType}-${field.key}`;
  const fixed = field.alwaysOn;
  const on = fixed || settings[field.key] === true;
  const message = messageAt([field.key]);

  return (
    <div className="mt-(--space-sm) flex flex-col gap-(--space-xs)">
      <label
        htmlFor={id}
        data-state={on ? "on" : "off"}
        className={cn(
          "flex items-center justify-between gap-(--space-md) rounded-(--radius-md) border border-border px-(--space-md) py-3 transition-colors duration-(--dur-fast) motion-reduce:transition-none",
          fixed ? "cursor-not-allowed" : "cursor-pointer",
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
          aria-disabled={fixed ? true : undefined}
          className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          onCheckedChange={(checked) => {
            if (!fixed) onChange(field.key, checked);
          }}
          {...invalidProps(id, message, fixed ? `${id}-state ${id}-fixed` : `${id}-state`)}
        />
      </label>
      {fixed ? (
        <p id={`${id}-fixed`} className="text-(length:--text-label) text-muted-foreground">
          {t("labelConfig.bypassFixed")}
        </p>
      ) : null}
      <FieldError id={errorIdOf(id)} testId={FIELD_ERROR_TEST_ID} show={message !== null}>
        {message ?? ""}
      </FieldError>
    </div>
  );
}
