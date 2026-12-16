import { Upload } from "lucide-react";
import { useRef, useState, type DragEvent, type Ref } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { ATTACHMENT_EXTENSIONS } from "./attachment-rules";

/** Props of {@link GuidelineDropZone}. */
export interface GuidelineDropZoneProps {
  /** The group's title, part of the button's name. */
  groupTitle: string;
  /** Called with the files chosen or dropped, in order. */
  onFiles: (files: File[]) => void;
  /** While a creation is being sent: the area takes no files. */
  disabled: boolean;
  /** The button, so focus can come back to it when the list empties. */
  buttonRef?: Ref<HTMLButtonElement>;
}

const ACCEPT = ATTACHMENT_EXTENSIONS.map((extension) => `.${extension}`).join(",");

/**
 * A guideline group's upload area (ui-design §元件樹 GuidelineDropZone; the
 * prototype's `.upload-multi-zone`): a real `<button>` named with its group,
 * so Enter or Space opens the file picker, whose input stays out of the Tab
 * order; files may also be dropped on it. Every chosen file is handed up and
 * checked there. Built like the dataset's area but apart from it: the copy,
 * the formats and the blocked look differ.
 */
export function GuidelineDropZone({
  groupTitle,
  onFiles,
  disabled,
  buttonRef,
}: GuidelineDropZoneProps) {
  const { t } = useTranslation("taskNew");
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const onDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setDragging(false);
    if (!disabled) onFiles(Array.from(event.dataTransfer.files));
  };

  return (
    <div>
      <button
        ref={buttonRef}
        type="button"
        aria-label={t("guidelines.uploadName", { group: groupTitle })}
        aria-disabled={disabled ? true : undefined}
        onClick={() => {
          if (!disabled) inputRef.current?.click();
        }}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => {
          setDragging(false);
        }}
        onDrop={onDrop}
        data-dragging={dragging ? "true" : undefined}
        className={cn(
          "flex w-full cursor-pointer flex-col items-center gap-(--space-xs) rounded-md border-2 border-dashed border-border bg-surface-subtle p-(--space-lg) text-center transition-colors duration-(--dur-fast) outline-none hover:border-ring hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid motion-reduce:transition-none",
          dragging && "border-ring bg-accent",
          disabled && "cursor-not-allowed opacity-50 hover:border-border hover:bg-surface-subtle",
        )}
      >
        <Upload aria-hidden="true" className="size-6 text-muted-foreground" />
        <span className="text-(length:--text-caption) font-medium text-foreground">
          {t("guidelines.upload")}
        </span>
        <span className="text-(length:--text-label) text-muted-foreground">
          {t("guidelines.hint")}
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        tabIndex={-1}
        aria-hidden="true"
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length > 0) onFiles(files);
        }}
      />
    </div>
  );
}
