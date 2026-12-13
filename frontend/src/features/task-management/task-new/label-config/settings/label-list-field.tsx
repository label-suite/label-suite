import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { LabelListField, LabelTreeField } from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import { ColorDot } from "@/components/ui/color-dot";
import { Input } from "@/components/ui/input";

import { paintColor, paletteColor } from "../entity-palette";
import { describedProps, invalidProps, type FieldEditorProps } from "./field-a11y";
import { FieldFrame } from "./field-frame";

/** One list row as the editor reads it: a name and a stored colour (null for a tree root). */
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

/** A tree root's id not used by any other root. */
function freshId(items: readonly unknown[]): string {
  const used = new Set(items.map((item) => (isRecord(item) ? String(item.id) : "")));
  let index = items.length + 1;
  while (used.has(`label_${String(index)}`)) index += 1;
  return `label_${String(index)}`;
}

/** Props of {@link LabelListRow}. */
interface LabelListRowProps {
  /** The row's name and colour. */
  row: Row;
  /** The name box's accessible name, 「{list} {n}」. */
  name: string;
  /** The blocker's attributes when the problem is this row's name. */
  invalid: ReturnType<typeof invalidProps>;
  /** The name was typed. */
  onRename: (name: string) => void;
  /** The remove button was pressed. */
  onRemove: () => void;
}

/** One list row: the colour square, the name box and the remove button. */
function LabelListRow({ row, name, invalid, onRename, onRemove }: LabelListRowProps) {
  const { t } = useTranslation("taskNew");
  return (
    <li className="flex items-center gap-(--space-sm)">
      <ColorDot color={paintColor(row.color)} />
      <Input
        value={row.name}
        placeholder={t("labelConfig.itemPlaceholder")}
        aria-label={name}
        aria-required={true}
        className="h-9 flex-1"
        onChange={(event) => {
          onRename(event.target.value);
        }}
        {...invalid}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="size-8 p-0 text-muted-foreground"
        aria-label={t("labelConfig.remove")}
        onClick={onRemove}
      >
        <X aria-hidden="true" />
      </Button>
    </li>
  );
}

/**
 * A list of named, coloured labels (ui-design §設定面板「清單欄位」): each row is
 * its colour square (display only), the name box and a remove button; a
 * dashed add button below appends an unnamed row in the next palette colour.
 * A `label_tree` is edited as its root level only this time (M3).
 */
export function LabelListEditor({
  field,
  outputType,
  settings,
  onChange,
  blocker,
}: FieldEditorProps<LabelListField | LabelTreeField>) {
  const { t } = useTranslation("taskNew");
  const raw = settings[field.key];
  const items: readonly unknown[] = Array.isArray(raw) ? raw : [];
  const rows = rowsOf(raw);
  const id = `${outputType}-${field.key}`;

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
    const color = paletteColor(items.length);
    const row =
      field.kind === "label_tree"
        ? { id: freshId(items), name: "", color, children: [] }
        : { name: "", color };
    onChange(field.key, [...items, row]);
  };

  return (
    <FieldFrame
      htmlFor={null}
      labelId={`${id}-label`}
      label={field.label}
      required={field.required}
      hint={field.hint}
      hintId={`${id}-hint`}
    >
      <ul
        role="list"
        aria-labelledby={`${id}-label`}
        className="flex flex-col gap-(--space-sm)"
        {...describedProps(blocker, [field.key])}
      >
        {rows.map((row, index) => (
          <LabelListRow
            key={index}
            row={row}
            name={t("labelConfig.itemName", { list: field.label, n: index + 1 })}
            invalid={invalidProps(blocker, [field.key, index, "name"])}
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
        {...describedProps(blocker, [field.key])}
      >
        <Plus aria-hidden="true" />
        {field.addLabel}
      </Button>
    </FieldFrame>
  );
}
