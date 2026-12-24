/**
 * A press that is held back (annotation-submission 8.3; spec 04-02
 * §作答完整性與提交阻擋, §「無法判定」 第 6–8 條; ui-design §送出被擋): nothing is
 * sent, he stays where he is, and every place that is wrong says so. Each test
 * presses the button and looks at the requests.
 */
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import type { AnnotationOutputData } from "@/api/generated/label-suite.schemas";
import { dragSelect } from "@/components/answer-controls/answer-controls.test-helper";
import type { OutputType } from "@/features/annotation/annotation-workspace/answering/answer-blocks";
import {
  ENTITY,
  FREE_TEXT,
  RELATION,
  SCORE,
  SEQUENCE,
  SINGLE,
  input,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  idOf,
  refusal,
  workspaceUrl,
  type WorkspaceBackend,
} from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { currentUrl, openAt } from "./annotation-list-page.test-helper";
import {
  answeringBackend,
  card,
  choice,
  chosen,
  notice,
  noticed,
  open,
  saveButton,
  settled,
  status,
  submitButton,
  textBox,
  writesOf,
} from "./annotation-workspace-page.answers.test-helper";

const UNANSWERED = "這一項還沒作答，完成後才能送出";
const COMPLETE_FIRST = "請完成所有標記項目後再送出";
const REASON = "請填寫無法判定的理由";
const TEXT = "台積電董事長魏哲家";
const tick = (name: string) =>
  within(block(name)).getByRole("button", { name: "無法判定 (Bypass)" });

let backend: WorkspaceBackend;

beforeEach(() => {
  backend = answeringBackend();
  backend.prefills = () => [];
  backend.fields = () => [input("text", TEXT)];
});

const block = (name: string) => within(card()).getByRole("region", { name });
const faults = () => screen.queryAllByTestId("ws-output-error").map((each) => each.textContent);
const marked = () =>
  screen
    .getAllByTestId("ws-output-block")
    .filter((each) => each.hasAttribute("data-fault"))
    .map((each) => each.getAttribute("aria-label"));

/** Stores a draft of the first item, as if he had saved it before. */
function store(...outputs: Pick<AnnotationOutputData, "outputType" | "value">[]): void {
  backend.stored.set(1, {
    status: "saved",
    savedAt: "2026-12-23T06:05:00.000Z",
    version: 1,
    outputs: outputs.map((each) => ({ ...each, bypassed: false, bypassReason: "" })),
  });
}

/** Presses 「送出標記」 and expects that nothing was sent and nothing moved. */
async function heldBack(): Promise<void> {
  const url = currentUrl();
  const sent = writesOf(backend).length;
  await userEvent.click(submitButton());
  await settled();
  expect(writesOf(backend)).toHaveLength(sent);
  expect(currentUrl()).toBe(url);
}

async function sendsNow(): Promise<void> {
  await userEvent.click(submitButton());
  await noticed("標記已送出", "success");
}

async function mark(name: string, from: number, to: number, type: string): Promise<void> {
  dragSelect(within(block(name)).getByTestId("sequence-source-text"), from, to);
  await userEvent.click(within(block(name)).getByRole("button", { name: type }));
}

