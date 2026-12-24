import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SyntheticEvent } from "react";
import { describe, expect, it, vi } from "vitest";

import { plainClasses } from "@/test/plain-classes";
import { attachUtilityCss } from "@/test/utility-css";

import { Button, buttonSizeValues, buttonVariantValues } from "./button";

describe("Button declarations", () => {
  it("declares the six variants of the approved screen, the five row-action tints, the outlined delete and the four of the label preview, without link", () => {
    expect([...buttonVariantValues]).toEqual([
      "default",
      "cta",
      "outline",
      "secondary",
      "ghost",
      "destructive",
      "success-soft",
      "error-soft",
      "info-soft",
      "neutral-outline",
      "warning-soft",
      "error-outline",
      "ghost-error",
      "neutral-outline-error",
      "primary-outline",
      "primary-solid",
    ]);
    expect(buttonVariantValues).not.toContain("link");
  });

  it("declares exactly the xs, sm, md, lg, 2xs and step sizes", () => {
    expect([...buttonSizeValues]).toEqual(["xs", "sm", "md", "lg", "2xs", "step"]);
  });

  it("draws the xs size 30px high, the table-row button of button.css .mini-btn", () => {
    render(<Button size="xs">Edit</Button>);

    expect(screen.getByRole("button", { name: "Edit" })).toHaveClass("h-7.5");
  });

  it.each([
    ["success-soft", ["bg-success-bg", "border-success-border", "text-success"]],
    ["error-soft", ["bg-error-bg", "border-error-border", "text-error"]],
    ["info-soft", ["bg-info-bg", "border-info-border", "text-info"]],
    ["neutral-outline", ["bg-card", "border-border", "text-foreground"]],
  ] as const)("draws the %s tint from semantic colours only", (variant, classes) => {
    render(<Button variant={variant}>Act</Button>);

    expect(screen.getByRole("button", { name: "Act" })).toHaveClass(...classes);
  });

  it("renders every declared variant and size", () => {
    for (const variant of buttonVariantValues) {
      for (const size of buttonSizeValues) {
        const { unmount } = render(
          <Button variant={variant} size={size}>
            {`${variant} ${size}`}
          </Button>,
        );
        const button = screen.getByRole("button", { name: `${variant} ${size}` });
        expect(button).toHaveAttribute("data-variant", variant);
        expect(button).toHaveAttribute("data-size", size);
        unmount();
      }
    }
  });

  it("uses md and default when no size or variant is given", () => {
    render(<Button>Save</Button>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button).toHaveAttribute("data-variant", "default");
    expect(button).toHaveAttribute("data-size", "md");
  });
});

describe("Button interaction", () => {
  it("calls onClick when clicked and when Enter is pressed", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);

    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.keyboard("{Enter}");

    expect(onClick).toHaveBeenCalledTimes(2);
  });
});

describe("Button motion", () => {
  it("turns its colour transition off when reduced motion is requested (F9)", () => {
    render(<Button>Save</Button>);

    expect(screen.getByRole("button", { name: "Save" })).toHaveClass(
      "transition-all",
      "motion-reduce:transition-none",
      "motion-reduce:duration-0",
    );
  });
});

describe("Button loading state", () => {
  it("stops the spinner from turning when reduced motion is requested", () => {
    const { container } = render(<Button loading>Checking</Button>);

    expect(container.querySelector("svg")).toHaveClass(
      "animate-spin",
      "motion-reduce:animate-none",
    );
  });

  it("is busy and aria-disabled, but not natively disabled", () => {
    render(<Button loading>Checking</Button>);
    const button = screen.getByRole("button", { name: "Checking" });

    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();
  });

  it("shows a decorative spinner next to its text", () => {
    render(<Button loading>Checking</Button>);
    const button = screen.getByRole("button", { name: "Checking" });
    const icon = button.querySelector("svg");

    expect(icon).not.toBeNull();
    expect(icon).toHaveClass("lucide-loader-circle");
    expect(icon).toHaveAttribute("aria-hidden", "true");
  });

  it("ignores clicks, Enter and Space", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Checking
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Checking" });

    await user.click(button);
    button.focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(onClick).not.toHaveBeenCalled();
  });

  it("keeps focus on the button when it turns to loading", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Button>Re-check</Button>);

    await user.tab();
    const button = screen.getByRole("button", { name: "Re-check" });
    expect(button).toHaveFocus();

    rerender(<Button loading>Re-check</Button>);

    expect(screen.getByRole("button", { name: "Re-check" })).toHaveFocus();
  });

  it("does not submit its form while loading", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((event: SyntheticEvent) => {
      event.preventDefault();
    });
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" loading>
          Sending
        </Button>
      </form>,
    );

    await user.click(screen.getByRole("button", { name: "Sending" }));

    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("Button aria-disabled", () => {
  it("ignores clicks when the caller marks it aria-disabled", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button aria-disabled="true" onClick={onClick}>
        Re-check
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Re-check" });

    await user.click(button);
    button.focus();
    await user.keyboard("{Enter}");

    expect(onClick).not.toHaveBeenCalled();
    expect(button).toHaveFocus();
  });

  it.each([
    ["aria-disabled", { "aria-disabled": true }],
    ["loading", { loading: true }],
  ] as const)(
    "takes focus from a mouse click while %s, with its real CSS, and still ignores it",
    async (_label, inertProps) => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      render(
        <Button {...inertProps} onClick={onClick}>
          Re-check
        </Button>,
      );
      const button = screen.getByRole("button", { name: "Re-check" });
      const detach = await attachUtilityCss(button);

      try {
        await user.click(button);
      } finally {
        detach();
      }

      expect(button).toHaveFocus();
      expect(onClick).not.toHaveBeenCalled();
    },
  );
});

