/**
 * The config tool card through the real router, guards and shell (spec
 * task-creation 「建立選項帶標記設定檔的進階宣告」, the screen half; spec
 * task-label-config 「範本按鈕」「項目對名稱」). MSW answers stand-in options
 * whose keys the frontend has never seen: the template buttons and the item
 * name card follow the declarations, not the keys (Hard Rule 5).
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";
import {
  OPTIONS_ZH,
  optionsBody,
  optionsHandler,
} from "@/features/task-management/task-new/task-new-fixtures.test-helper";
import { passClassification } from "@/features/task-management/task-new/task-new-host.test-helper";
import { server } from "@/test/msw-server";

import { NEW_PATH, openAt, stepOne, uploadFiles } from "./task-new-page.test-helper";

const TEMPLATE_TREE = [{ id: "joy-unseen", name: "喜悅", color: "#10B981", children: [] }];

/** The options with an unseen two-text input type and an unseen tree output type. */
function unseenOptions(): TaskCreationOptionsData {
  return {
    ...OPTIONS_ZH,
    inputTypes: [
      ...OPTIONS_ZH.inputTypes,
      { key: "two_texts", name: "兩段文字", inputFieldCount: 2, itemNameFallbacks: ["甲", "乙"] },
    ],
    categories: OPTIONS_ZH.categories.map((category) => {
      if (category.key !== "classification") return category;
      const multi = category.outputTypes.find((type) => type.key === "multi_label");
      if (multi === undefined) throw new Error("no multi label");
      const template = { label_options: TEMPLATE_TREE, max_selections: 1, allow_bypass: true };
      return {
        ...category,
        outputTypes: [
          ...category.outputTypes,
          {
            ...multi,
            key: "emotion_tree",
            name: "情緒樹",
            settings: { ...multi.settings, template },
          },
        ],
      };
    }),
  };
}

function pairFile(): File {
  const records = [0, 1].map((i) => ({ left: `甲${String(i)}`, right: `乙${String(i)}` }));
  return new File([JSON.stringify(records)], "pairs.json");
}

describe("TaskNewPage config tools", () => {
  it("建立選項帶標記設定檔的進階宣告: a template button and the item names follow the declarations", async () => {
    server.use(optionsHandler(() => HttpResponse.json(optionsBody(unseenOptions()))));
    const user = userEvent.setup();
    openAt(NEW_PATH);
    await user.type(await stepOne(), "任務");
    await uploadFiles(user, pairFile());
    for (const column of ["left", "right"]) {
      await user.selectOptions(screen.getByRole("combobox", { name: `角色：${column}` }), "input");
    }
    await user.click(screen.getByRole("checkbox", { name: "分類" }));
    await user.click(screen.getByRole("radio", { name: "情緒樹" }));
    await user.click(screen.getByRole("radio", { name: "兩段文字" }));
    await user.click(screen.getByRole("button", { name: "下一步" }));
    await passClassification(user);
    await screen.findByRole("heading", { level: 2, name: "標記設定檔" });

    const names = screen.getByRole("region", { name: "項目對名稱" });
    expect(within(names).getByRole("textbox", { name: "項目一名稱" })).toHaveValue("left");
    expect(within(names).getByRole("textbox", { name: "項目二名稱" })).toHaveValue("right");

    await user.click(screen.getByRole("button", { name: "套用預設範本：情緒樹" }));
    const editor = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "YAML / JSON 設定" });
    expect(editor.value).toContain("id: joy-unseen");
    expect(editor.value).toContain("input_type: two_texts");
    expect(await screen.findByText("範本已載入，請按「儲存」套用")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "儲存" }));

    expect(await screen.findByText("Code 設定已同步")).toBeInTheDocument();
    // The id box is named after the node's display name, as in the prototype.
    expect(screen.getByRole("textbox", { name: "節點 ID 喜悅" })).toHaveValue("joy-unseen");
  });
});
