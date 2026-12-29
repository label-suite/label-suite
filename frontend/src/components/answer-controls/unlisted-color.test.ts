/**
 * The grey of a mark whose type is not in the settings (#1515 U18). It is mixed
 * from two tokens, so its contrast is computed from tokens.css: a new value of
 * a token cannot make the mark unreadable unseen.
 */
import { describe, expect, it } from "vitest";

import tokensCss from "../../../../design/system/tokens/tokens.css?raw";
import { colorFor } from "./answer-settings";
import { ENTITY_COLORS, UNLISTED_COLOR } from "./entity-palette";

type Rgb = readonly [number, number, number];

const THEMES = { light: ":root", dark: 'html[data-theme="dark"]' } as const;
type Theme = keyof typeof THEMES;

/** The tokens behind the semantic names here, as styles/theme.css maps them. */
const TOKENS: Readonly<Record<string, string>> = {
  "--foreground": "--color-ink",
  "--muted-foreground": "--color-ink-muted",
  "--primary-foreground": "--color-on-cta",
  "--surface-subtle": "--color-slate-50",
  "--card": "--color-white",
};

/** The declared value of `name` in the first block of `selector`. */
function declared(css: string, selector: string, name: string): string | undefined {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, head = "", body = ""] of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (head.trim() !== selector) continue;
    const found = new RegExp(`(?:^|[;\\s])${name}:\\s*([^;]+);`).exec(body)?.[1];
    if (found !== undefined) return found.trim();
  }
  return undefined;
}

/** What a semantic name is in a theme. */
function valueOf(name: string, theme: Theme): Rgb {
  const token = TOKENS[name];
  if (token === undefined) throw new Error(`no token for ${name}`);
  const value =
    declared(tokensCss, THEMES[theme], token) ?? declared(tokensCss, THEMES.light, token) ?? "";
  const hex = /^#([0-9A-F]{6})$/i.exec(value)?.[1];
  if (hex === undefined) throw new Error(`${name} is ${value || "nowhere"} in ${theme}`);
  const at = (index: number) => Number.parseInt(hex.slice(index, index + 2), 16);
  return [at(0), at(2), at(4)];
}

/** `share` of `over` and the rest of `under`, as the browser mixes or lays them. */
function mixed(over: Rgb, under: Rgb, share: number): Rgb {
  const part = (index: 0 | 1 | 2) => over[index] * share + under[index] * (1 - share);
  return [part(0), part(1), part(2)];
}

function luminance(color: Rgb): number {
  const [red, green, blue] = color.map((part) => {
    const share = part / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(one: Rgb, other: Rgb): number {
  const [low = 0, high = 0] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
}

/** The grey in a theme, mixed by the shares it is written with. */
function grey(theme: Theme): Rgb {
  const parts = /^color-mix\(in srgb, var\((--[\w-]+)\) (\d+)%, var\((--[\w-]+)\)\)$/.exec(
    UNLISTED_COLOR,
  );
  if (parts === null) throw new Error(`not a mix of two tokens: ${UNLISTED_COLOR}`);
  const [, first = "", share = "", second = ""] = parts;
  return mixed(valueOf(first, theme), valueOf(second, theme), Number(share) / 100);
}

describe("a mark whose type is not in the settings", () => {
  it.each([
    ["light", "--surface-subtle"],
    ["light", "--card"],
    ["dark", "--surface-subtle"],
    ["dark", "--card"],
  ] as const)("can be read in the text, %s on %s", (theme, ground) => {
    const color = grey(theme);

    // The word stands on 20% of its own colour (span-pieces.tsx).
    expect(contrast(color, mixed(color, valueOf(ground, theme), 0.2))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["light", "dark"] as const)("can be read as the name in the list, %s", (theme) => {
    expect(contrast(valueOf("--primary-foreground", theme), grey(theme))).toBeGreaterThanOrEqual(
      4.5,
    );
  });

  it("has one colour whatever its name, and none of the palette's", () => {
    const labels = [{ name: "A", color: ENTITY_COLORS[0] ?? null }];

    expect(colorFor(labels, "BODY")).toBe(UNLISTED_COLOR);
    expect(colorFor(labels, "SYMP")).toBe(UNLISTED_COLOR);
    expect(UNLISTED_COLOR).not.toMatch(/--data-|#/);
    expect(colorFor([{ name: "A", color: null }], "A")).toBe("var(--border)");
  });
});
