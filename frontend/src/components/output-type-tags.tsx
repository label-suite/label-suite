import { Badge, TASK_BADGE_SHAPE } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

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

/** One output type tag. */
export interface OutputTypeTag {
  /** The type's key; shown as is when the platform's list has no name for it. */
  key: string;
  /** The type's name in the current language, from the backend's catalog. */
  name?: string;
  /** The colour group from the catalog; an unknown or missing one is neutral. */
  group?: string;
}

/** Props of {@link OutputTypeTags}. */
export interface OutputTypeTagsProps {
  /** The task's output types, in the task configuration's order. */
  tags: readonly OutputTypeTag[];
  /** The whole group's accessible name, e.g. 「輸出類型：實體辨識、關係識別」 (S40). */
  label: string;
}

/**
 * A task's output types, one read-only tag each, in the given order (S37);
 * every tag shows its name, so colour is only a hint (S39). The group is read
 * as one list named by `label` (S40). Names come only from the backend's
 * catalog through the caller (Hard Rule 5); a key without a name shows as is.
 * It reads no locale file.
 */
export function OutputTypeTags({ tags, label }: OutputTypeTagsProps) {
  return (
    <ul
      aria-label={label}
      className="flex max-w-70 min-w-0 flex-wrap items-center gap-1 whitespace-normal"
    >
      {tags.map(({ key, name, group }) => (
        <li key={key} className="max-w-full">
          <Badge
            className={cn(TASK_BADGE_SHAPE, "max-w-full", GROUP_TONES[group ?? ""] ?? DEFAULT_TONE)}
          >
            {name ?? key}
          </Badge>
        </li>
      ))}
    </ul>
  );
}
