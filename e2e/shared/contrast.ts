/** Text contrast against WCAG AA, measured in the page. */
import type { Page } from "@playwright/test";

/** The text elements of the main area whose contrast is under WCAG AA. */
export async function lowContrast(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const parse = (value: string): [number, number, number, number] | null => {
      const match = /^rgba?\(([^)]+)\)$/.exec(value);
      if (match === null) return null;
      const parts = (match[1] ?? "")
        .split(/[\s,/]+/)
        .filter(Boolean)
        .map(Number);
      const [r = 0, g = 0, b = 0, a = 1] = parts;
      return [r, g, b, a];
    };
    const luminance = ([r, g, b]: [number, number, number, number]) => {
      const channel = (c: number) => {
        const v = c / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const background = (element: Element | null): [number, number, number, number] | null => {
      for (let current = element; current !== null; current = current.parentElement) {
        const color = parse(getComputedStyle(current).backgroundColor);
        if (color === null) return null;
        if (color[3] >= 1) return color;
      }
      return parse(getComputedStyle(document.body).backgroundColor);
    };
    const failures: string[] = [];
    const main = document.querySelector("main") ?? document.body;
    for (const element of Array.from(main.querySelectorAll<HTMLElement>("*"))) {
      const ownText = Array.from(element.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? "")
        .join("")
        .trim();
      if (ownText === "" || element.closest("[aria-disabled='true'],:disabled") !== null) continue;
      const style = getComputedStyle(element);
      if (style.visibility === "hidden" || element.getClientRects().length === 0) continue;
      const fg = parse(style.color);
      const bg = background(element);
      if (fg === null || bg === null) continue;
      const [l1, l2] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
      const ratio = ((l1 ?? 0) + 0.05) / ((l2 ?? 0) + 0.05);
      const size = Number.parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5))
        failures.push(`${ownText.slice(0, 20)} ${ratio.toFixed(2)} ${element.tagName}`);
    }
    return failures;
  });
}
