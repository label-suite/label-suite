/**
 * An answer that can only be looked at (annotation-submission 8.6; spec 04-02
 * §儲存草稿與提交 第 14 條, §作答被鎖住的兩種情況 第 14 條; ui-design §只能看的作答):
 * he sees what he submitted, can read and copy it, and nothing he does changes
 * it. That each control has such a look is tested with the controls.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import type { AnnotationOutputData } from "@/api/generated/label-suite.schemas";
import {
  EIGHT,
  FREE_TEXT,
  SINGLE,
  input,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  idOf,
  refusal,
  type WorkspaceBackend,
} from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { getWorkspaceTabsSnapshot } from "@/features/app-shell";
import { changeInterfaceLanguage } from "@/lib/i18n";

import { DASHBOARD_PATH, currentQuery, currentRouter } from "./annotation-list-page.test-helper";
import {
  answeringBackend,
  card,
  choice,
  noticed,
  notice,
  open,
  press,
  row,
  saveButton,
  savedAt,
  settled,
  status,
  submitButton,
  textBox,
  withText,
  writesOf,
} from "./annotation-workspace-page.answers.test-helper";

const SUBMITTED_AT = "2026-12-22T02:00:00.000Z";
const NOT_STORED = "剛才的內容沒有存入。";
const N3 = "這一回合已經結束，不能再修改或送出。";
const N11 = {
  "zh-TW": "你在這個任務也負責審核或管理，這一筆送出之後就不能再改。",
  en: "You also review or manage this task, so you can't change this item after you submit it.",
};
const N12 = {
  "zh-TW":
    "這一筆已經送出，不能再改，因為你在這個任務看得到或看過其他人的答案。有錯會在審核時修正。",
  en: "This item has been submitted and can't be changed, because you can see, or have seen, other people's answers in this task. Any mistake is corrected in review.",
};
const LANGUAGES = ["zh-TW", "en"] as const;

let backend: WorkspaceBackend;

beforeEach(() => {
  backend = answeringBackend();
  withText(backend);
});

const note = () => screen.queryByTestId("ws-action-note")?.textContent ?? null;
const isMarked = () =>
  getWorkspaceTabsSnapshot().state.tabs.find(
    ({ display }) => display.kind === "annotationWorkspace",
  )?.unsaved;
const output = (
  outputType: string,
  value: AnnotationOutputData["value"],
  bypassReason = "",
): AnnotationOutputData => ({
  outputType,
  value,
  bypassed: bypassReason !== "",
  bypassReason,
});

/** The first item was submitted with 「negative」 and a text. */
function submitted(): void {
  backend.submitted.add(1);
  backend.stored.set(1, {
    status: "submitted",
    savedAt: SUBMITTED_AT,
    version: 1,
    outputs: [
      output(SINGLE.key, { paths: [["negative"]] }),
      output(FREE_TEXT.key, { text: "CANARY-先前送出的" }),
    ],
  });
}

/** Everything that would change the answer is tried; the answer is what it was. */
async function expectReadOnly(): Promise<void> {
  const sent = writesOf(backend).length;
  expect(within(card()).queryAllByRole("button")).toEqual([]);
  expect(textBox()).toHaveAttribute("readonly");
  expect(card().querySelector("[inert]")).toBeNull();
  const before = card().textContent;
  await userEvent.click(within(card()).getByText("positive"));
  await userEvent.type(textBox(), "x");
  for (const button of [saveButton(), submitButton()]) {
    expect(button).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button);
  }
  await userEvent.keyboard("{Control>}s{/Control}{Control>}{Enter}{/Control}");
  await settled();
  expect(card().textContent).toBe(before);
  expect(writesOf(backend)).toHaveLength(sent);
}

describe("也負責審核或管理的人", () => {
  it.each(LANGUAGES)(
    "還沒送出 (%s): is told before, without a dialog, and works as ever",
    async (language) => {
      backend.changeable = false;
      await open();
      await act(() => changeInterfaceLanguage(language));
      await settled();

      expect(note()).toBe(N11[language]);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(submitButton()).toHaveAccessibleDescription(N11[language]);
      await userEvent.click(choice("negative"));
      await userEvent.click(saveButton());
      await noticed(language === "en" ? "Saved" : "已儲存", "success");
      expect(note()).toBe(N11[language]);
    },
  );

  it.each(LANGUAGES)(
    "已送出 (%s): sees his answer, and why he cannot change it",
    async (language) => {
      submitted();
      backend.changeable = false;
      await open();
      await act(() => changeInterfaceLanguage(language));
      await settled();

      expect(note()).toBe(N12[language]);
      // Who hears the page is told by the button he comes to.
      expect(submitButton()).toHaveAccessibleDescription(N12[language]);
      expect(saveButton()).toHaveAccessibleDescription(
        expect.stringContaining(N12[language]) as string,
      );
      const chosen = within(card()).getByText("negative").closest("li, span, div");
      expect(chosen?.parentElement).toHaveTextContent(language === "en" ? "Selected" : "已選取");
      expect(textBox()).toHaveValue("CANARY-先前送出的");
      expect(isMarked()).toBe(false);
      if (language === "zh-TW") {
        expect(status()).toBe(savedAt(SUBMITTED_AT));
        await expectReadOnly();
      }
    },
  );

  it("goes on to the next one after his own submission, and finds it closed when he comes back", async () => {
    backend.changeable = false;
    await open();
    await userEvent.type(textBox(), "好");
    await userEvent.click(submitButton());
    await noticed("標記已送出", "success");
    await screen.findByText("CANARY-題目 2");
    expect(note()).toBe(N11["zh-TW"]);
    await press("上一筆");
    await screen.findByText("CANARY-題目 1");

    expect(note()).toBe(N12["zh-TW"]);
    await expectReadOnly();
  });
});

