import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { LabelListField } from "@/api/generated/label-suite.schemas";
import { paintColor, paletteColor } from "@/components/answer-controls/entity-palette";
import { FieldError } from "@/components/field-error";
import { Button } from "@/components/ui/button";
import { ColorDot } from "@/components/ui/color-dot";
import { Input } from "@/components/ui/input";

import {
  describedProps,
  errorIdOf,
  FIELD_ERROR_TEST_ID,
  invalidProps,
  type FieldEditorProps,
} from "./field-a11y";
import { FieldFrame } from "./field-frame";

/** One list row as the editor reads it: a name and a stored colour. */
interface Row {
  /** The name as typed. */
  name: string;
  /** The stored colour. */
  color: string | null;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rowsOf(value: unknown): Row[] {
  if (!Array.isArray(value)) return [];
  return value.map((item: unknown) => ({
    name: isRecord(item) && typeof item.name === "string" ? item.name : "",
    color: isRecord(item) && typeof item.color === "string" ? item.color : null,
  }));
}

/** Props of {@link LabelListRow}. */
interface LabelListRowProps {
  /** The row's id, which its message's id starts with. */
  id: string;
  /** The row's name and colour. */
  row: Row;
  /** The name box's accessible name, 「{list} {n}」. */
  name: string;
  /** What is wrong with the name; null when nothing is. */
  message: string | null;
  /** The name was typed. */
  onRename: (name: string) => void;
  /** The remove button was pressed. */
  onRemove: () => void;
}

/** One list row: the colour square, the name box with its message below, and the remove button. */
function LabelListRow({ id, row, name, message, onRename, onRemove }: LabelListRowProps) {
  const { t } = useTranslation("taskNew");
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-(--space-sm) gap-y-(--space-xs)">
      <ColorDot color={paintColor(row.color)} />
      <Input
        value={row.name}
        placeholder={t("labelConfig.itemPlaceholder")}
        aria-label={name}
        aria-required={true}
        className="h-9"
        onChange={(event) => {
          onRename(event.target.value);
        }}
        {...invalidProps(id, message)}
      />
      <Button
        type="button"
        variant="ghost-error"
        size="sm"
        className="size-8 p-0"
        aria-label={t("labelConfig.remove")}
        onClick={onRemove}
      >
        <X aria-hidden="true" />
      </Button>
      {message === null ? null : (
        <div className="col-start-2">
          <FieldError id={errorIdOf(id)} testId={FIELD_ERROR_TEST_ID} show>
            {message}
          </FieldError>
        </div>
      )}
    </li>
  );
}

/**
 * A list of named, coloured labels (ui-design §設定面板「清單欄位」): each row is
 * its colour square (display only), the name box and a remove button; a
 * dashed add button below appends an unnamed row in the next palette colour.
 * A `label_tree` has its own editor (`TaxonomyTreeField`).
 */
export function LabelListEditor({
  field,
  outputType,
  settings,
  onChange,
  messageAt,
}: FieldEditorProps<LabelListField>) {
  const { t } = useTranslation("taskNew");
  const raw = settings[field.key];
  const items: readonly unknown[] = Array.isArray(raw) ? raw : [];
  const rows = rowsOf(raw);
  const id = `${outputType}-${field.key}`;
  const message = messageAt([field.key]);

  const rename = (index: number, name: string) => {
    onChange(
      field.key,
      items.map((item, i) => (i === index && isRecord(item) ? { ...item, name } : item)),
    );
  };
  const remove = (index: number) => {
    onChange(
      field.key,
      items.filter((_, i) => i !== index),
    );
  };
  const add = () => {
    onChange(field.key, [...items, { name: "", color: paletteColor(items.length) }]);
  };

  return (
    <FieldFrame
      htmlFor={null}
      labelId={`${id}-label`}
      label={field.label}
      required={field.required}
      hint={field.hint}
      hintId={`${id}-hint`}
      id={id}
      message={message}
    >
      <ul
        role="list"
        aria-labelledby={`${id}-label`}
        className="flex flex-col gap-(--space-sm)"
        {...describedProps(id, message, field.hint === null ? null : `${id}-hint`)}
      >
        {rows.map((row, index) => (
          <LabelListRow
            key={index}
            id={`${id}-${String(index)}`}
            row={row}
            name={t("labelConfig.itemName", { list: field.label, n: index + 1 })}
            message={messageAt([field.key, index, "name"])}
            onRename={(name) => {
              rename(index, name);
            }}
            onRemove={() => {
              remove(index);
            }}
          />
        ))}
      </ul>
      <Button
        type="button"
        variant="neutral-outline"
        size="xs"
        className="self-start border-dashed"
        onClick={add}
        {...describedProps(id, message)}
      >
        <Plus aria-hidden="true" />
        {field.addLabel}
      </Button>
    </FieldFrame>
  );
}
