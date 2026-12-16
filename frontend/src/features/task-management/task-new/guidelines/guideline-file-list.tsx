import { useEffect, useRef } from "react";

import { GuidelineFileRow } from "./guideline-file-row";
import type { GuidelineFile } from "./task-new-guidelines-store";

/** Props of {@link GuidelineFileList}. */
export interface GuidelineFileListProps {
  /** The group's attachments, in the order added. */
  files: readonly GuidelineFile[];
  /** Called with the row to remove. */
  onRemove: (id: string) => void;
  /** Focuses the upload area once the last row is gone. */
  focusUpload: () => void;
  /** While a creation is being sent. */
  disabled: boolean;
}

/** Where focus goes after a removal: the next row, else the one above, else the upload area. */
function focusTarget(files: readonly GuidelineFile[], id: string): string | null {
  const index = files.findIndex((entry) => entry.id === id);
  return (files[index + 1] ?? files[index - 1])?.id ?? null;
}

/**
 * A group's attachment list (ui-design §元件樹 GuidelineFileList; §第四步
 * 「移除附件」): a `<ul>` drawn only when it has rows, in the order added.
 * Removing a row moves focus to the next row's remove button, else the one
 * above, else back to the upload area.
 */
export function GuidelineFileList({
  files,
  onRemove,
  focusUpload,
  disabled,
}: GuidelineFileListProps) {
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const pending = useRef<{ target: string | null } | null>(null);

  useEffect(() => {
    const move = pending.current;
    if (move === null) return;
    pending.current = null;
    const button = move.target === null ? undefined : buttons.current.get(move.target);
    if (button === undefined) focusUpload();
    else button.focus();
  }, [files, focusUpload]);

  if (files.length === 0) return null;
  return (
    <ul className="flex flex-col gap-(--space-xs)">
      {files.map((entry) => (
        <GuidelineFileRow
          key={entry.id}
          entry={entry}
          disabled={disabled}
          removeRef={(button) => {
            if (button === null) buttons.current.delete(entry.id);
            else buttons.current.set(entry.id, button);
          }}
          onRemove={() => {
            pending.current = { target: focusTarget(files, entry.id) };
            onRemove(entry.id);
          }}
        />
      ))}
    </ul>
  );
}
