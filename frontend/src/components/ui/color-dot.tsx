import { cn } from "@/lib/utils";

/*
 * The Color Dot (design/system color-dot.md; task-new-output-settings
 * ui-design §共用層異動). A non-interactive square of one colour beside a
 * label type, an entity type or a dimension. The primitive only knows its size;
 * the colour is the caller's data and is applied as an inline style, as the
 * canon does. A feature passes a data-palette variable (so the dark theme can
 * swap it) or a user-picked colour as stored; the primitive reads no palette
 * itself (F6).
 *
 * Both sizes keep the `--radius-sm` corner: `md` is the 20px square of a
 * list row (`.entity-color-dot`), `sm` the 12px one of a preview
 * (`.annotation-preview-color`, whose 3px corner has no token). The faint
 * outline is the canon's dark-theme rule, an 18% mix of the ink colour, used
 * in both themes so a light colour still shows on a light card. The dot is
 * hidden from assistive technology: colour is never the only signal, and the
 * name beside it is what is read.
 */

/** The sizes a Color Dot declares. */
export const colorDotSizeValues = ["md", "sm"] as const;

export type ColorDotSize = (typeof colorDotSizeValues)[number];

const sizeClasses = {
  md: "size-5",
  sm: "size-3",
} satisfies Record<ColorDotSize, string>;

/** Props of {@link ColorDot}. */
export interface ColorDotProps {
  /** Any CSS colour, painted as given: a `var(...)` from the data palette or a stored value. */
  color: string;
  /** `md` (20px, list rows, the default) or `sm` (12px, previews). */
  size?: ColorDotSize;
  /** Extra classes, for layout only. */
  className?: string;
}

/** A square of the caller's colour; decorative, so screen readers skip it. */
export function ColorDot({ color, size = "md", className }: ColorDotProps) {
  return (
    <span
      aria-hidden="true"
      data-slot="color-dot"
      data-size={size}
      style={{ backgroundColor: color }}
      className={cn(
        "inline-block shrink-0 rounded-(--radius-sm) border border-foreground/18",
        sizeClasses[size],
        className,
      )}
    />
  );
}
