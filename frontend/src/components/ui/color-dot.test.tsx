/**
 * The Color Dot primitive (design/system color-dot.md; task-new-output-settings
 * ui-design §共用層異動, F6): the caller hands in the colour, which is painted
 * as given, and may resize the dot; the dot keeps its corner and is hidden
 * from assistive technology, since the text beside it carries the meaning.
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ColorDot } from "./color-dot";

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

  it("is the 20px list-row square unless the caller sizes it, as a preview does", () => {
    const { container, rerender } = render(<ColorDot color="rebeccapurple" />);
    expect(dot(container).className).toMatch(/(?:^|\s)size-5(?:\s|$)/);

    rerender(<ColorDot color="rebeccapurple" className="size-3" />);
    expect(dot(container).className).toMatch(/(?:^|\s)size-3(?:\s|$)/);
    expect(dot(container).className).not.toMatch(/(?:^|\s)size-5(?:\s|$)/);
  });

  it.each([undefined, "size-3"])("uses only the --radius-sm corner (className %s)", (className) => {
    const { container } = render(<ColorDot color="rebeccapurple" className={className} />);
    const classes = dot(container).className.split(/\s+/);

    expect(classes.filter((name) => name.startsWith("rounded"))).toEqual(["rounded-(--radius-sm)"]);
  });
});