describe("沒完成", () => {
  it("[04-02-S160] 任一區塊沒完成就擋: marks that one only, keeps the others, and goes to it", async () => {
    backend.outputTypes = [SINGLE, SCORE, FREE_TEXT];
    await open();
    await userEvent.click(choice("negative"));
    await userEvent.type(textBox(), "很好");
    expect(marked()).toEqual([]);
    await heldBack();

    await noticed(COMPLETE_FIRST, "warning");
    expect(marked()).toEqual(["單維度"]);
    expect(faults()).toEqual([UNANSWERED]);
    expect(block("單維度")).toHaveFocus();
    expect(block("單維度")).toHaveAccessibleDescription(UNANSWERED);
    expect(chosen()).toEqual(["negative"]);
    expect(textBox()).toHaveValue("很好");
  });

  it("[04-02-S173] 阻擋的送出不導頁, in English as well", async () => {
    backend.outputTypes = [SINGLE, FREE_TEXT];
    await open();
    await act(() => changeInterfaceLanguage("en"));
    await settled();
    await heldBack();

    await noticed("Please answer every output before submitting", "warning");
    expect(faults()).toEqual([
      "Answer this item before submitting",
      "Answer this item before submitting",
    ]);
    expect(document.activeElement).toBe(screen.getAllByTestId("ws-output-block")[0]);
  });

  it("改好一塊只消掉一塊, and what is emptied again is not marked before the next press", async () => {
    backend.outputTypes = [SINGLE, FREE_TEXT];
    await open();
    await heldBack();
    await userEvent.click(choice("negative"));
    expect(marked()).toEqual(["自由文字"]);
    await userEvent.type(textBox(), "好");
    expect(marked()).toEqual([]);
    await userEvent.type(textBox(), "{Backspace}");

    expect(marked()).toEqual([]);
    await heldBack();
    expect(marked()).toEqual(["自由文字"]);
  });

  it("another item is not marked by this one", async () => {
    await open();
    await heldBack();
    await userEvent.click(screen.getByRole("button", { name: "下一筆" }));
    await settled();

    expect(marked()).toEqual([]);
  });

  it("a draft may have parts that are not answered", async () => {
    backend.outputTypes = [SINGLE, FREE_TEXT];
    await open();
    await userEvent.click(choice("negative"));
    await userEvent.click(saveButton());

    await noticed("已儲存", "success");
    expect(marked()).toEqual([]);
    expect(writesOf(backend)[0]?.sent?.outputs[1]?.value).toBeNull();
  });

  it.each([
    ["序列標註", SEQUENCE],
    ["實體辨識", ENTITY],
  ] as [string, OutputType][])("[04-02-S103] 沒標任何範圍要擋: %s", async (name, output) => {
    backend.outputTypes = [output];
    await open();
    await heldBack();
    expect(marked()).toEqual([name]);
    await mark(name, 0, 3, "ORG");

    await sendsNow();
  });

  it("[04-02-S103] 沒標任何範圍要擋: 關係識別", async () => {
    backend.outputTypes = [RELATION];
    await open();
    await heldBack();
    expect(faults()).toEqual([UNANSWERED]);
    const part = { text: "台積電" };
    store({
      outputType: RELATION.key,
      value: { triples: [{ subject: part, relation: part, object: part }] },
    });
    cleanup();
    openAt(workspaceUrl(1));
    await screen.findByTestId("relation-triple-row");
    await settled();

    await sendsNow();
  });

  it("整合的那一塊說得出是哪一種, and is marked once", async () => {
    backend.outputTypes = [ENTITY, RELATION];
    await open();
    await userEvent.click(within(card()).getByRole("button", { name: /^關係識別：無法判定/ }));
    await heldBack();

    expect(faults()).toEqual([`實體辨識：${UNANSWERED}`]);
    expect(screen.getByText(REASON)).toBeVisible();
    await noticed(`${COMPLETE_FIRST}請填寫以下輸出類型「無法判定」的理由：關係識別`, "warning");
    expect(document.querySelectorAll("[data-fault]")).toHaveLength(1);
  });

  it("[04-02-S92] 中點不算作答", async () => {
    backend.outputTypes = [SCORE];
    await open();
    await heldBack();

    expect(marked()).toEqual(["單維度"]);
  });

  it("[04-02-S146] 有預填就以實際值初始化: a prefilled one is sent, an empty prefill is not an answer", async () => {
    backend.outputTypes = [SINGLE];
    backend.prefills = () => [
      { outputType: SINGLE.key, value: { shape: "label", value: "positive" } },
    ];
    await open();
    await sendsNow();
    expect(writesOf(backend)[0]?.sent?.outputs[0]?.value).toEqual({ paths: [["positive"]] });

    backend.outputTypes = [SEQUENCE];
    backend.prefills = () => [{ outputType: SEQUENCE.key, value: { shape: "spans", value: [] } }];
    cleanup();
    openAt(workspaceUrl(3));
    await screen.findByTestId("ws-annotation-card");
    await settled();
    await heldBack();
    expect(marked()).toEqual(["序列標註"]);
  });

  it("[04-02-S321] 不合法的預填不帶入: what says so does not hold back", async () => {
    backend.outputTypes = [SINGLE, SEQUENCE];
    const span = (start: number, end: number, label = "ORG") => ({
      segment: null,
      start,
      end,
      label,
    });
    backend.prefills = () => [
      { outputType: SINGLE.key, value: { shape: "label", value: "positive" } },
      {
        outputType: SEQUENCE.key,
        value: { shape: "spans", value: [span(0, 3), span(5, 99), span(4, 5, "CANARY-x")] },
      },
    ];
    await open();
    expect(screen.getByText(/超出原始文本範圍，未帶入/)).toBeVisible();

    await sendsNow();
  });

  it("對話串的項目還不能送出: a draft can be saved; what is marked in the talk holds the rest back", async () => {
    backend.outputTypes = [SINGLE, ENTITY];
    backend.fields = () => [input("turns", '[{"text": "嗨"}]', "raw_turns")];
    await open();
    await userEvent.click(choice("negative"));
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");
    await heldBack();

    await noticed(COMPLETE_FIRST, "warning");
    expect(marked()).toEqual(["實體辨識"]);
    expect(faults()).toEqual([]);
    expect(block("實體辨識")).toHaveTextContent("這一項要在對話串上標記，目前還不能作答。");
    expect(within(block("實體辨識")).queryByRole("button")).toBeNull();
    expect(block("實體辨識")).toHaveFocus();
  });
});

