import { X } from "lucide-react";
import { useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import type { TagListField } from "@/api/generated/label-suite.schemas";

import { invalidProps, type FieldEditorProps } from "./field-a11y";
import { FieldFrame } from "./field-frame";

/**
 * A `tag_list` field (ui-design §設定面板「語意類型標籤」): the tags as pills
 * inside one box with a text input after them. Enter or a comma adds the
 * typed tag; nothing is added while an input method is composing, a blank
 * tag is ignored and a repeated one is not added twice. Focus stays in the
 * input. Each pill has a remove button.
 */
export function TagListEditor({
  field,
  outputType,
  settings,
  onChange,
  messageAt,
}: FieldEditorProps<TagListField>) {
  const { t } = useTranslation("taskNew");
  const [draft, setDraft] = useState("");
  const raw = settings[field.key];
  const tags = Array.isArray(raw)
    ? raw.filter((tag): tag is string => typeof tag === "string")
    : [];
  const id = `${outputType}-${field.key}`;
  const message = messageAt([field.key]);

  const commit = () => {
    const tag = draft.trim().replace(/,+$/, "").trim();
    setDraft("");
    if (tag === "" || tags.includes(tag)) return;
    onChange(field.key, [...tags, tag]);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key !== "Enter" && event.key !== ",") return;
    event.preventDefault();
    commit();
  };

  return (
    <FieldFrame
      htmlFor={id}
      labelId={`${id}-label`}
      label={field.label}
      required={field.required}
      hint={field.hint}
      hintId={`${id}-hint`}
      id={id}
      message={message}
    >
      <div className="flex min-h-11 flex-wrap items-start gap-1.5 rounded-(--radius-md) border border-input bg-card p-(--space-sm) focus-within:border-ring">
        {tags.map((tag, index) => (
          <span
            key={tag}
            className="inline-flex items-center gap-(--space-xs) rounded-full border border-ring bg-accent px-2.5 py-0.5 text-(length:--text-label) font-medium text-primary"
          >
            {tag}
            <button
              type="button"
              aria-label={`${t("labelConfig.remove")} ${tag}`}
              className="inline-flex cursor-pointer rounded-full text-primary outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
              onClick={() => {
                onChange(
                  field.key,
                  tags.filter((_, i) => i !== index),
                );
              }}
            >
              <X aria-hidden="true" className="size-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={draft}
          placeholder={field.placeholder ?? undefined}
          className="min-w-24 flex-1 bg-transparent py-0.5 text-(length:--text-caption) text-foreground outline-none"
          onChange={(event) => {
            setDraft(event.target.value);
          }}
          onKeyDown={onKeyDown}
          {...invalidProps(id, message, field.hint === null ? null : `${id}-hint`)}
        />
      </div>
    </FieldFrame>
  );
}
