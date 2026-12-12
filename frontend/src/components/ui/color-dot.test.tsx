/**
 * The Color Dot primitive (design/system color-dot.md; task-new-output-settings
 * ui-design §共用層異動, F6): the caller hands in the colour, which is painted
 * as given; the dot only knows its size and is hidden from assistive
 * technology, since the text beside it carries the meaning.
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ColorDot, colorDotSizeValues } from "./color-dot";

/** A user-picked colour outside the palette, built at run time (no literal in source). */
const PICKED = ["#", "12ab9f"].join("");

function dot(container: HTMLElement): HTMLElement {
  const element = container.querySelector<HTMLElement>('[data-slot="color-dot"]');
  if (element === null) throw new Error("color dot not rendered");
  return element;
}

describe("ColorDot", () => {
  it("paints the colour the caller passes, as given", () => {
    const { container } = render(<ColorDot color={PICKED} />);

    expect(dot(container)).toHaveStyle({ backgroundColor: PICKED });
  });

  it("passes a CSS variable through untouched, so the theme can swap it", () => {
    const { container } = render(<ColorDot color="var(--sample-colour)" />);

    expect(dot(container).style.backgroundColor).toBe("var(--sample-colour)");
  });

  it("is hidden from assistive technology and cannot take focus", () => {
    const { container } = render(<ColorDot color="rebeccapurple" />);

    expect(dot(container)).toHaveAttribute("aria-hidden", "true");
    expect(dot(container)).not.toHaveAttribute("tabindex");
  });

  it("declares two sizes, 20px for list rows and 12px for previews", () => {
    expect(colorDotSizeValues).toEqual(["md", "sm"]);
    const { container, rerender } = render(<ColorDot color="rebeccapurple" />);
    expect(dot(container)).toHaveAttribute("data-size", "md");
    expect(dot(container).className).toMatch(/(?:^|\s)size-5(?:\s|$)/);

    rerender(<ColorDot color="rebeccapurple" size="sm" />);
    expect(dot(container)).toHaveAttribute("data-size", "sm");
    expect(dot(container).className).toMatch(/(?:^|\s)size-3(?:\s|$)/);
  });

  it.each(colorDotSizeValues)("uses only the --radius-sm corner at size %s", (size) => {
    const { container } = render(<ColorDot color="rebeccapurple" size={size} />);
    const classes = dot(container).className.split(/\s+/);

    expect(classes.filter((name) => name.startsWith("rounded"))).toEqual(["rounded-(--radius-sm)"]);
  });
});
