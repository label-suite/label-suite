import { useId } from "react";

import { FieldError } from "@/components/field-error";

import type { BlockedNote } from "../draft-transitions";
import { useBlockedText } from "./use-blocked-text";

/** Props of {@link DatasetRejections}. */
export interface DatasetRejectionsProps {
  /** The files the last selection kept out, in order. */
  notes: readonly BlockedNote[];
}

/**
 * One line per file the last selection kept out (ui-design §上傳資料集; S10,
 * S12, S18, S181, Q15), in the error colour below the file rows. They never
 * reach the banner: a blocked file is not part of the dataset.
 */
export function DatasetRejections({ notes }: DatasetRejectionsProps) {
  const text = useBlockedText();
  const baseId = useId();
  if (notes.length === 0) return null;

  return (
    <div className="flex flex-col gap-(--space-xs)">
      {notes.map((note) => (
        <FieldError key={note.id} id={`${baseId}-${note.id}`} testId="dataset-rejection" show>
          {text(note.fileName, note)}
        </FieldError>
      ))}
    </div>
  );
}
