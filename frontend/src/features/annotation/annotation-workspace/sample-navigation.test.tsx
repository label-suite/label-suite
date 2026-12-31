/**
 * The line with 「上一筆」, the progress, 「下一筆」 and the round button (spec 04-02
 * §中欄上方; annotation-workspace-open ui-design §中欄：導覽與進度).
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { SampleNavigation, type SampleNavigationProps } from "./sample-navigation";

function props(overrides: Partial<SampleNavigationProps> = {}): SampleNavigationProps {
  return {
    canGoBack: true,
    canGoOn: true,
    progress: { submitted: 3, total: 10 },
    onStep: vi.fn(),
    guideOpen: true,
    onToggleGuide: vi.fn(),
    ...overrides,
  };
}

const button = (name: string) => screen.getByRole("button", { name });

describe("[04-02-S13] 首末筆按鈕停用", () => {
  it("at the first item 「上一筆」 is off and 「下一筆」 is on", async () => {
    const shown = props({ canGoBack: false });
    render(<SampleNavigation {...shown} />);

    expect(button("上一筆")).toHaveAttribute("aria-disabled", "true");
    expect(button("下一筆")).not.toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button("上一筆"));
    expect(shown.onStep).not.toHaveBeenCalled();
    await userEvent.click(button("下一筆"));
    expect(shown.onStep).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("停用時焦點還在: the focus stays on 「下一筆」 at the last item, and pressing it again does nothing", async () => {
    const shown = props();
    const { rerender } = render(<SampleNavigation {...shown} />);
    await userEvent.click(button("下一筆"));

    rerender(<SampleNavigation {...shown} canGoOn={false} />);

    expect(button("下一筆")).toHaveFocus();
    expect(button("下一筆")).toBeEnabled();
    await userEvent.keyboard("{Enter} ");
    expect(shown.onStep).toHaveBeenCalledTimes(1);
  });

  it("只有一筆: both are off", () => {
    render(
      <SampleNavigation
        {...props({ canGoBack: false, canGoOn: false, progress: { submitted: 0, total: 1 } })}
      />,
    );

    expect(button("上一筆")).toHaveAttribute("aria-disabled", "true");
    expect(button("下一筆")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("0 / 1 已送出")).toBeVisible();
  });
});

describe("進度", () => {
  it("says how many of his are submitted, and fills the bar by it", () => {
    render(<SampleNavigation {...props()} />);

    expect(screen.getByText("3 / 10 已送出")).toBeVisible();
    expect(screen.getByRole("progressbar", { name: "送出進度" })).toHaveAttribute(
      "aria-valuenow",
      "30",
    );
  });

  it("writes thousands with a comma, in both languages", async () => {
    const long = props({ progress: { submitted: 1024, total: 1248 } });
    const { rerender } = render(<SampleNavigation {...long} />);
    expect(screen.getByText("1,024 / 1,248 已送出")).toBeVisible();

    await changeInterfaceLanguage("en");
    rerender(<SampleNavigation {...long} />);
    expect(screen.getByText("1,024 / 1,248 submitted")).toBeVisible();
    expect(screen.getByRole("progressbar", { name: "Submission progress" })).toBeInTheDocument();
    expect(button("Previous")).toBeVisible();
    expect(button("Next")).toBeVisible();
  });

  it("桌面很窄時的長進度: a long text takes a line of its own there, a short one stays between the buttons", () => {
    const { rerender } = render(<SampleNavigation {...props()} />);
    const line = screen.getByTestId("ws-sample-nav");
    expect(line).toHaveAttribute("data-progress", "short");

    rerender(<SampleNavigation {...props({ progress: { submitted: 1024, total: 1248 } })} />);
    expect(line).toHaveAttribute("data-progress", "long");
    expect(screen.getByTestId("ws-progress-text").className).not.toMatch(/truncate|line-clamp/);
  });

  it("has a skeleton and no number while the count is not known; both buttons are off", () => {
    render(<SampleNavigation {...props({ progress: null, canGoBack: false, canGoOn: false })} />);

    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByTestId("ws-sample-nav")).not.toHaveTextContent(/\d/);
  });
});

describe("說明區收合按鈕", () => {
  it("is named by what it will do, and keeps the focus", async () => {
    const shown = props();
    const { rerender } = render(<SampleNavigation {...shown} />);
    await userEvent.click(button("收合說明區"));
    expect(shown.onToggleGuide).toHaveBeenCalledTimes(1);

    rerender(<SampleNavigation {...shown} guideOpen={false} />);
    expect(button("展開說明區")).toHaveFocus();
    expect(screen.queryByRole("button", { name: "收合說明區" })).toBeNull();
  });

  it("comes last, after 「下一筆」", () => {
    render(<SampleNavigation {...props()} />);

    expect(screen.getAllByRole("button").map((one) => one.textContent || one.ariaLabel)).toEqual([
      "上一筆",
      "下一筆",
      "收合說明區",
    ]);
  });
});

describe("另一種進度的字", () => {
  it("says the words it is given, on a line of their own on a phone", () => {
    render(<SampleNavigation {...props({ progressText: "我已送出審核 3 / 10 個審核單位" })} />);

    expect(screen.getByTestId("ws-progress-text")).toHaveTextContent(
      "我已送出審核 3 / 10 個審核單位",
    );
    expect(screen.queryByText("3 / 10 已送出")).toBeNull();
    expect(screen.getByTestId("ws-sample-nav")).toHaveClass("max-md:flex-wrap");
    expect(screen.getByTestId("ws-progress")).toHaveClass("max-md:basis-full");
  });

  it("an annotator's line stays as it is on a phone", () => {
    render(<SampleNavigation {...props()} />);

    expect(screen.getByTestId("ws-sample-nav")).not.toHaveClass("max-md:flex-wrap");
  });
});

describe("例外處置的上一項與下一項", () => {
  const leader = (progressText: string) =>
    props({
      ...{ progress: { submitted: 0, total: 3 }, progressText, hasBar: false },
      words: { previous: "上一項", next: "下一項" },
    });

  it("says its caller's words and draws no bar", () => {
    render(<SampleNavigation {...leader("待處置例外 3 項")} />);

    expect(button("上一項")).toBeVisible();
    expect(button("下一項")).toBeVisible();
    expect(screen.queryByRole("button", { name: /筆/ })).toBeNull();
    expect(screen.getByText("待處置例外 3 項")).toBeVisible();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("words that fit stay between the buttons on a phone, and longer ones go below", () => {
    const { rerender } = render(<SampleNavigation {...leader("待處置例外 1,234 項")} />);
    expect(screen.getByTestId("ws-sample-nav")).not.toHaveClass("max-md:flex-wrap");

    rerender(<SampleNavigation {...leader("3 exceptions awaiting disposition")} />);
    expect(screen.getByTestId("ws-sample-nav")).toHaveClass("max-md:flex-wrap");
  });
});