describe("無法判定的理由", () => {
  it("[04-02-S141] 無法判定要填理由: none and blanks are the same, and the focus is in the field", async () => {
    await open();
    await userEvent.click(tick("單一標籤"));
    const field = () => screen.getByRole("textbox", { name: "無法判定的理由" });
    for (const reason of ["", "  "]) {
      if (reason !== "") await userEvent.type(field(), reason);
      await heldBack();
      await noticed("請填寫以下輸出類型「無法判定」的理由：單一標籤", "warning");
      expect(field()).toHaveFocus();
      expect(field()).toBeInvalid();
      expect(field()).toHaveAccessibleDescription(`${REASON} 理由會隨標記送出寫入歷程，審核員可見`);
    }
    await userEvent.type(field(), "看不出來");
    expect(screen.queryByText(REASON)).toBeNull();

    await sendsNow();
    expect(writesOf(backend)[0]?.sent?.outputs[0]).toEqual({
      outputType: SINGLE.key,
      value: null,
      bypassed: true,
      bypassReason: "  看不出來",
    });
  });

  it("is not asked for in red as soon as 無法判定 is ticked in a block that was marked", async () => {
    await open();
    await heldBack();
    expect(marked()).toEqual(["單一標籤"]);
    expect(block("單一標籤")).toHaveClass("outline-2");
    await userEvent.click(tick("單一標籤"));

    expect(marked()).toEqual([]);
    expect(screen.queryByText(REASON)).toBeNull();
    await heldBack();
    expect(screen.getByText(REASON)).toBeVisible();
    // The field says it; the frame is for a block that is not answered.
    expect(block("單一標籤")).not.toHaveClass("outline-2");
  });

  it("[04-02-S142] 多個輸出類型各自判定: names the blank one only, and an unanswered one in the same notice", async () => {
    backend.outputTypes = [SINGLE, SCORE, FREE_TEXT];
    await open();
    await userEvent.type(textBox(), "好");
    await userEvent.click(tick("單一標籤"));
    await userEvent.click(tick("單維度"));
    await userEvent.type(
      within(block("單維度")).getByRole("textbox", { name: "無法判定的理由" }),
      "看不出來",
    );
    await heldBack();
    await noticed("請填寫以下輸出類型「無法判定」的理由：單一標籤", "warning");
    expect(marked()).toEqual(["單一標籤"]);

    await userEvent.clear(textBox());
    await heldBack();
    await waitFor(() => {
      expect(notice()?.querySelector("[data-slot=toast-description]")).toHaveTextContent(
        "請填寫以下輸出類型「無法判定」的理由：單一標籤",
      );
    });
    expect(notice()).toHaveTextContent(COMPLETE_FIRST);
    expect(marked()).toEqual(["單一標籤", "自由文字"]);
  });
});

