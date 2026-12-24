/**
 * The multi-label preview's hierarchical selector (ui-design §階層選擇器; spec
 * task-label-config 「單一標籤與多標籤預覽」「階層選擇器」).
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TreeNode } from "@/components/answer-controls/answer-settings";

import { chosenOf, defaultValues, previewRecord } from "../label-config.test-helper";
import { LabelPreviewPanel } from "./label-preview-panel";

const RECORD = previewRecord({ text: "原文內容" }, { text: "input" });
const leaf = (id: string, name = id): TreeNode => ({ id, name, color: "#10B981", children: [] });
const branch = (id: string, children: TreeNode[]): TreeNode => ({
  id,
  name: id,
  color: null,
  children,
});
const TREE = [branch("emotion", [leaf("joy")]), leaf("surprise")];

function panel(tree: TreeNode[] = TREE, max = 0) {
  const values = defaultValues(["multi_label"]);
  return (
    <LabelPreviewPanel
      chosen={chosenOf(["multi_label"], {
        multi_label: { ...values.multi_label, label_options: tree, max_selections: max },
      })}
      record={RECORD}
      inputFieldCount={1}
      locale="zh-TW"
    />
  );
}

async function open(tree?: TreeNode[], max?: number) {
  const user = userEvent.setup();
  const result = render(panel(tree, max));
  await user.click(screen.getByTestId("taxonomy-selector-trigger"));
  return { user, ...result };
}

const box = (path: string) => screen.getByRole("checkbox", { name: path });

describe("TaxonomySelector", () => {
  it("多標籤預覽是階層選擇器: a trigger that opens a dialog, not a list of checkboxes", () => {
    render(panel());

    const trigger = screen.getByTestId("taxonomy-selector-trigger");
    expect(trigger).toHaveTextContent("選擇標籤");
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("[03-02-S104] every node has its own box in a flat, indented list with a fixed title and search", async () => {
    await open();

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("選擇階層標籤")).toBeInTheDocument();
    expect(
      within(dialog).getByRole("searchbox", { name: "搜尋標籤名稱（含上層分類）" }),
    ).toBeInTheDocument();
    expect(
      within(dialog)
        .getAllByRole("checkbox")
        .map((node) => node.getAttribute("aria-label")),
    ).toEqual(["emotion", "emotion › joy", "surprise"]);
    expect(within(dialog).queryByRole("button", { name: /展開|收合/ })).toBeNull();
    const [, joy] = screen.getAllByTestId("taxonomy-preview-option");
    expect(joy?.getAttribute("style")).toContain("--indent: 24px");
  });

  it("draws its boxes for the theme: an unchosen one is not a bright square in the dark", async () => {
    await open();

    expect(box("surprise")).toHaveClass("dark:scheme-dark");
  });

  it("[03-02-S105] ticking a branch does not tick its children", async () => {
    const { user } = await open();

    await user.click(box("emotion"));

    expect(box("emotion")).toBeChecked();
    expect(box("emotion › joy")).not.toBeChecked();
  });

  it("[03-02-S106] the selector stays open, focus stays on the box, and the pick is announced", async () => {
    const { user } = await open();

    await user.click(box("emotion › joy"));

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(box("emotion › joy")).toHaveFocus();
    expect(screen.getByText("已新增 joy，共已選 1 個")).toBeInTheDocument();
  });

  it("[03-02-S107] two nodes of the same name stay apart by their full paths", async () => {
    const { user } = await open([
      branch("positive", [leaf("p_strong", "強烈")]),
      branch("negative", [leaf("n_strong", "強烈")]),
    ]);

    await user.click(box("positive › 強烈"));
    await user.click(box("negative › 強烈"));

    expect(box("positive › 強烈")).toBeChecked();
    expect(box("negative › 強烈")).toBeChecked();
  });

  it("[03-02-S108] a pill shows only the node's name; its remove button names the path", async () => {
    const { user } = await open();
    await user.click(box("emotion › joy"));
    await user.keyboard("{Escape}");

    expect(screen.getByTestId("taxonomy-selected-path")).toHaveTextContent(/^joy$/);
    expect(screen.getByRole("button", { name: "移除 emotion › joy" })).toBeInTheDocument();
    expect(screen.getByTestId("taxonomy-selector-trigger")).toHaveTextContent(
      "已選 1 個 — 選擇標籤",
    );
  });

  it("[03-02-S113] 多標籤勾到上限後其餘停用: at the limit the others are not selectable until one is unticked", async () => {
    const { user } = await open(TREE, 2);
    await user.click(box("emotion › joy"));
    await user.click(box("surprise"));

    expect(box("emotion")).toHaveAttribute("aria-disabled", "true");
    await user.click(box("emotion"));
    expect(box("emotion")).not.toBeChecked();

    await user.click(box("emotion › joy"));
    expect(box("emotion")).toHaveAttribute("aria-disabled", "false");
  });

  it("[03-02-S114] 0 is no limit: every node can be ticked and there is no hint", async () => {
    const { user } = await open(TREE, 0);
    for (const path of ["emotion", "emotion › joy", "surprise"]) await user.click(box(path));

    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(3);
    expect(screen.queryByTestId("taxonomy-max-hint")).toBeNull();
  });

  it("[03-02-S166] a limit above the node count is no limit and shows a hint that does not block", async () => {
    const { user } = await open(TREE, 10);
    for (const path of ["emotion", "emotion › joy", "surprise"]) await user.click(box(path));

    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(3);
    expect(screen.getByTestId("taxonomy-max-hint")).toHaveTextContent(
      "最多可選數量（10）大於可選節點數（3），視為不限。",
    );
  });

  it("搜尋比對節點與上層名稱: a search matches a node and its parents' names", async () => {
    const { user } = await open();
    const search = screen.getByRole("searchbox");

    await user.type(search, "emotion");
    expect(screen.getAllByRole("checkbox").map((node) => node.getAttribute("aria-label"))).toEqual([
      "emotion",
      "emotion › joy",
    ]);
    await user.clear(search);
    await user.type(search, "zzz");
    expect(screen.getByText("找不到符合的標籤。")).toBeInTheDocument();
  });

  it("關閉選擇器: Esc and the close button return focus to the trigger; a click outside closes it", async () => {
    const { user } = await open();
    const trigger = screen.getByTestId("taxonomy-selector-trigger");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "關閉標籤選擇器" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.click(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("[03-02-S109] (preview half) a selected leaf that gets a child stays selected with its own box", async () => {
    const { user, rerender } = await open([leaf("surprise", "surprise")]);
    await user.click(box("surprise"));

    rerender(panel([branch("surprise", [leaf("label_1", "新標籤")])]));

    expect(box("surprise")).toBeChecked();
    expect(box("surprise › 新標籤")).not.toBeChecked();
  });

  it("[03-02-S167] (preview half) deleting a branch drops its selected nodes", async () => {
    const { user, rerender } = await open();
    await user.click(box("emotion › joy"));

    rerender(panel([leaf("surprise")]));

    expect(screen.queryByTestId("taxonomy-selected-path")).toBeNull();
    expect(screen.getByTestId("taxonomy-selector-trigger")).toHaveTextContent(/^選擇標籤$/);
  });

  describe("on a phone (≤480px)", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    /** Makes `matchMedia` answer as a window `width` pixels wide for max-width queries. */
    function windowWidth(width: number) {
      vi.stubGlobal("matchMedia", (query: string) => {
        const max = /max-width:\s*(\d+)px/.exec(query);
        return {
          matches: max === null ? false : width <= Number(max[1]),
          media: query,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        };
      });
    }

    it("階層選擇器 手機 390: the panel is a sheet anchored to the window's bottom, with a handle", async () => {
      windowWidth(390);
      await open();

      const sheet = screen.getByRole("dialog", { name: /選擇階層標籤/ });
      expect(sheet).toHaveAttribute("data-placement", "sheet");
      expect(within(sheet).getByTestId("taxonomy-selector-handle")).toBeInTheDocument();
      expect(screen.getByTestId("taxonomy-selector-sheet-anchor")).toHaveClass("fixed", "bottom-0");
    });

    it("階層選擇器 手機 390: the sheet sits on the modal layer, above the bottom navigation", async () => {
      windowWidth(390);
      await open();

      const sheet = screen.getByRole("dialog", { name: /選擇階層標籤/ });
      expect(sheet).toHaveClass("z-(--z-modal)");
      expect(sheet).not.toHaveClass("z-(--z-dropdown)");
    });

    it("stays a dropdown under the trigger on a wide window", async () => {
      windowWidth(1470);
      await open();

      const panel = screen.getByRole("dialog", { name: /選擇階層標籤/ });
      expect(panel).toHaveAttribute("data-placement", "dropdown");
      expect(within(panel).queryByTestId("taxonomy-selector-handle")).toBeNull();
      expect(screen.queryByTestId("taxonomy-selector-sheet-anchor")).toBeNull();
    });
  });
});
