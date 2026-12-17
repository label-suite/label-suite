import { describe, expect, it } from "vitest";

import tokensCss from "../../../../design/system/tokens/tokens.css?raw";

/*
 * The warning-soft Button variant draws warning text on the warning fill
 * (task members ui-design W4). This file reads tokens.css itself, so it is a
 * .ts file outside the tokens-usage scan of this folder's *.tsx sources.
 */

/** The value tokens.css gives `name` in its light (first) or dark (second) block. */
function tokenHex(name: string, theme: "light" | "dark"): string {
  const matches = [...tokensCss.matchAll(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`, "g"))];
  const match = matches[theme === "light" ? 0 : 1];
  if (match?.[1] === undefined) throw new Error(`${name} has no ${theme} value`);
  return match[1];
}

/** WCAG relative luminance of a #RRGGBB colour. */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((start) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const [red = 0, green = 0, blue = 0] = channels;
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(foreground: string, background: string): number {
  const [high, low] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return ((high ?? 0) + 0.05) / ((low ?? 0) + 0.05);
}

describe("Button warning-soft readability", () => {
  it.each(["light", "dark"] as const)(
    "keeps its text readable on its fill in the %s theme (WCAG AA 4.5:1)",
    (theme) => {
      const text = tokenHex("--color-warning", theme);
      const fill = tokenHex("--color-warning-bg", theme);

      expect(contrast(text, fill)).toBeGreaterThanOrEqual(4.5);
    },
  );
});