describe("內容不合規則", () => {
  it("[04-02-S89] 預填值不合法要擋: says it where it stood, and a draft has no score", async () => {
    backend.outputTypes = [SCORE];
    backend.prefills = () => [{ outputType: SCORE.key, value: { shape: "number", value: 9 } }];
    await open();
    const sentence = "預填的分數 9 不在 1–5 內，請重新評分";
    await heldBack();
    await noticed(sentence, "warning");
    expect(faults()).toEqual([]);
    expect(marked()).toEqual(["單維度"]);
    expect(within(card()).getByRole("alert")).toHaveFocus();
    await userEvent.click(saveButton());

    await noticed("已儲存", "success");
    expect(writesOf(backend)[0]?.sent?.outputs[0]?.value).toBeNull();
  });

  const span = (label: string, start: number, end: number, segment?: number) => ({
    label,
    text: "字".repeat(end - start),
    start,
    end,
    ...(segment === undefined ? {} : { segment }),
  });
  const person: OutputType = {
    ...SEQUENCE,
    settings: { entities: [{ name: "人名", color: "#6366F1" }], snap_unit: "character" },
  };

  it("[04-02-S102] 範圍起訖不合法要擋: names the second of the list, for a draft as well", async () => {
    backend.outputTypes = [person];
    backend.fields = () => [input("text", "字".repeat(9))];
    store({ outputType: person.key, value: { spans: [span("人名", 0, 3), span("人名", 7, 12)] } });
    await open();
    const sentence = "第 2 筆〈人名〉的位置超出原始文本，請刪除後重標";
    await heldBack();
    await noticed(sentence, "warning");
    expect(faults()).toEqual([sentence]);
    await userEvent.click(saveButton());
    await settled();
    expect(writesOf(backend)).toEqual([]);
    const remove = within(card()).getAllByRole("button", { name: /刪除/ })[1];
    if (remove === undefined) throw new Error("nothing to delete");
    await userEvent.click(remove);
    expect(faults()).toEqual([]);

    await sendsNow();
  });

  it.each([
    [
      "[04-02-S293] 配對任務的範圍超出所在那一段時擋下提交",
      0,
      "第 1 筆〈人名〉的位置超出〈前提〉的文字範圍，請刪除後重標",
    ],
    [
      "[04-02-S297] 配對任務記的段落不存在時擋下提交",
      2,
      "第 1 筆〈人名〉記的段落不存在，請刪除後重標",
    ],
  ])("%s", async (_name, segment, sentence) => {
    backend.outputTypes = [person];
    backend.itemNames = ["前提", "假設"];
    backend.fields = () => [input("a", "字字字"), input("b", "字".repeat(20))];
    store({ outputType: person.key, value: { spans: [span("人名", 1, 6, segment)] } });
    await open();
    await heldBack();

    await noticed(sentence, "warning");
    expect(faults()).toEqual([sentence]);
  });

  it("[04-02-S75] 配對任務缺一邊要擋: goes to the sentence that stood there", async () => {
    backend.itemNames = ["前提", "假設"];
    backend.fields = () => [input("premise", "CANARY-a"), input("hypothesis", " ")];
    await open();
    await userEvent.click(choice("negative"));
    await heldBack();

    const sentence = "這筆資料缺少「hypothesis」的內容，無法送出，請回報專案負責人";
    await noticed(sentence, "warning");
    expect(screen.getByTestId("ws-missing-content")).toHaveTextContent(sentence);
    expect(screen.getByTestId("ws-missing-content")).toHaveFocus();
    expect(marked()).toEqual([]);
  });

  it("[04-02-S05] 輸出類型是空的要擋: both buttons say why, and neither writes", async () => {
    backend.outputTypes = [];
    openAt(workspaceUrl(1));
    const alert = await screen.findByTestId("ws-task-incomplete");
    const sentence = "任務設定不完整，沒有可作答的項目，暫時無法送出標記。請聯絡專案負責人。";
    for (const button of [submitButton(), saveButton()]) {
      await userEvent.click(button);
      await noticed(sentence, "warning");
      expect(alert).toHaveFocus();
    }
    expect(status()).toBe("尚未儲存");
    expect(writesOf(backend)).toEqual([]);
  });

  it.each([
    ["draft", "zh-TW", "這一項的內容不符合任務設定，沒有存入。"],
    ["submission", "en", "This answer does not match the task settings and was not saved."],
  ] as const)(
    "平台說內容不合規則 (%s, %s): that block says so until it is changed",
    async (action, language, sentence) => {
      backend.outputTypes = [FREE_TEXT, SINGLE];
      await open();
      await userEvent.type(textBox(), "好");
      await userEvent.click(choice("negative"));
      await act(() => changeInterfaceLanguage(language));
      await settled();
      backend.answerWrite = () =>
        refusal("ANNOTATION_INVALID", 400, [
          { field: "outputs.1.value.paths.0", code: "unknown_option" },
        ]);
      await userEvent.click(action === "draft" ? saveButton() : submitButton());

      await noticed(sentence, "warning");
      await waitFor(() => {
        expect(marked()).toEqual(["單一標籤"]);
      });
      expect(faults()).toEqual([sentence]);
      expect(currentUrl()).toContain(idOf(1));
      expect(chosen()).toEqual(["negative"]);
      await userEvent.click(choice("positive"));
      expect(marked()).toEqual([]);
    },
  );
});
