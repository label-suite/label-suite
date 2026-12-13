import { useState } from "react";

import { cn } from "@/lib/utils";

import type { OutputPreviewProps } from "./output-preview-props";
import { labelOptions } from "./preview-source";

/** The declaration's limit on how many may be ticked; 0 (or none) is no limit. */
function limitOf(props: OutputPreviewProps): number {
  const key = props.type.declaration.fields.find((field) => field.kind === "number")?.key;
  const value = key === undefined ? undefined : props.type.settings[key];
  return typeof value === "number" && value > 0 ? value : 0;
}

/**
 * The multi-label preview, one level this time (ui-design §八種預覽互動「多標籤」;
 * M3): one checkbox per root label. With a limit above 0, the unticked
 * options are disabled once the limit is reached and come back when one is
 * unticked; 0 means no limit. The searchable tree selector is #761's.
 */
export function MultiLabelPreview(props: OutputPreviewProps) {
  const [ticked, setTicked] = useState<string[]>([]);
  const limit = limitOf(props);
  const full = limit > 0 && ticked.length >= limit;

  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="sr-only">{props.type.name}</legend>
      {labelOptions(props).map((label) => {
        const checked = ticked.includes(label.name);
        const disabled = full && !checked;
        return (
          <label
            key={label.name}
            data-testid="taxonomy-preview-option"
            className={cn(
              "flex min-h-8 items-center gap-(--space-sm) rounded-(--radius-sm) px-2 py-1 text-(length:--text-meta) font-semibold text-foreground",
              disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-card",
            )}
          >
            <input
              type="checkbox"
              checked={checked}
              disabled={disabled}
              className="size-4 cursor-[inherit] accent-ring"
              onChange={() => {
                setTicked(
                  checked ? ticked.filter((name) => name !== label.name) : [...ticked, label.name],
                );
              }}
            />
            {label.name}
          </label>
        );
      })}
    </fieldset>
  );
}
