import { ColorDot } from "@/components/ui/color-dot";
import { Input } from "@/components/ui/input";

import { paintColor } from "@/components/answer-controls/entity-palette";

/** Props of {@link TaxonomyColorInput}. */
export interface TaxonomyColorInputProps {
  /** The leaf's stored colour, `#RRGGBB`; null when it has none yet. */
  color: string | null;
  /** The accessible name, 「顏色：{名稱}」. */
  label: string;
  /** A colour was picked. */
  onChange: (color: string) => void;
}

/**
 * A leaf's colour square that opens the browser's colour picker (ui-design
 * §階層標籤樹 節點列 第 2 條; the prototype's native `input[type=color]`).
 * The square shows the stored colour through the palette variable, so the
 * dark theme's lighter set applies.
 */
export function TaxonomyColorInput({ color, label, onChange }: TaxonomyColorInputProps) {
  return (
    <span className="relative inline-flex size-4 shrink-0">
      <ColorDot color={paintColor(color)} className="size-4" />
      <Input
        type="color"
        // Without a colour the browser's own default shows; the square shows the palette.
        value={color ?? ""}
        aria-label={label}
        className="absolute inset-0 size-full cursor-pointer p-0 opacity-0"
        onChange={(event) => {
          onChange(event.target.value.toUpperCase());
        }}
      />
    </span>
  );
}