describe("Button warning-soft", () => {
  it("draws the warning tint from the warning tokens only, with a warning hover border", () => {
    render(<Button variant="warning-soft">Disable</Button>);
    const button = screen.getByRole("button", { name: "Disable" });

    expect(button).toHaveClass(
      "bg-warning-bg",
      "border-warning-border",
      "text-warning",
      "hover:border-warning",
    );
    const tint = [...button.classList].filter((name) =>
      /^(?:hover:)?(?:bg|border|text)-/.test(name),
    );
    expect(tint.filter((name) => !name.includes("warning") && !name.startsWith("text-("))).toEqual(
      [],
    );
  });
});

describe("Button error-outline and 2xs", () => {
  it("draws error-outline with no fill and a 1.5px border and text in the error colour", () => {
    render(<Button variant="error-outline">Delete</Button>);
    const button = screen.getByRole("button", { name: "Delete" });

    // Only the class: jsdom, like a browser at device pixel ratio 1, computes 1.5px as 1px.
    expect(plainClasses(button, /^border/)).toEqual(["border-[1.5px]", "border-error"]);
    expect(plainClasses(button, /^bg-/)).toEqual(["bg-transparent"]);
    expect(button).toHaveClass("text-error");
  });

  it("fills error-outline with error-bg on hover and leaves its border and text alone", () => {
    render(<Button variant="error-outline">Delete</Button>);
    const button = screen.getByRole("button", { name: "Delete" });

    expect([...button.classList].filter((name) => name.startsWith("hover:"))).toEqual([
      "hover:bg-error-bg",
    ]);
  });

  it("draws 2xs 27px high, 2px 6px inside, 4px round, bold label text on the body line height", () => {
    render(<Button size="2xs">Delete</Button>);
    const button = screen.getByRole("button", { name: "Delete" });

    expect(plainClasses(button, /^h-/)).toEqual(["h-6.75"]);
    expect(plainClasses(button, /^p[xy]?-/)).toEqual(["px-1.5", "py-0.5"]);
    expect(plainClasses(button, /^rounded/)).toEqual(["rounded-(--radius-sm)"]);
    expect(plainClasses(button, /^text-\(length:/)).toEqual(["text-(length:--text-label)"]);
    expect(plainClasses(button, /^font-/)).toEqual(["font-bold"]);
    expect(plainClasses(button, /^leading-/)).toEqual(["leading-(--leading-body-zh)"]);
  });

  it("leaves error-soft as it was", () => {
    render(
      <Button variant="error-soft" size="xs">
        Delete
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Delete" });

    expect(plainClasses(button, /^bg-/)).toEqual(["bg-error-bg"]);
    expect(button).toHaveClass(
      "border",
      "border-error-border",
      "text-error",
      "hover:border-error",
      "h-7.5",
      "px-2.5",
      "font-semibold",
    );
  });
});

/** The variants of the label preview (issue 1177; ui-design §`Button` 新增的變體與尺寸). */
const PREVIEW_VARIANTS = [
  {
    variant: "ghost-error",
    border: [],
    background: [],
    text: "text-muted-foreground",
    hover: ["hover:bg-error-bg", "hover:text-error"],
  },
  {
    variant: "neutral-outline-error",
    border: ["border-border"],
    background: ["bg-card"],
    text: "text-foreground",
    hover: ["hover:bg-error-bg", "hover:border-error", "hover:text-error"],
  },
  {
    variant: "primary-outline",
    border: ["border-[1.5px]", "border-ring"],
    background: ["bg-transparent"],
    text: "text-primary",
    hover: ["hover:bg-accent"],
  },
  {
    variant: "primary-solid",
    border: ["border-[1.5px]", "border-ring"],
    background: ["bg-ring"],
    text: "text-primary-foreground",
    hover: ["hover:bg-primary", "hover:border-primary"],
  },
] as const;

/** The classes of `element` under the variant prefix `prefix`, sorted. */
function under(element: Element, prefix: string): string[] {
  return [...element.classList].filter((name) => name.startsWith(prefix)).sort();
}

describe("Button variants of the label preview", () => {
  it.each(PREVIEW_VARIANTS)(
    "draws $variant at rest and under the pointer",
    ({ variant, border, background, text, hover }) => {
      render(<Button variant={variant}>Act</Button>);
      const button = screen.getByRole("button", { name: "Act" });

      expect(
        plainClasses(button, /^border-/).filter((name) => name !== "border-transparent"),
      ).toEqual([...border]);
      // Without a border colour of its own, the shared transparent one stays.
      expect(button.classList.contains("border-transparent")).toBe(border.length === 0);
      expect(plainClasses(button, /^bg-/)).toEqual([...background]);
      expect(plainClasses(button, /^text-(?!\()/)).toEqual([text]);
      expect(under(button, "hover:")).toEqual([...hover]);
    },
  );

  it("draws a disabled primary-solid clear and at 60%, disabled and aria-disabled alike", () => {
    render(<Button variant="primary-solid">Add</Button>);
    const button = screen.getByRole("button", { name: "Add" });

    for (const state of ["disabled:", "aria-disabled:"]) {
      expect(under(button, state)).toEqual(
        expect.arrayContaining([
          `${state}bg-transparent`,
          `${state}border-border`,
          `${state}opacity-60`,
          `${state}text-muted-foreground`,
        ]),
      );
      expect(button).not.toHaveClass(`${state}bg-control-disabled`);
    }
  });

  it("leaves the disabled look of every other variant as it was", () => {
    for (const variant of buttonVariantValues.filter((each) => each !== "primary-solid")) {
      const { unmount } = render(<Button variant={variant}>Act</Button>);
      const button = screen.getByRole("button", { name: "Act" });
      expect(under(button, "disabled:")).toEqual([
        "disabled:bg-control-disabled",
        "disabled:border-border",
        "disabled:pointer-events-none",
        "disabled:text-muted-foreground",
      ]);
      expect(under(button, "aria-disabled:")).toEqual([
        "aria-disabled:bg-control-disabled",
        "aria-disabled:border-border",
        "aria-disabled:cursor-not-allowed",
        "aria-disabled:text-muted-foreground",
      ]);
      unmount();
    }
  });

  it.each(PREVIEW_VARIANTS)(
    "has a disabled class for every colour $variant changes under the pointer",
    ({ variant, hover }) => {
      render(<Button variant={variant}>Act</Button>);
      const button = screen.getByRole("button", { name: "Act" });

      // A native disabled button gets no pointer; an aria-disabled one does, and
      // its class wins because Tailwind writes it later (styles/theme.test.ts).
      expect(button).toHaveClass("disabled:pointer-events-none");
      for (const name of hover) {
        const property = name.slice("hover:".length).split("-")[0] ?? "";
        expect(under(button, `aria-disabled:${property}-`)).toHaveLength(1);
      }
    },
  );

  it("draws step 34px high, 4px 12px inside, semibold meta text on the body line height", () => {
    render(<Button size="step">Add</Button>);
    const button = screen.getByRole("button", { name: "Add" });

    expect(plainClasses(button, /^h-/)).toEqual(["h-8.5"]);
    expect(plainClasses(button, /^p[xy]?-/)).toEqual(["px-3", "py-1"]);
    expect(plainClasses(button, /^rounded/)).toEqual(["rounded-md"]);
    expect(plainClasses(button, /^text-\(length:/)).toEqual(["text-(length:--text-meta)"]);
    expect(plainClasses(button, /^font-/)).toEqual(["font-semibold"]);
    expect(plainClasses(button, /^leading-/)).toEqual(["leading-(--leading-body-zh)"]);
  });
});
