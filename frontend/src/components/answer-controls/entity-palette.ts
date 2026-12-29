/**
 * The label colour palette (design/system color-dot.md; data-palette.css).
 * Settings store a colour as its light `#RRGGBB` value, so a list row's new
 * colour is the next light palette entry. When painted, a stored colour that
 * is a palette entry goes through its `--data-entity-N` variable, so the dark
 * theme's lighter set applies; any other colour is painted as stored. The
 * light values are read from data-palette.css itself, its only home.
 */
import palette from "../../../../design/system/tokens/data-palette.css?raw";

/** The light `--data-entity-N` values, in order. */
function lightEntityColors(source: string): string[] {
  const root = /:root\s*\{([\s\S]*?)\n\}/.exec(source)?.[1] ?? "";
  return [...root.matchAll(/--data-entity-(\d+):\s*(#[0-9A-Fa-f]{6})\s*;/g)]
    .sort((a, b) => Number(a[1]) - Number(b[1]))
    .map((match) => match[2] ?? "");
}

/** The palette's light values, first to last. */
export const ENTITY_COLORS: readonly string[] = lightEntityColors(palette);

/** The stored colour of a new list row at `index`, rotating through the palette. */
export function paletteColor(index: number): string {
  return ENTITY_COLORS[index % ENTITY_COLORS.length] ?? "";
}

/**
 * The colour of a mark whose label is not in the settings: a neutral grey, so
 * that it reads as no type at all. It stands on 20% of itself and carries the
 * list's white name, for which the muted grey alone is too light; a quarter of
 * the ink makes both at least 4.5:1 in either theme (unlisted-color.test.ts).
 */
export const UNLISTED_COLOR = "color-mix(in srgb, var(--muted-foreground) 75%, var(--foreground))";

/** What to paint for a stored colour: a palette entry's variable, else the colour itself. */
export function paintColor(stored: string | null): string {
  if (stored === null) return "var(--border)";
  const index = ENTITY_COLORS.findIndex((color) => color.toLowerCase() === stored.toLowerCase());
  return index < 0 ? stored : `var(--data-entity-${String(index + 1)})`;
}

/** The colour of regression dimension `index`, rotating through its eight variables. */
export function regressionColor(index: number): string {
  return `var(--data-regression-${String(index % 8)})`;
}
