import { Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import type {
  DimensionField,
  DimensionListField,
  TaskDimensionKeys,
} from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import type { SettingsPath } from "../validate-label-config";
import {
  describedProps,
  invalidProps,
  numberOrNull,
  type FieldEditorProps,
  type FieldProblem,
} from "./field-a11y";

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
  /** Where the blocker points. */
  blocker: FieldProblem;
}

/** One dimension card: the name, then min, max and step in a row (one column on a phone). */
function DimensionCard({ id, values, keys, path, onPart, onRemove, blocker }: DimensionCardProps) {
  const { t } = useTranslation("taskNew");
  const name = values[keys.name];
  const title =
    typeof name === "string" && name.trim() !== "" ? name : t("labelConfig.dimension.unnamed");
  const numberValue = (key: string) => {
    const value = values[key];
    return typeof value === "number" ? value : "";
  };

  return (
    <div
      role="group"
      aria-label={title}
      data-testid="regression-dimension-settings-card"
      className="relative flex flex-col gap-(--space-sm) rounded-(--radius-md) border border-border bg-surface-subtle p-(--space-md)"
    >
      {onRemove === undefined ? null : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid="regression-dimension-remove-btn"
          className="absolute top-(--space-xs) right-(--space-xs) size-8 p-0 text-muted-foreground"
          aria-label={t("labelConfig.dimension.remove")}
          onClick={onRemove}
        >
          <X aria-hidden="true" />
        </Button>
      )}
      <div className="flex flex-col gap-(--space-xs) pr-(--space-xl)">
        <Label htmlFor={`${id}-name`} className="text-(length:--text-label)">
          {t("labelConfig.dimension.name")}
        </Label>
        <Input
          id={`${id}-name`}
          value={typeof name === "string" ? name : ""}
          aria-required={true}
          className="h-9"
          onChange={(event) => {
            onPart(keys.name, event.target.value);
          }}
          {...invalidProps(blocker, [...path, keys.name])}
        />
      </div>
      <div className="grid grid-cols-1 gap-(--space-sm) md:grid-cols-3">
        {PARTS.map((part) => (
          <div key={part} className="flex flex-col gap-(--space-xs)">
            <Label htmlFor={`${id}-${part}`} className="text-(length:--text-label)">
              {t(`labelConfig.dimension.${part}`)}
            </Label>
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
              {...invalidProps(blocker, [...path, keys[part]])}
            />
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
  blocker,
}: FieldEditorProps<DimensionField>) {
  return (
    <DimensionCard
      id={`${outputType}-${field.key}`}
      values={settings}
      keys={field.dimensionKeys}
      path={[]}
      onPart={onChange}
      blocker={blocker}
    />
  );
}

/**
 * A `dimension_list`: one card per dimension, each with a remove button, and
 * 「新增維度」 below; no heading above the cards (S119). The cards' group is
 * named by the field and described by the blocker when the list is too short.
 */
export function DimensionListEditor({
  field,
  outputType,
  settings,
  onChange,
  blocker,
}: FieldEditorProps<DimensionListField>) {
  const { t } = useTranslation("taskNew");
  const raw = settings[field.key];
  const items: readonly unknown[] = Array.isArray(raw) ? raw : [];
  const id = `${outputType}-${field.key}`;

  return (
    <div className="flex flex-col gap-(--space-sm)">
      <div
        role="group"
        aria-label={field.label}
        data-testid="regression-dimension-settings-list"
        className="flex flex-col gap-(--space-sm)"
        {...describedProps(blocker, [field.key])}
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
            blocker={blocker}
          />
        ))}
      </div>
      <Button
        type="button"
        variant="neutral-outline"
        size="xs"
        data-testid="regression-dimension-add-btn"
        className="self-start border-dashed"
        onClick={() => {
          onChange(field.key, [...items, { ...NEW_DIMENSION }]);
        }}
        {...describedProps(blocker, [field.key])}
      >
        <Plus aria-hidden="true" />
        {t("labelConfig.dimension.add")}
      </Button>
    </div>
  );
}
