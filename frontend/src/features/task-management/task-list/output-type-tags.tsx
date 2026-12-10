import { useTranslation } from "react-i18next";

import type { OutputTypeOption } from "@/api/generated/label-suite.schemas";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

import { TASK_BADGE_SHAPE } from "./task-status-badge";

/*
 * The tag colour groups read data-palette.css directly through
 * variable-reference arbitrary values (F6; data colours belong to feature
 * components). The strings are written out in full so Tailwind finds them.
 * A group the palette does not know uses the neutral default.
 */
const GROUP_TONES: Record<string, string> = {
  single:
    "border-[var(--data-task-type-single-border)] bg-[var(--data-task-type-single-bg)] text-[var(--data-task-type-single-fg)]",
  scoring:
    "border-[var(--data-task-type-scoring-border)] bg-[var(--data-task-type-scoring-bg)] text-[var(--data-task-type-scoring-fg)]",
  sequence:
    "border-[var(--data-task-type-sequence-border)] bg-[var(--data-task-type-sequence-bg)] text-[var(--data-task-type-sequence-fg)]",
  relation:
    "border-[var(--data-task-type-relation-border)] bg-[var(--data-task-type-relation-bg)] text-[var(--data-task-type-relation-fg)]",
  pairs:
    "border-[var(--data-task-type-pairs-border)] bg-[var(--data-task-type-pairs-bg)] text-[var(--data-task-type-pairs-fg)]",
};

const DEFAULT_TONE = "border-border bg-surface-subtle text-muted-foreground";

/** Props of {@link OutputTypeTags}. */
export interface OutputTypeTagsProps {
  /** The task's output type keys, in the task configuration's order. */
  keys: readonly string[];
  /** The catalog by key, in the current language. */
  catalog: ReadonlyMap<string, OutputTypeOption>;
}

/**
 * A task's output types, one read-only tag each, in the task's order (S37);
 * every tag shows its name, so colour is only a hint (S39). The group is read
 * as one list named 「輸出類型：〈名稱〉、〈名稱〉」 (S40). Names come only from
 * the backend's catalog (Hard Rule 5); a key the catalog lacks shows as is.
 */
export function OutputTypeTags({ keys, catalog }: OutputTypeTagsProps) {
  const { t } = useTranslation("taskList");
  const tags = keys.map((key) => ({ key, option: catalog.get(key) }));
  const names = tags.map(({ key, option }) => option?.name ?? key);

  return (
    <ul
      aria-label={t("row.outputTypesLabel", { names: names.join(t("row.outputTypesSeparator")) })}
      className="flex max-w-70 min-w-0 flex-wrap items-center gap-1 whitespace-normal"
    >
      {tags.map(({ key, option }, index) => (
        <li key={key} className="max-w-full">
          <Badge
            className={cn(
              TASK_BADGE_SHAPE,
              "max-w-full",
              GROUP_TONES[option?.group ?? ""] ?? DEFAULT_TONE,
            )}
          >
            {names[index]}
          </Badge>
        </li>
      ))}
    </ul>
  );
}
