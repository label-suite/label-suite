import { useId } from "react";
import { useTranslation } from "react-i18next";

import { NativeSelect } from "@/components/ui/list-toolbar";

import {
  replyCandidates,
  type DialogueDetection,
  type DialogueMapping,
  type DialogueState,
} from "./dialogue-detect";

/** Props of {@link DialogueFields}. */
export interface DialogueFieldsProps {
  /** The proposal's state. */
  dialogue: DialogueState;
  /** What detection found for the proposed column. */
  detection: DialogueDetection;
  /** Ticks or unticks the proposal. */
  onEnabledChange: (enabled: boolean) => void;
  /** Changes one mapping. */
  onFieldChange: (part: keyof DialogueMapping, value: string | null) => void;
  /**
   * Shows the mapping as text instead of selects, folded away while the tick is
   * off (task-settings-edit ui-design W4); the tick still switches. Off by default.
   */
  readOnlyMapping?: boolean;
}

/** Props of {@link MappingSelect}. */
interface MappingSelectProps {
  /** The visible label. */
  label: string;
  /** The current value; null for the none option. */
  value: string | null;
  /** The sub-fields offered. */
  choices: readonly string[];
  /** The none option's text. */
  none: string;
  /** Disabled while the proposal is declined. */
  disabled: boolean;
  /** Called with the new value; null for none. */
  onChange: (value: string | null) => void;
}

function MappingSelect({ label, value, choices, none, disabled, onChange }: MappingSelectProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-(--space-xs)">
      <label htmlFor={id} className="text-(length:--text-label) font-medium text-foreground">
        {label}
      </label>
      <NativeSelect
        id={id}
        size="sm"
        value={value ?? ""}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.value === "" ? null : event.target.value);
        }}
      >
        <option value="">{none}</option>
        {choices.map((choice) => (
          <option key={choice} value={choice}>
            {choice}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

/** Props of {@link DialogueMappingSelects}. */
interface DialogueMappingSelectsProps {
  /** The mappings shown. */
  mapping: DialogueMapping;
  /** What detection found. */
  detection: DialogueDetection;
  /** Disabled while the proposal is declined. */
  disabled: boolean;
  /** Changes one mapping. */
  onFieldChange: (part: keyof DialogueMapping, value: string | null) => void;
}

/** The four mapping selects; reply-to only with a candidate. */
function DialogueMappingSelects({
  mapping,
  detection,
  disabled,
  onFieldChange,
}: DialogueMappingSelectsProps) {
  const { t } = useTranslation("taskNew");
  const others = (keys: readonly string[]) => keys.filter((key) => key !== mapping.text);
  const replies = replyCandidates(detection, mapping);

  return (
    <div className="grid grid-cols-1 gap-(--space-sm) md:grid-cols-2">
      <MappingSelect
        label={t("fieldPreview.dialogue.text")}
        value={mapping.text}
        choices={detection.textKeys}
        none={t("fieldPreview.dialogue.noText")}
        disabled={disabled}
        onChange={(value) => {
          onFieldChange("text", value);
        }}
      />
      <MappingSelect
        label={t("fieldPreview.dialogue.speaker")}
        value={mapping.speaker}
        choices={others(detection.textKeys)}
        none={t("fieldPreview.dialogue.noSpeaker")}
        disabled={disabled}
        onChange={(value) => {
          onFieldChange("speaker", value);
        }}
      />
      <MappingSelect
        label={t("fieldPreview.dialogue.turnId")}
        value={mapping.turnId}
        choices={others(detection.turnIdKeys)}
        none={t("fieldPreview.dialogue.noTurnId")}
        disabled={disabled}
        onChange={(value) => {
          onFieldChange("turnId", value);
        }}
      />
      {replies.length > 0 ? (
        <MappingSelect
          label={t("fieldPreview.dialogue.replyTo")}
          value={mapping.replyTo}
          choices={replies}
          none={t("fieldPreview.dialogue.noReplyTo")}
          disabled={disabled}
          onChange={(value) => {
            onFieldChange("replyTo", value);
          }}
        />
      ) : null}
    </div>
  );
}

/** Props of {@link DialogueMappingText}. */
interface DialogueMappingTextProps {
  /** The mappings shown. */
  mapping: DialogueMapping;
}

/** The mappings as read-only text: each part's label and column, or its none text. */
function DialogueMappingText({ mapping }: DialogueMappingTextProps) {
  const { t } = useTranslation("taskNew");
  const rows: { label: string; value: string }[] = [
    {
      label: t("fieldPreview.dialogue.text"),
      value: mapping.text ?? t("fieldPreview.dialogue.noText"),
    },
    {
      label: t("fieldPreview.dialogue.speaker"),
      value: mapping.speaker ?? t("fieldPreview.dialogue.noSpeaker"),
    },
    {
      label: t("fieldPreview.dialogue.turnId"),
      value: mapping.turnId ?? t("fieldPreview.dialogue.noTurnId"),
    },
  ];
  if (mapping.replyTo !== null) {
    rows.push({ label: t("fieldPreview.dialogue.replyTo"), value: mapping.replyTo });
  }
  return (
    <dl
      data-testid="dialogue-mapping-text"
      className="grid grid-cols-1 gap-(--space-sm) md:grid-cols-2"
    >
      {rows.map((row) => (
        <div key={row.label} className="flex min-w-0 flex-col gap-(--space-xs)">
          <dt className="text-(length:--text-label) font-medium text-foreground">{row.label}</dt>
          <dd className="font-mono text-(length:--text-caption) [overflow-wrap:anywhere] text-foreground">
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The dialogue section below the table (spec 03-02 §對話串欄位 第 1–11 條; Q1;
 * ui-design §欄位預覽區): the tick 「以對話串呈現此輸入欄位」 and the text,
 * speaker, turn id and reply-to selects. Reply-to is never prefilled and is
 * not drawn without a candidate (S46, S48); unticking keeps the values shown,
 * disabled (S49). With `readOnlyMapping` the mapping is text and folds away
 * while the tick is off.
 */
export function DialogueFields({
  dialogue,
  detection,
  onEnabledChange,
  onFieldChange,
  readOnlyMapping = false,
}: DialogueFieldsProps) {
  const { t } = useTranslation("taskNew");
  const toggleId = useId();
  const { mapping, declined } = dialogue;

  return (
    <div
      data-testid="dialogue-fields-block"
      className="flex flex-col gap-(--space-sm) rounded-md border border-border bg-surface-subtle p-(--space-md)"
    >
      <p className="text-(length:--text-label) font-semibold text-muted-foreground">
        {t("fieldPreview.dialogue.title", { column: detection.column })}
      </p>
      <div className="flex items-center gap-(--space-sm)">
        <input
          id={toggleId}
          type="checkbox"
          data-testid="dialogue-fields-toggle"
          checked={!declined}
          onChange={(event) => {
            onEnabledChange(event.target.checked);
          }}
          className="size-4 accent-primary dark:scheme-dark"
        />
        <label htmlFor={toggleId} className="text-(length:--text-caption) text-foreground">
          {t("fieldPreview.dialogue.toggle")}
        </label>
      </div>
      {readOnlyMapping ? (
        declined ? null : (
          <DialogueMappingText mapping={mapping} />
        )
      ) : (
        <DialogueMappingSelects
          mapping={mapping}
          detection={detection}
          disabled={declined}
          onFieldChange={onFieldChange}
        />
      )}
    </div>
  );
}
