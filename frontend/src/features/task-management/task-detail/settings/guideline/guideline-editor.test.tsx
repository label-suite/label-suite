/**
 * The guideline editor (spec task-settings 「標記說明的編輯」; ui-design §元件樹
 * GuidelineEditor, E2): the switch is off with its reason while IAA waits and
 * the texts stay editable; the over-limit sentence says 「再儲存」; refused files
 * are not added; stored attachments can be removed.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import type { TaskSettingsDetailData } from "@/api/generated/label-suite.schemas";

import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { TASK_ID } from "../../task-detail-fixtures.test-helper";
import { settingsData } from "../settings-fixtures.test-helper";
import { GuidelineEditor } from "./guideline-editor";
import { guidelineValuesOf, type GuidelineValues } from "./guideline-form";

const DETAIL = settingsData({
  guideline: {
    versionNo: 1,
    forceGuideline: false,
    annotator: {
      text: "",
      attachments: [{ index: 0, fileName: "rules.pdf", mediaType: "application/pdf", byteSize: 9 }],
    },
    reviewer: { text: "", attachments: [] },
  },
});

let latest: GuidelineValues | null = null;

function Editor({ detail, forceLocked }: { detail: TaskSettingsDetailData; forceLocked: boolean }) {
  const [draft, setDraft] = useState(() => guidelineValuesOf(detail));
  latest = draft;
  return (
    <GuidelineEditor
      detail={detail}
      taskId={TASK_ID}
      draft={draft}
      limits={{ ...OPTIONS_ZH.limits, guidelineTextMaxLength: 10 }}
      forceLocked={forceLocked}
      saving={false}
      onChange={setDraft}
    />
  );
}

describe("GuidelineEditor", () => {
  it("locks only the switch while IAA waits, and says why through aria-describedby", async () => {
    const user = userEvent.setup();
    render(<Editor detail={DETAIL} forceLocked />);

    const toggle = screen.getByRole("switch", { name: "開始標記前強制顯示" });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAccessibleDescription(/只能在草稿狀態修改/);
    expect(screen.getByTestId("force-guideline-locked-note")).toBeInTheDocument();
    const text = screen.getByLabelText("標記說明內容");
    await user.type(text, "新的說明");
    expect(text).toHaveValue("新的說明");
  });

  it("shows no reason and an enabled switch in a draft", () => {
    render(<Editor detail={DETAIL} forceLocked={false} />);

    expect(screen.getByRole("switch", { name: "開始標記前強制顯示" })).toBeEnabled();
    expect(screen.queryByTestId("force-guideline-locked-note")).toBeNull();
  });

  it("says 再儲存 when a text is over the limit", async () => {
    const user = userEvent.setup();
    render(<Editor detail={DETAIL} forceLocked={false} />);

    await user.type(screen.getByLabelText("審核說明內容"), "x".repeat(11));

    expect(screen.getByText("說明最多 10 字，目前 11 字，請刪減後再儲存。")).toBeInTheDocument();
  });

  it("keeps a refused file out and names it under the upload area", async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<Editor detail={DETAIL} forceLocked={false} />);
    const region = screen.getByRole("region", { name: "提供給審核員" });
    const input = region.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error("no file input");

    await user.upload(input, [new File(["x"], "virus.exe"), new File(["# a"], "notes.md")]);

    expect(within(region).getByText(/「virus.exe」不是支援的格式/)).toBeInTheDocument();
    expect(within(region).getByText("notes.md")).toBeInTheDocument();
    expect(latest?.reviewer.added.map((entry) => entry.file.name)).toEqual(["notes.md"]);
  });

  it("[03-03-S354] 附件超過大小或個數時擋下那一個, and what is listed stays", async () => {
    const user = userEvent.setup();
    render(<Editor detail={DETAIL} forceLocked={false} />);
    const region = screen.getByRole("region", { name: "提供給標記員" });
    const input = region.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error("no file input");
    const big = new File(["x"], "big.pdf");
    Object.defineProperty(big, "size", { value: 20 * 1024 * 1024 + 1 });

    await user.upload(input, [big]);

    expect(within(region).getByText(/「big.pdf」超過 20 MB，沒有加入/)).toBeInTheDocument();
    expect(within(region).getByText("rules.pdf")).toBeInTheDocument();
    expect(latest?.annotator.added).toEqual([]);

    // One stored file and nine more fill the group of ten.
    await user.upload(
      input,
      Array.from({ length: 9 }, (_, i) => new File(["x"], `ok-${String(i)}.pdf`)),
    );
    await user.upload(input, [new File(["x"], "eleventh.pdf")]);

    expect(
      within(region).getByText(/「eleventh.pdf」沒有加入，這一組的附件已達 10 個/),
    ).toBeInTheDocument();
    expect(latest?.annotator.kept).toHaveLength(1);
    expect(latest?.annotator.added).toHaveLength(9);
  });

  it("lists a stored attachment with its open link and removes it", async () => {
    const user = userEvent.setup();
    render(<Editor detail={DETAIL} forceLocked={false} />);
    const region = screen.getByRole("region", { name: "提供給標記員" });

    expect(within(region).getByRole("link", { name: "rules.pdf（在新分頁開啟）" })).toHaveAttribute(
      "target",
      "_blank",
    );
    await user.click(within(region).getByRole("button", { name: "移除「rules.pdf」" }));

    expect(within(region).queryByText("rules.pdf")).toBeNull();
    expect(latest?.annotator.kept).toEqual([]);
  });
});
