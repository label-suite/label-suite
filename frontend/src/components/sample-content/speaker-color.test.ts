/**
 * The colour of a speaker's avatar (dialogue-answering ui-design §頭像的顏色;
 * spec annotation-dialogue 「同一位發言者永遠同一個顏色」). The contrast is
 * worked out from the token files themselves.
 */
import { describe, expect, it } from "vitest";

import paletteCss from "../../../../design/system/tokens/data-palette.css?raw";
import tokensCss from "../../../../design/system/tokens/tokens.css?raw";

import { AVATAR_MIX, speakerColor } from "./speaker-color";

type Rgb = [number, number, number];

/** The value `css` gives `name` in its light (first) or dark (second) block. */
function colourOf(css: string, name: string, theme: "light" | "dark"): Rgb {
  const found = [...css.matchAll(new RegExp(`${name}:\\s*#([0-9A-Fa-f]{6})`, "g"))];
  const hex = found[theme === "light" ? 0 : 1]?.[1];
  if (hex === undefined) throw new Error(`${name} has no ${theme} value`);
  return [0, 2, 4].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as Rgb;
}

/** `share` percent of `colour`, the rest of `other`, as `color-mix(in srgb, …)` does. */
function mix(colour: Rgb, share: number, other: Rgb): Rgb {
  return colour.map((each, i) => (each * share + (other[i] ?? 0) * (100 - share)) / 100) as Rgb;
}

/** WCAG contrast of two colours. */
function contrast(one: Rgb, two: Rgb): number {
  const [high = 0, low = 0] = [one, two]
    .map((colour) => {
      const [red = 0, green = 0, blue = 0] = colour.map((each) => {
        const value = each / 255;
        return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    })
    .sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

describe("speakerColor", () => {
  it("is one of the eight data colours and depends on the name alone", () => {
    expect(["H", "B", "D"].map(speakerColor)).toEqual([
      "var(--data-regression-0)",
      "var(--data-regression-2)",
      "var(--data-regression-4)",
    ]);
    expect(speakerColor("rottenrockteahouse")).toBe("var(--data-regression-3)");
    expect(speakerColor("王小明")).toBe(speakerColor("王小明"));
    expect(speakerColor("很長".repeat(20_000))).toMatch(/^var\(--data-regression-[0-7]\)$/);
  });

  it.each(["light", "dark"] as const)(
    "頭像的對比: the letter is readable in all eight, %s",
    (theme) => {
      const ink = colourOf(tokensCss, "--color-ink", theme);
      for (const ground of ["--color-slate-50", "--color-white"]) {
        const under = colourOf(tokensCss, ground, theme);
        for (let index = 0; index < 8; index += 1) {
          const colour = colourOf(paletteCss, `--data-regression-${String(index)}`, theme);
          expect(
            contrast(mix(colour, AVATAR_MIX.letter, ink), mix(colour, AVATAR_MIX.ground, under)),
            `${String(index)} on ${ground}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    },
  );
});
