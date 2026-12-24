/**
 * The multi-label taxonomy tree editor (ui-design §階層標籤樹; spec
 * task-label-config 「面板的欄位依輸出類型的宣告產生」「階層標籤樹的編輯」
 * 「階層標籤的上限與三個入口共用的檢查」).
 */
import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import type { TreeNode } from "@/components/answer-controls/answer-settings";

import { renderSettings } from "../label-config.test-helper";
import type { OutputSettingsValue } from "../output-config";

const leaf = (id: string, color: string | null = "#10B981"): TreeNode => ({
  id,
  name: id,
  color,
  children: [],
});

function setup(tree?: TreeNode[]) {
  const user = userEvent.setup();
  const latest: { values: Record<string, OutputSettingsValue> } = { values: {} };
  renderSettings({
    keys: ["multi_label"],
    ...(tree === undefined
      ? {}
      : {
          initial: { multi_label: { label_options: tree, max_selections: 0, allow_bypass: true } },
        }),
    onValues: (values) => {
      latest.values = values;
    },
  });
  return { user, latest, tree: () => latest.values.multi_label?.label_options };
}

function item(name: string): HTMLElement {
  return screen.getByRole("treeitem", { name });
}

function live(): HTMLElement | null {
  return (
    screen
      .getByRole("tree")
      .closest("[data-testid='taxonomy-tree-editor']")
      ?.querySelector("[aria-live]") ?? null
  );
}

