import { cn } from "@/lib/utils";

/*
 * The Color Dot (design/system color-dot.md; task-new-output-settings
 * ui-design §共用層異動). A non-interactive square of one colour beside a
 * label type, an entity type or a dimension. The primitive only knows its
 * size and corner; the colour is the caller's data and is applied as an
 * inline style, as the canon does. A feature passes a data-palette variable (so the dark theme can
 * swap it) or a user-picked colour as stored; the primitive reads no palette
 * itself (F6).
 *
 * The dot is the 20px square of a list row (`.entity-color-dot`). A caller
 * that needs another size, such as a preview's 12px square
 * (`.annotation-preview-color`, whose 3px corner has no token), passes a size
 * class; there is no declared size scale, so the gallery shows one dot. Every
 * size keeps the `--radius-sm` corner. The faint outline is the canon's
 * dark-theme rule, an 18% mix of the ink colour, used in both themes so a
 * light colour still shows on a light card. The dot is hidden from assistive
 * technology: colour is never the only signal, and the name beside it is what
 * is read.
 */

/** Props of {@link ColorDot}. */
export interface ColorDotProps {
  /** Any CSS colour, painted as given: a `var(...)` from the data palette or a stored value. */
  color: string;
  /** Extra classes: layout, or a size class such as `size-3` for a preview. */
  className?: string;
}

/** A square of the caller's colour; decorative, so screen readers skip it. */
export function ColorDot({ color, className }: ColorDotProps) {
  return (
    <span
      aria-hidden="true"
      data-slot="color-dot"
      style={{ backgroundColor: color }}
      className={cn(
        "inline-block size-5 shrink-0 rounded-(--radius-sm) border border-foreground/18",
        className,
      )}
    />
  );
}