describe("改到一半時加上角色", () => {
  /** He has changed the submitted item and another one when the role is added. */
  async function changed(): Promise<void> {
    submitted();
    await open(2);
    await userEvent.type(textBox(), "別筆");
    await userEvent.click(row(1));
    await screen.findByText("CANARY-題目 1");
    await settled();
    await userEvent.click(choice("positive"));
    expect(status()).toBe("尚未儲存的變更");
    backend.changeable = false;
  }

  /** What was submitted before is there, to be looked at; the other item still has its change. */
  async function expectGivenUp(): Promise<void> {
    await noticed(NOT_STORED, "warning");
    await waitFor(() => {
      expect(note()).toBe(N12["zh-TW"]);
    });
    expect(currentQuery().get("sample_id")).toBe(idOf(1));
    expect(textBox()).toHaveValue("CANARY-先前送出的");
    expect(within(card()).getByText("negative").parentElement).toHaveTextContent("已選取");
    expect(status()).toBe(savedAt(SUBMITTED_AT));
    await expectReadOnly();
    expect(isMarked()).toBe(true);
    await userEvent.click(row(2));
    await screen.findByText("CANARY-題目 2");
    expect(textBox()).toHaveValue("別筆");
    await userEvent.click(choice("negative"));
    await userEvent.click(saveButton());
    await waitFor(() => {
      expect(isMarked()).toBe(false);
    });
  }

  it("按送出: the platform refuses, and the focus stays on the button", async () => {
    await changed();
    await userEvent.click(submitButton());
    await waitFor(() => {
      expect(note()).toBe(N12["zh-TW"]);
    });
    expect(submitButton()).toHaveFocus();

    await expectGivenUp();
  });

  it("切走再切回: is told as the item is read again, before he presses anything", async () => {
    await changed();
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await waitFor(() => {
      expect(screen.queryByTestId("ws-root")).toBeNull();
    });
    await userEvent.click(await screen.findByRole("tab", { name: /CANARY-任務甲/ }));
    await screen.findByText("CANARY-題目 1");

    await expectGivenUp();
  });

  it("says nothing when he had changed nothing", async () => {
    submitted();
    await open(1);
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    backend.changeable = false;
    await press("上一筆");
    await screen.findByText("CANARY-題目 1");
    await waitFor(() => {
      expect(note()).toBe(N12["zh-TW"]);
    });

    expect(notice()).toBeNull();
  });
});

describe("回合已經結束", () => {
  it("the round ends while he types: his words stay, to be read and copied, and nothing can be sent", async () => {
    await open();
    await userEvent.type(textBox(), "CANARY-打到一半");
    backend.answerWrite = () => refusal("ANNOTATION_ROUND_CLOSED", 409);
    await userEvent.click(saveButton());
    await waitFor(() => {
      expect(note()).toBe(N3);
    });

    expect(textBox()).toHaveValue("CANARY-打到一半");
    expect(status()).toBe("尚未儲存的變更");
    expect(isMarked()).toBe(true);
    await expectReadOnly();
  });
});

describe("八種控制項都只能看", () => {
  it("has nothing in the card that could be pressed, with a bypassed one and its reason among them", async () => {
    const text = "台積電董事長魏哲家";
    backend.outputTypes = [...EIGHT];
    backend.fields = () => [input("text", text)];
    const org = { label: "ORG", text: "台積電", start: 0, end: 3 };
    const values: Record<string, AnnotationOutputData["value"]> = {
      sequence_tagging: { spans: [org] },
      entity_recognition: { spans: [org] },
      relation_identification: {
        triples: [{ subject: org, relation: { text: "董事長" }, object: { text: "魏哲家" } }],
      },
      multi_label: { paths: [["emotion", "joy"]] },
      single_dimension: { scores: [{ dimension: "score", value: 4 }] },
      multi_dimension: {
        scores: [
          { dimension: "流暢度", value: 2 },
          { dimension: "忠實度", value: 5 },
        ],
      },
      free_text: { text: "很好" },
    };
    backend.changeable = false;
    backend.submitted.add(1);
    backend.stored.set(1, {
      status: "submitted",
      savedAt: SUBMITTED_AT,
      version: 1,
      outputs: EIGHT.map(({ key }) =>
        key === "single_label"
          ? output(key, null, "CANARY-看不出來")
          : output(key, values[key] ?? null),
      ),
    });
    await open();

    expect(within(card()).queryAllByRole("button")).toEqual([]);
    expect(card().querySelector("[inert]")).toBeNull();
    const reason = within(card()).getByRole("textbox", { name: "無法判定的理由" });
    expect(reason).toHaveValue("CANARY-看不出來");
    expect(reason).toHaveAttribute("readonly");
    expect(within(card()).getAllByText(/無法判定 \(Bypass\)/)).toHaveLength(1);
    expect(screen.getAllByTestId("relation-triple-row")).toHaveLength(1);
    for (const box of within(card()).getAllByRole("spinbutton"))
      expect(box).toHaveAttribute("readonly");
  });
});
