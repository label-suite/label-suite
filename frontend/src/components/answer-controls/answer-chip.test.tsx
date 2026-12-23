/**
 * The look of the answer chip's three forms (spec task-label-config
 * 「預覽的作答 chip、已標記清單、原文塊與刪除鈕照原型呈現」). jsdom has no layout, so
 * these check the classes; heights and colours are measured in
 * e2e/task-management/task-new-step-two.spec.ts.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { plainClasses } from "@/test/plain-classes";

import { AnswerChip, type AnswerChipProps } from "./answer-chip";

function chip(props: Partial<AnswerChipProps> = {}): HTMLElement {
  render(
    <AnswerChip color="var(--data-entity-1)" pressed={false} onClick={() => {}} {...props}>
      ORG
    </AnswerChip>,
  );
  return screen.getByRole("button", { name: "ORG" });
}

/** The one mark drawn before the chip's text. */
function markOf(button: HTMLElement): Element {
  const mark = button.firstElementChild;
  if (mark === null) throw new Error("expected a mark");
  return mark;
}

/** The classes that make up a chip's shape and text. */
function shapeOf(button: HTMLElement) {
  return {
    radius: plainClasses(button, /^rounded/),
    padding: plainClasses(button, /^p[xy]?-/),
    gap: plainClasses(button, /^gap-/),
    size: plainClasses(button, /^text-\(length:/),
    weight: plainClasses(button, /^font-/),
    leading: plainClasses(button, /^leading-/),
  };
}

describe("AnswerChip", () => {
  it.each([false, true])(
    "一般作答 chip 是小圓角矩形: 8px round, bold label text, 4px 10px inside, pressed %s",
    (pressed) => {
      const button = chip({ pressed });

      expect(shapeOf(button)).toEqual({
        radius: ["rounded-(--radius-md)"],
        padding: ["px-2.5", "py-1"],
        gap: ["gap-(--space-xs)"],
        size: ["text-(length:--text-label)"],
        weight: ["font-bold"],
        leading: ["leading-(--leading-body-zh)"],
      });
      expect(plainClasses(button, /^border/)).toEqual(["border-(--chip-color)", "border-2"]);
      expect(button).toHaveAttribute("aria-pressed", String(pressed));
    },
  );

  it("fills with the type's colour when pressed, and is transparent when not", () => {
    expect(plainClasses(chip(), /^bg-/)).toEqual(["bg-transparent"]);
    expect(screen.getByRole("button")).toHaveClass("text-(--chip-color)");
  });

  it("writes in the on-cta colour over the type's fill when pressed", () => {
    const button = chip({ pressed: true });

    expect(plainClasses(button, /^bg-/)).toEqual(["bg-(--chip-color)"]);
    expect(button).toHaveClass("text-primary-foreground");
  });

  it("較大 chip: 8px round, semibold caption text, 8px 16px inside, a 14px round mark with a 6px dot once pressed", () => {
    const button = chip({ large: true, radio: true, pressed: true });

    expect(shapeOf(button)).toEqual({
      radius: ["rounded-(--radius-md)"],
      padding: ["px-(--space-md)", "py-(--space-sm)"],
      gap: ["gap-1.5"],
      size: ["text-(length:--text-caption)"],
      weight: ["font-semibold"],
      leading: ["leading-(--leading-body-zh)"],
    });
    const mark = markOf(button);
    expect(plainClasses(mark, /^size-/)).toEqual(["size-3.5"]);
    expect(plainClasses(mark, /^rounded/)).toEqual(["rounded-full"]);
    expect(mark).toHaveAttribute("aria-hidden", "true");
    expect(mark.firstElementChild).toHaveClass("size-1.5", "rounded-full", "bg-current");
  });

  it("「無法判定」 chip: 8px round, dashed, semibold meta text, 6px 14px inside, an empty 14px box", () => {
    const button = chip({ bypass: true });

    expect(shapeOf(button)).toEqual({
      radius: ["rounded-(--radius-md)"],
      padding: ["px-3.5", "py-1.5"],
      gap: ["gap-1.5"],
      size: ["text-(length:--text-meta)"],
      weight: ["font-semibold"],
      leading: ["leading-(--leading-body-zh)"],
    });
    expect(button).toHaveClass("border-dashed");
    const mark = markOf(button);
    expect(plainClasses(mark, /^size-/)).toEqual(["size-3.5"]);
    expect(plainClasses(mark, /^rounded/)).toEqual(["rounded-(--radius-sm)"]);
    expect(mark).toBeEmptyDOMElement();
  });

  it("draws a check, not a solid square, in the box once 「無法判定」 is ticked", () => {
    const mark = markOf(chip({ bypass: true, pressed: true }));

    expect(mark.children).toHaveLength(1);
    expect(mark.querySelector("svg")).toHaveClass("lucide-check", "size-2.5");
    expect(mark).toHaveAttribute("aria-hidden", "true");
  });

  it("樣式修正不改行為: keeps aria-pressed, aria-controls, the test id, the name and the focus outline", () => {
    const button = chip({ bypass: true, pressed: true, controls: "area", testId: "bypass-toggle" });

    expect(button).toHaveAccessibleName("ORG");
    expect(button).toHaveAttribute("aria-pressed", "true");
    expect(button).toHaveAttribute("aria-controls", "area");
    expect(button).toHaveAttribute("data-testid", "bypass-toggle");
    expect(button).toHaveClass(
      "focus-visible:outline-2",
      "focus-visible:outline-offset-2",
      "focus-visible:outline-ring",
      "motion-reduce:transition-none",
    );
  });
});
