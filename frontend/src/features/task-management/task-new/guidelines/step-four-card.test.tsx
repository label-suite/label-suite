/**
 * The guidelines step 「標記說明」 inside the New Task body (ui-design §第四步「標記說明」;
 * spec task-creation 「標記說明的兩組說明與附件」「附件逐檔檢查」「說明字數上限」).
 * The real store and view with MSW's creation options; the first steps are
 * filled through the store, since they have their own tests.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ToastNotice } from "@/components/ui/toast";
import { createQueryClient } from "@/app/query-client";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import {
  finishAll,
  workerStandIns,
  type WorkerStandIns,
} from "../dataset/worker-stand-in.test-helper";
import {
  addDatasetFiles,
  resetTaskNewDraft,
  setCategoryKeys,
  setInputTypeKey,
  setOutputTypeKeys,
  setStep,
  setTaskName,
} from "../task-new-draft-store";
import { optionsHandler } from "../task-new-fixtures.test-helper";
import { TaskNewView } from "../task-new-view";
import { useTaskNew } from "../use-task-new";
import { addGuidelineFiles } from "./task-new-guidelines-store";

let notices: ToastNotice[] = [];
let standIns: WorkerStandIns;

function Host() {
  const model = useTaskNew();
  return (
    <TaskNewView
      model={model}
      onCancel={() => undefined}
      leave={{ open: false, onKeepEditing: () => undefined, onLeave: () => undefined }}
      notify={(notice) => {
        notices.push(notice);
      }}
    />
  );
}

function file(name: string, size = 10): File {
  const made = new File(["x"], name);
  Object.defineProperty(made, "size", { value: size });
  return made;
}

async function reachStepFour(): Promise<UserEvent> {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Host />
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { level: 2, name: /基本資料|Basic info/ });
  const records = Array.from({ length: 100 }, (_, i) => ({ id: i, text: `t${String(i)}` }));
  await act(async () => {
    setTaskName("任務");
    addDatasetFiles([new File([JSON.stringify(records)], "rows.json")]);
    await finishAll(standIns);
    setCategoryKeys(["classification"]);
    setOutputTypeKeys(["single_label"]);
    setInputTypeKey("single_item");
    setStep("labelConfig");
    await finishAll(standIns);
    setStep("startup");
    setStep("guidelines");
  });
  return userEvent.setup({ applyAccept: false });
}

const group = (name: "提供給標記員" | "提供給審核員") => screen.getByRole("region", { name });
const zone = (name: "提供給標記員" | "提供給審核員") =>
  within(group(name)).getByRole("button", { name: `${name}：上傳檔案` });

function fileInput(name: "提供給標記員" | "提供給審核員"): HTMLInputElement {
  const input = group(name).querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no file input");
  return input;
}

function rowNames(name: "提供給標記員" | "提供給審核員"): string[] {
  const list = within(group(name)).queryByRole("list");
  if (list === null) return [];
  return within(list)
    .getAllByRole("listitem")
    .map((item) => item.querySelector("[data-file-name]")?.textContent ?? "");
}

beforeEach(() => {
  notices = [];
  standIns = workerStandIns();
  resetTaskNewDraft({ createWorker: standIns.createWorker });
  server.use(optionsHandler());
});

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

describe("標記說明的兩組說明與附件", () => {
  it("lays out the notice, the two groups top to bottom and force display last", async () => {
    await reachStepFour();

    const title = screen.getByRole("heading", { level: 2, name: "標記說明" });
    expect(title.nextElementSibling).toHaveTextContent(
      "此步驟為選填。不上傳說明，仍可完成任務建立。",
    );
    expect(screen.getByRole("textbox", { name: "標記說明內容" })).toHaveAttribute(
      "placeholder",
      "輸入提供給標記員的任務說明、判斷準則與注意事項",
    );
    expect(screen.getByRole("textbox", { name: "審核說明內容" })).toHaveAttribute("rows", "6");
    const annotator = group("提供給標記員");
    expect(
      annotator.compareDocumentPosition(group("提供給審核員")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("[03-02-S193] 兩組附件清單彼此獨立", async () => {
    const user = await reachStepFour();

    await user.upload(fileInput("提供給標記員"), [file("a.pdf"), file("b.png")]);

    expect(rowNames("提供給標記員")).toEqual(["a.pdf", "b.png"]);
    expect(rowNames("提供給審核員")).toEqual([]);
  });

  it("[03-02-S194] 附件支援多檔與逐檔移除: only that row goes and focus moves to the next remove button", async () => {
    const user = await reachStepFour();
    await user.upload(fileInput("提供給標記員"), [file("a.pdf"), file("b.png"), file("c.md")]);

    await user.click(screen.getByRole("button", { name: "移除「b.png」" }));

    expect(rowNames("提供給標記員")).toEqual(["a.pdf", "c.md"]);
    expect(screen.getByRole("button", { name: "移除「c.md」" })).toHaveFocus();
  });

  it("focus goes to the row above after the last row, and to the upload area when the list empties", async () => {
    const user = await reachStepFour();
    await user.upload(fileInput("提供給審核員"), [file("a.pdf"), file("b.png")]);

    await user.click(screen.getByRole("button", { name: "移除「b.png」" }));
    expect(screen.getByRole("button", { name: "移除「a.pdf」" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "移除「a.pdf」" }));
    expect(zone("提供給審核員")).toHaveFocus();
    expect(within(group("提供給審核員")).queryByRole("list")).toBeNull();
  });

  it("附件清單的類型標記跟著語言", async () => {
    const user = await reachStepFour();
    await user.upload(fileInput("提供給標記員"), [file("a.pdf"), file("b.png"), file("c.md")]);
    const tags = () =>
      within(group("提供給標記員"))
        .getAllByTestId("guideline-file-kind")
        .map((tag) => tag.textContent);
    expect(tags()).toEqual(["PDF", "圖片", "Markdown"]);

    await act(async () => {
      await changeInterfaceLanguage("en");
    });

    const list = screen.getByRole("region", { name: "For annotators" });
    expect(
      within(list)
        .getAllByTestId("guideline-file-kind")
        .map((tag) => tag.textContent),
    ).toEqual(["PDF", "Image", "Markdown"]);
  });

  it("進標記說明時附件清單是空的", async () => {
    await reachStepFour();

    expect(within(group("提供給標記員")).queryByRole("list")).toBeNull();
    expect(within(group("提供給審核員")).queryByRole("list")).toBeNull();
  });

  it("[03-02-S197] 強制顯示預設關閉", async () => {
    await reachStepFour();

    const toggle = screen.getByRole("switch", { name: "開始標記前強制顯示" });
    expect(toggle).not.toBeChecked();
    expect(toggle).toHaveAccessibleDescription("啟用後，標記員進入作業前必須先閱讀說明");
  });

  it("the upload area is a button named with its group; Enter and Space open the picker", async () => {
    const user = await reachStepFour();
    const input = fileInput("提供給標記員");
    const click = vi.spyOn(input, "click");
    expect(input).toHaveAttribute("tabindex", "-1");

    zone("提供給標記員").focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(zone("提供給標記員").tagName).toBe("BUTTON");
    expect(click).toHaveBeenCalledTimes(2);
  });
});

describe("說明字數上限", () => {
  it("[03-02-S225] 說明超過上限時擋下建立: kept whole, said below the field and in the banner, and Create task blocked", async () => {
    const user = await reachStepFour();
    const field = screen.getByRole("textbox", { name: "審核說明內容" });
    field.focus();
    await user.paste("字".repeat(10_001));

    const sentence = "說明最多 10000 字，目前 10001 字，請刪減後再建立任務。";
    expect(field).toHaveValue("字".repeat(10_001));
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveAccessibleDescription(sentence);
    expect(screen.getByTestId("step-one-banner")).toHaveTextContent(sentence);
    expect(screen.getByRole("button", { name: "建立任務" })).toBeDisabled();

    await user.keyboard("{Backspace}");

    expect(field).not.toHaveAttribute("aria-invalid");
    expect(screen.getByTestId("step-one-banner")).toBeEmptyDOMElement();
    expect(screen.getByRole("button", { name: "建立任務" })).toBeEnabled();
  });
});

describe("附件逐檔檢查", () => {
  it("[03-02-S195] 不支援的附件格式被擋下: the good ones join, one notice names notes.docx", async () => {
    const user = await reachStepFour();

    await user.upload(fileInput("提供給標記員"), [file("a.pdf"), file("notes.docx"), file("d.md")]);

    expect(rowNames("提供給標記員")).toEqual(["a.pdf", "d.md"]);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      variant: "error",
      message:
        "「notes.docx」不是支援的格式，沒有加入。附件只接受 PDF、圖片（PNG、JPG、JPEG、WebP）或 Markdown。",
    });
  });

  it("[03-02-S196] 不支援的圖片格式被擋下", async () => {
    const user = await reachStepFour();

    await user.upload(fileInput("提供給審核員"), [file("cat.gif")]);

    expect(rowNames("提供給審核員")).toEqual([]);
    expect(notices[0]?.message).toBe(
      "「cat.gif」不是支援的格式，沒有加入。附件只接受 PDF、圖片（PNG、JPG、JPEG、WebP）或 Markdown。",
    );
  });

  it("空檔案被當成格式不支援", async () => {
    const user = await reachStepFour();

    await user.upload(fileInput("提供給標記員"), [file("empty.md", 0)]);

    expect(rowNames("提供給標記員")).toEqual([]);
    expect(notices[0]?.message).toMatch(/^「empty\.md」不是支援的格式，沒有加入。/);
  });

  it("[03-02-S224] 超過大小與數量上限的檔案被擋下: one notice, one line per file", async () => {
    const user = await reachStepFour();
    act(() => {
      addGuidelineFiles(
        "annotator",
        Array.from({ length: 9 }, (_, i) => file(`old-${String(i)}.pdf`)),
      );
    });

    await user.upload(fileInput("提供給標記員"), [
      file("big.pdf", 20_971_521),
      file("x.pdf"),
      file("y.pdf"),
    ]);

    expect(rowNames("提供給標記員")).toHaveLength(10);
    expect(rowNames("提供給標記員").at(-1)).toBe("x.pdf");
    expect(notices).toHaveLength(1);
    expect([notices[0]?.message, notices[0]?.description]).toEqual([
      "「big.pdf」超過 20 MB，沒有加入。每個附件最多 20 MB。",
      "「y.pdf」沒有加入，這一組的附件已達 10 個。",
    ]);
    expect(rowNames("提供給審核員")).toEqual([]);
  });

  it("two files kept out at once: one notice whose text has each file on its own line", async () => {
    const user = await reachStepFour();

    await user.upload(fileInput("提供給標記員"), [file("notes.docx"), file("cat.gif")]);

    expect(notices).toHaveLength(1);
    const lines = [notices[0]?.message ?? "", ...(notices[0]?.description ?? "").split("\n")];
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("notes.docx");
    expect(lines[0]).not.toContain("cat.gif");
    expect(lines[1]).toContain("cat.gif");
    expect(lines[1]).not.toContain("notes.docx");
  });

  it("three files kept out: the later two each on their own line of the description", async () => {
    const user = await reachStepFour();

    await user.upload(fileInput("提供給標記員"), [file("a.docx"), file("b.gif"), file("c.exe")]);

    const description = notices[0]?.description ?? "";
    expect(description.split("\n")).toEqual([
      "「b.gif」不是支援的格式，沒有加入。附件只接受 PDF、圖片（PNG、JPG、JPEG、WebP）或 Markdown。",
      "「c.exe」不是支援的格式，沒有加入。附件只接受 PDF、圖片（PNG、JPG、JPEG、WebP）或 Markdown。",
    ]);
  });

  it("同名檔案各自一列", async () => {
    const user = await reachStepFour();

    await user.upload(fileInput("提供給標記員"), [file("guide.pdf")]);
    await user.upload(fileInput("提供給標記員"), [file("guide.pdf")]);

    expect(rowNames("提供給標記員")).toEqual(["guide.pdf", "guide.pdf"]);
    expect(notices).toEqual([]);
  });
});
