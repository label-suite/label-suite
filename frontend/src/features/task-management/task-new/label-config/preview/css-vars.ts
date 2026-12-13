import type { CSSProperties } from "react";

/** Inline styles that only set CSS custom properties, e.g. a data colour for a class to read. */
export type CssVars = CSSProperties & Record<`--${string}`, string>;

/** A style setting one custom property, so a class like `text-(--chip-color)` can read it. */
export function cssVar(name: `--${string}`, value: string): CssVars {
  return { [name]: value };
}
