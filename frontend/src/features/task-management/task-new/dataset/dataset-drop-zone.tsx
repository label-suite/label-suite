import { Upload } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

/** Props of {@link DatasetDropZone}. */
export interface DatasetDropZoneProps {
  /** Called with the files chosen or dropped, in order. */
  onFiles: (files: File[]) => void;
  /** A file of the last selection was blocked: the border takes the error colour. */
  blocked: boolean;
  /** The files cannot be changed yet; false by default. */
  disabled?: boolean;
  /** The button's id, for a page that moves focus to it. */
  id?: string;
  /** The id of the message about the area; none by default. */
  describedBy?: string;
}

/**
 * The upload area (ui-design §上傳資料集, §響應式與 a11y): click or drop, any
 * number of `.json` files. It is a real `<button>` (frontend-agent-rules F9):
 * Enter or Space opens the file picker, whose own input stays out of the Tab
 * order. It stays
 * on the page after an upload so more files can be added (S13).
 */
export function DatasetDropZone({
  onFiles,
  blocked,
  disabled = false,
  id,
  describedBy,
}: DatasetDropZoneProps) {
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
        id={id}
        type="button"
        data-testid="dataset-drop-zone"
        disabled={disabled}
        aria-describedby={describedBy}
        onClick={() => {
          inputRef.current?.click();
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => {
          setDragging(false);
        }}
        onDrop={onDrop}
        data-dragging={dragging ? "true" : undefined}
        className={cn(
          "flex w-full cursor-pointer flex-col items-center gap-(--space-xs) rounded-md border-2 border-dashed bg-surface-subtle p-(--space-lg) text-center transition-colors duration-(--dur-fast) outline-none hover:border-ring hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-border disabled:hover:bg-surface-subtle motion-reduce:transition-none",
          blocked ? "border-error" : "border-border",
          dragging && "border-ring bg-accent",
        )}
      >
        <Upload aria-hidden="true" className="size-6 text-muted-foreground" />
        <span className="text-(length:--text-caption) font-medium text-foreground">
          {t("dataset.dropZone")}
        </span>
        <span className="text-(length:--text-label) text-muted-foreground">
          {t("dataset.hint")}
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".json"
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
