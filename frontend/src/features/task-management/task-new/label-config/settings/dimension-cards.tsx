import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import type {
  DimensionField,
  DimensionListField,
  TaskDimensionKeys,
} from "@/api/generated/label-suite.schemas";
import { FieldError } from "@/components/field-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import type { SettingsPath } from "../validate-label-config";
import {
  describedProps,
  errorIdOf,
  FIELD_ERROR_TEST_ID,
  invalidProps,
  numberOrNull,
  type FieldEditorProps,
  type MessageAt,
} from "./field-a11y";
import { RequiredStar } from "./field-frame";

const PARTS = ["min", "max", "step"] as const;
const PLAIN: TaskDimensionKeys = { name: "name", min: "min", max: "max", step: "step" };
/** A new dimension, as the prototype adds it. */
const NEW_DIMENSION = { name: "", min: 1, max: 9, step: 1 };

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Props of {@link DimensionCard}. */
interface DimensionCardProps {
  /** The ids' prefix. */
  id: string;
  /** The dimension's values, keyed by `keys`. */
  values: Readonly<Record<string, unknown>>;
  /** Which keys hold the four parts. */
  keys: TaskDimensionKeys;
  /** The path to the dimension: [] for a single one, [key, index] in a list. */
  path: SettingsPath;
  /** Sets one part. */
  onPart: (key: string, value: unknown) => void;
  /** Removes the card; absent for a single dimension (S118). */
  onRemove?: () => void;
  /** What is wrong with each part. */
  messageAt: MessageAt;
}

/** Props of {@link PartLabel}. */
interface PartLabelProps {
  /** The control's id. */
  htmlFor: string;
  /** Which of the four parts it is. */
  part: "name" | (typeof PARTS)[number];
}

/** The label of one part, with a star: all four are required. */
function PartLabel({ htmlFor, part }: PartLabelProps) {
  const { t } = useTranslation("taskNew");
  return (
    <Label htmlFor={htmlFor} className="gap-0.5 text-(length:--text-label)">
      {t(`labelConfig.dimension.${part}`)}
      <RequiredStar />
    </Label>
  );
}

/** Props of {@link PartError}. */
interface PartErrorProps {
  /** The control's id. */
  id: string;
  /** What is wrong with it; null when nothing is. */
  message: string | null;
}

/** What is wrong with the control `id`, below it; nothing when nothing is. */
function PartError({ id, message }: PartErrorProps) {
  return (
    <FieldError id={errorIdOf(id)} testId={FIELD_ERROR_TEST_ID} show={message !== null}>
      {message ?? ""}
    </FieldError>
  );
}

/** One dimension card: the name, then min, max and step in a row (one column on a phone). */
function DimensionCard({
  id,
  values,
  keys,
  path,
  onPart,
  onRemove,
  messageAt,
}: DimensionCardProps) {
  const { t } = useTranslation("taskNew");
  const name = values[keys.name];
  const title =
    typeof name === "string" && name.trim() !== "" ? name : t("labelConfig.dimension.unnamed");
  const nameMessage = messageAt([...path, keys.name]);
  const numberValue = (key: string) => {
    const value = values[key];
    return typeof value === "number" ? value : "";
  };

  return (
    <div
      role="group"
      aria-label={title}
      data-testid="regression-dimension-settings-card"
      className="relative flex min-w-0 flex-col gap-(--space-sm) rounded-(--radius-md) border border-border bg-surface-subtle p-(--space-md)"
    >
      {onRemove === undefined ? null : (
        <Button
          type="button"
          variant="ghost-error"
          size="sm"
          data-testid="regression-dimension-remove-btn"
          className="absolute top-(--space-xs) right-(--space-xs) size-8 p-0"
          aria-label={t("labelConfig.dimension.remove")}
          onClick={onRemove}
        >
          <X aria-hidden="true" />
        </Button>
      )}
      <div className="flex min-w-0 flex-col gap-(--space-xs) pr-(--space-xl)">
        <PartLabel htmlFor={`${id}-name`} part="name" />
        <Input
          id={`${id}-name`}
          value={typeof name === "string" ? name : ""}
          aria-required={true}
          className="h-9"
          onChange={(event) => {
            onPart(keys.name, event.target.value);
          }}
          {...invalidProps(`${id}-name`, nameMessage)}
        />
        <PartError id={`${id}-name`} message={nameMessage} />
      </div>
      <div className="grid grid-cols-1 items-start gap-(--space-sm) md:grid-cols-3">
        {PARTS.map((part) => (
          <div key={part} className="flex min-w-0 flex-col gap-(--space-xs)">
            <PartLabel htmlFor={`${id}-${part}`} part={part} />
            <Input
              id={`${id}-${part}`}
              type="number"
              step="any"
              value={numberValue(keys[part])}
              aria-required={true}
              className="h-9"
              onChange={(event) => {
                onPart(keys[part], numberOrNull(event.target));
              }}
              {...invalidProps(`${id}-${part}`, messageAt([...path, keys[part]]))}
            />
            <PartError id={`${id}-${part}`} message={messageAt([...path, keys[part]])} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** A single `dimension`: one card over the four flat keys, no add or remove (S118). */
export function SingleDimensionEditor({
  field,
  outputType,
  settings,
  onChange,
  messageAt,
}: FieldEditorProps<DimensionField>) {
  return (
    <DimensionCard
      id={`${outputType}-${field.key}`}
      values={settings}
      keys={field.dimensionKeys}
      path={[]}
      onPart={onChange}
      messageAt={messageAt}
    />
  );
}

/**
 * A `dimension_list`: one card per dimension, each with a remove button, and
 * 「新增維度」 below; no heading above the cards (S119). The cards' group is
 * named by the field and described by its message when the list is too short.
 */
export function DimensionListEditor({
  field,
  outputType,
  settings,
  onChange,
  messageAt,
}: FieldEditorProps<DimensionListField>) {
  const { t } = useTranslation("taskNew");
  const raw = settings[field.key];
  const items: readonly unknown[] = Array.isArray(raw) ? raw : [];
  const id = `${outputType}-${field.key}`;
  const message = messageAt([field.key]);

  return (
    <div className="flex flex-col gap-(--space-sm)">
      <div
        role="group"
        aria-label={field.label}
        data-testid="regression-dimension-settings-list"
        className="flex flex-col gap-(--space-sm)"
        {...describedProps(id, message)}
      >
        {items.map((item, index) => (
          <DimensionCard
            key={index}
            id={`${id}-${String(index)}`}
            values={isRecord(item) ? item : {}}
            keys={PLAIN}
            path={[field.key, index]}
            onPart={(key, value) => {
              onChange(
                field.key,
                items.map((entry, i) =>
                  i === index && isRecord(entry) ? { ...entry, [key]: value } : entry,
                ),
              );
            }}
            onRemove={() => {
              onChange(
                field.key,
                items.filter((_, i) => i !== index),
              );
            }}
            messageAt={messageAt}
          />
        ))}
      </div>
      <PartError id={id} message={message} />
      <Button
        type="button"
        variant="neutral-outline"
        size="xs"
        data-testid="regression-dimension-add-btn"
        className="w-full justify-start border-dashed"
        onClick={() => {
          onChange(field.key, [...items, { ...NEW_DIMENSION }]);
        }}
        {...describedProps(id, message)}
      >
        <Plus aria-hidden="true" />
        {t("labelConfig.dimension.add")}
      </Button>
    </div>
  );
}
