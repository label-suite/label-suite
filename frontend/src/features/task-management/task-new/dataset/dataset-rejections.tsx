import { useId } from "react";
import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";

import type { BlockedNote } from "../draft-transitions";

/** Props of {@link DatasetRejections}. */
export interface DatasetRejectionsProps {
  /** The files the last selection kept out, in order. */
  notes: readonly BlockedNote[];
}

/** The reasons whose sentence does not name the file, so it is prefixed (clarification Q15). */
const PREFIXED = new Set(["format", "size", "notJson"]);

/**
 * One line per file the last selection kept out (ui-design §上傳資料集; S10,
 * S12, S18, S181, Q15), in the error colour below the file rows. They never
 * reach the banner: a blocked file is not part of the dataset.
 */
export function DatasetRejections({ notes }: DatasetRejectionsProps) {
  const { t } = useTranslation("taskNew");
  const baseId = useId();
  if (notes.length === 0) return null;

  return (
    <div className="flex flex-col gap-(--space-xs)">
      {notes.map((note) => {
        const sentence = t(`dataset.blocked.${note.reason}`, { name: note.fileName });
        const text = PREFIXED.has(note.reason)
          ? t("dataset.blocked.prefixed", { name: note.fileName, message: sentence })
          : sentence;
        return (
          <FieldError key={note.id} id={`${baseId}-${note.id}`} testId="dataset-rejection" show>
            {text}
          </FieldError>
        );
      })}
    </div>
  );
}
