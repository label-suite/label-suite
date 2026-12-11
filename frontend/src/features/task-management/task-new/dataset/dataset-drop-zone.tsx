import { Upload } from "lucide-react";
import { useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

/** Props of {@link DatasetDropZone}. */
export interface DatasetDropZoneProps {
  /** Called with the files chosen or dropped, in order. */
  onFiles: (files: File[]) => void;
  /** A file of the last selection was blocked: the border takes the error colour. */
  blocked: boolean;
}

/**
 * The upload area (ui-design §上傳資料集, §響應式與 a11y): click or drop, any
 * number of `.json` files. It is a focusable `role="button"`; Enter or Space
 * opens the file picker, whose own input stays out of the Tab order. It stays
 * on the page after an upload so more files can be added (S13).
 */
export function DatasetDropZone({ onFiles, blocked }: DatasetDropZoneProps) {
  const { t } = useTranslation("taskNew");
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const open = () => {
    inputRef.current?.click();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    open();
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    onFiles(Array.from(event.dataTransfer.files));
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={open}
      onKeyDown={onKeyDown}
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
        "flex cursor-pointer flex-col items-center gap-(--space-xs) rounded-md border-2 border-dashed bg-surface-subtle p-(--space-lg) text-center transition-colors duration-(--dur-fast) outline-none hover:border-ring hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-reduce:transition-none",
        blocked ? "border-error" : "border-border",
        dragging && "border-ring bg-accent",
      )}
    >
      <Upload aria-hidden="true" className="size-6 text-muted-foreground" />
      <span className="text-(length:--text-caption) font-medium text-foreground">
        {t("dataset.dropZone")}
      </span>
      <span className="text-(length:--text-label) text-muted-foreground">{t("dataset.hint")}</span>
      <input
        ref={inputRef}
        type="file"
        accept=".json"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        className="hidden"
        onClick={(event) => {
          event.stopPropagation();
        }}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length > 0) onFiles(files);
        }}
      />
    </div>
  );
}