describe("TaxonomyTreeField", () => {
  it("多標籤的標籤選項是一棵樹: two roots, five named buttons each, and 新增根標籤 below", () => {
    setup();

    const tree = screen.getByRole("tree", { name: "標籤分類樹" });
    expect(
      within(tree)
        .getAllByRole("treeitem")
        .map((node) => node.getAttribute("aria-label")),
    ).toEqual(["emotion", "surprise"]);
    for (const name of ["新增子標籤至", "在後方新增同層標籤", "上移", "下移", "刪除"]) {
      expect(
        within(item("emotion")).getByRole("button", { name: `${name} emotion` }),
      ).toBeInTheDocument();
    }
    expect(screen.getByRole("textbox", { name: "顯示名稱 emotion" })).toHaveValue("emotion");
    expect(screen.getByRole("textbox", { name: "節點 ID emotion" })).toHaveValue("emotion");
    expect(screen.getByRole("button", { name: "新增根標籤" })).toBeInTheDocument();
  });

  it("樹的節點列 手機 390: the row wraps, the id and the 36px buttons drop below the name", () => {
    setup();

    const row = within(item("emotion")).getByTestId("taxonomy-node-name-input").closest("div");
    expect(row).toHaveClass("max-[480px]:grid", "max-[480px]:grid-cols-[auto_minmax(0,1fr)]");
    expect(screen.getByRole("textbox", { name: "節點 ID emotion" })).toHaveClass(
      "max-[480px]:col-start-2",
      "max-[480px]:w-full",
    );
    for (const name of ["新增子標籤至", "在後方新增同層標籤", "上移", "下移", "刪除"]) {
      expect(within(item("emotion")).getByRole("button", { name: `${name} emotion` })).toHaveClass(
        "max-[480px]:size-9",
      );
    }
  });

  it("[03-02-S103] builds three levels with unique ids and announces each step", async () => {
    const { user, tree } = setup([]);
    const announced: string[] = [];
    const note = () => announced.push(live()?.textContent ?? "");

    await user.click(screen.getByRole("button", { name: "新增根標籤" }));
    note();
    await user.click(screen.getByRole("button", { name: "新增子標籤至 新標籤" }));
    note();
    const [, child] = screen.getAllByRole("button", { name: "新增子標籤至 新標籤" });
    await user.click(child ?? document.body);
    note();
    const siblings = screen.getAllByRole("button", { name: "在後方新增同層標籤 新標籤" });
    await user.click(siblings[2] ?? document.body);
    note();

    const shape = (nodes: TreeNode[]): unknown =>
      nodes.map((node) => ({
        id: node.id,
        name: node.name,
        leafColor: node.children.length === 0 ? /^#[0-9A-F]{6}$/i.test(node.color ?? "") : null,
        children: shape(node.children),
      }));
    expect(shape(tree() as TreeNode[])).toEqual([
      {
        id: "label_1",
        name: "新標籤",
        leafColor: null,
        children: [
          {
            id: "label_2",
            name: "新標籤",
            leafColor: null,
            children: [
              { id: "label_3", name: "新標籤", leafColor: true, children: [] },
              { id: "label_4", name: "新標籤", leafColor: true, children: [] },
            ],
          },
        ],
      },
    ]);
    expect((tree() as TreeNode[])[0]?.color).toBeNull();
    expect(announced).toEqual([
      "已新增根標籤。",
      "已新增子標籤。",
      "已新增子標籤。",
      "已新增同層標籤。",
    ]);
  });

  it("改名不改識別碼: renaming keeps the id", async () => {
    const { user, tree } = setup();

    const name = screen.getByRole("textbox", { name: "顯示名稱 emotion" });
    await user.clear(name);
    await user.type(name, "情緒");

    expect(Array.isArray(tree()) ? (tree() as unknown[])[0] : null).toMatchObject({
      id: "emotion",
      name: "情緒",
    });
  });

  it("[03-02-S109] (panel half) a leaf getting a child becomes a branch with a folder and no colour", async () => {
    const { user, tree } = setup([leaf("emotion"), leaf("surprise", "#F59E0B")]);
    expect(screen.getByLabelText("顏色：surprise")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "新增子標籤至 surprise" }));

    expect(screen.queryByLabelText("顏色：surprise")).toBeNull();
    expect((tree() as TreeNode[])[1]).toMatchObject({ id: "surprise", color: null });
    expect(item("surprise")).toHaveAttribute("aria-expanded", "true");
  });

  it("用鍵盤走訪標籤樹: arrows, Home and End walk the visible nodes with one Tab stop", () => {
    setup([
      { id: "emotion", name: "emotion", color: null, children: [leaf("joy")] },
      leaf("surprise"),
    ]);
    const emotion = item("emotion");
    emotion.focus();
    fireEvent.keyDown(emotion, { key: "ArrowLeft" });
    expect(screen.queryByRole("treeitem", { name: "joy" })).toBeNull();
    expect(item("emotion")).toHaveFocus();

    fireEvent.keyDown(item("emotion"), { key: "ArrowRight" });
    expect(item("joy")).toBeInTheDocument();
    fireEvent.keyDown(item("emotion"), { key: "ArrowRight" });
    expect(item("joy")).toHaveFocus();
    fireEvent.keyDown(item("joy"), { key: "ArrowDown" });
    expect(item("surprise")).toHaveFocus();
    fireEvent.keyDown(item("surprise"), { key: "Home" });
    expect(item("emotion")).toHaveFocus();
    fireEvent.keyDown(item("emotion"), { key: "End" });
    expect(item("surprise")).toHaveFocus();

    const stops = screen.getAllByRole("treeitem").filter((node) => node.tabIndex === 0);
    expect(stops).toEqual([item("surprise")]);
  });

  it("同層第一個不能上移: the first cannot move up, the last cannot move down", async () => {
    const { user, tree } = setup();

    expect(screen.getByRole("button", { name: "上移 emotion" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "下移 surprise" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "上移 surprise" }));

    expect((tree() as TreeNode[]).map((node) => node.id)).toEqual(["surprise", "emotion"]);
  });

  it("[03-02-S112] (manual half) at 500 nodes adding does nothing and says so", async () => {
    const full = Array.from({ length: 500 }, (_, i) => leaf(`n${String(i)}`));
    const { user, latest } = setup(full);

    await user.click(screen.getByRole("button", { name: "新增根標籤" }));

    expect(live()).toHaveTextContent("已達標籤樹限制。");
    expect(latest.values).toEqual({});
  });

  it("識別碼重複時擋下: a repeated id shows and announces the message until fixed", async () => {
    const { user } = setup();
    const id = screen.getByRole("textbox", { name: "節點 ID surprise" });

    await user.clear(id);
    await user.type(id, "emotion");
    expect(screen.getByTestId("taxonomy-tree-error")).toHaveTextContent(
      "節點 ID 必須在整棵樹中唯一。",
    );
    expect(live()).toHaveTextContent("節點 ID 必須在整棵樹中唯一。");

    const changed = screen.getAllByRole("textbox", { name: "節點 ID surprise" })[0] ?? id;
    await user.clear(changed);
    await user.type(changed, "surprise");
    expect(screen.queryByTestId("taxonomy-tree-error")).toBeNull();
  });

  it("名稱超過 100 字時保留輸入並擋下: 101 characters stay and the message shows", async () => {
    const { user } = setup();
    const name = screen.getByRole("textbox", { name: "顯示名稱 emotion" });

    await user.clear(name);
    await user.click(name);
    await user.paste("x".repeat(101));

    expect(name).toHaveValue("x".repeat(101));
    expect(name).not.toHaveAttribute("maxlength");
    expect(screen.getByTestId("taxonomy-tree-error")).toHaveTextContent(
      "節點 ID 與名稱不得超過 100 字。",
    );
  });

  it("第 9 層不能新增 (manual half): a node on level 8 cannot get a child", () => {
    let chain: TreeNode = leaf("d8");
    for (let level = 7; level >= 1; level -= 1) {
      chain = {
        id: `d${String(level)}`,
        name: `d${String(level)}`,
        color: null,
        children: [chain],
      };
    }
    setup([chain]);

    expect(screen.getByRole("button", { name: "新增子標籤至 d8" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "新增子標籤至 d7" })).toBeEnabled();
  });
});
