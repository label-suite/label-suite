/**
 * What is said about the marks of a dialogue that were not brought in or keep
 * the answer from being submitted, on the workspace's real route
 * (dialogue-answering 9.4; spec annotation-prefill 「位置不合法或相交的預填不帶入」,
 * annotation-submission). MSW only drives the screen.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { PrefillSpanData, SpansPrefill } from "@/api/generated/label-suite.schemas";
import { dragSelect } from "@/components/answer-controls/answer-controls.test-helper";
import {
  ENTITY,
  RELATION,
  SEQUENCE,
  dialogue,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  refusal,
  type WorkspaceBackend,
} from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";

import {
  answeringBackend,
  card,
  lastSent,
  noticed,
  open,
  settled,
  submitButton,
  writesOf,
} from "./annotation-workspace-page.answers.test-helper";

const LANGUAGES = ["zh-TW", "en"] as const;

let backend: WorkspaceBackend;

beforeEach(() => {
  backend = answeringBackend();
  backend.outputTypes = [SEQUENCE];
  backend.prefills = () => [];
  backend.fields = () => [
    dialogue("talk", ["今天天氣很好", "一二三四五六七八九十甲乙丙丁戊己庚辛壬癸", "好"]),
  ];
});

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
  window.getSelection()?.removeAllRanges();
});

const at = (start: number, end: number, utterance: number | null): PrefillSpanData => ({
  label: "ORG",
  text: null,
  segment: null,
  utterance,
  start,
  end,
});
const spans = (...value: PrefillSpanData[]): SpansPrefill => ({ shape: "spans", value });
const left = () =>
  within(card())
    .queryAllByTestId("sequence-span-prefill-error")
    .map((each) => each.textContent);
const faults = () => screen.queryAllByTestId("ws-output-error").map((each) => each.textContent);

/** Stores a draft with one mark, as if he had saved it before. */
function store(utterance: number, start: number, end: number): void {
  const entities = [{ name: "人名", color: "#6366f1" }];
  backend.outputTypes = [{ ...SEQUENCE, settings: { ...SEQUENCE.settings, entities } }];
  backend.stored.set(1, {
    status: "saved",
    savedAt: "2026-12-23T06:05:00.000Z",
    version: 1,
    outputs: [
      {
        outputType: SEQUENCE.key,
        value: { spans: [{ label: "人名", text: "好的", start, end, utterance }] },
        bypassed: false,
        bypassReason: "",
      },
    ],
  });
}

describe("沒帶入的預標記", () => {
  const sentences = {
    "zh-TW": [
      "「#2」的預標記（18–25）超出原始文本範圍，未帶入",
      "預標記 offset (3, 5) 沒有記是哪一則發言，已略過該筆。",
    ],
    en: [
      'Pre-annotation (18–25) in "#2" falls outside the text and was not loaded.',
      "Pre-annotation offset (3, 5) does not say which turn it belongs to and was skipped.",
    ],
  };

  it.each(LANGUAGES)(
    "[04-02-S443] 對話串的序列標註由輸出欄位預填 (%s): and what is left out does not hold it back",
    async (language) => {
      await changeInterfaceLanguage(language);
      const value = spans(at(0, 2, 2), at(18, 25, 2), at(3, 5, null));
      backend.prefills = () => [{ outputType: SEQUENCE.key, value }];
      await open();

      expect(left()).toEqual(sentences[language]);
      const turn = within(card()).getAllByTestId("dialogue-text")[1];
      expect(turn && within(turn).getByTestId("sequence-span")).toHaveTextContent("一二");
      expect(within(card()).getAllByTestId("sequence-span")).toHaveLength(1);
      await userEvent.click(submitButton());
      await waitFor(() => {
        expect(writesOf(backend).at(-1)?.part).toBe("submission");
      });
      expect(lastSent(backend)).toEqual({
        spans: [{ label: "ORG", text: "一二", start: 0, end: 2, utterance: 2 }],
      });
    },
  );

  const missingTurn = {
    "zh-TW": (place: string) => `預標記 offset (${place}) 沒有記是哪一則發言，已略過該筆。`,
    en: (place: string) =>
      `Pre-annotation offset (${place}) does not say which turn it belongs to and was skipped.`,
  };

  it.each(LANGUAGES)(
    "[04-02-S444] 對話串的實體有起訖沒有所屬發言時不帶入 (%s): and nothing is looked for by its words",
    async (language) => {
      await changeInterfaceLanguage(language);
      const part = (text: string) => ({ text, position: null, utterance: null });
      const object = { ...part("今天"), position: { segment: null, start: 1, end: 3 } };
      backend.outputTypes = [ENTITY, RELATION];
      backend.prefills = () => [
        { outputType: ENTITY.key, value: spans({ ...at(0, 2, null), label: "ORG" }) },
        {
          outputType: RELATION.key,
          value: {
            shape: "triples",
            value: [
              {
                first: part("CANARY-甲"),
                relation: part("CANARY-乙"),
                second: object,
                relationType: null,
              },
            ],
          },
        },
      ];
      await open();

      expect(left()).toEqual([missingTurn[language]("0, 2"), missingTurn[language]("1, 3")]);
      expect(within(card()).queryAllByTestId("sequence-span")).toEqual([]);
      expect(within(card()).queryAllByTestId("relation-triple-row")).toEqual([]);
      expect(card()).not.toHaveTextContent("CANARY-");
    },
  );
});

describe("送出被擋", () => {
  async function heldBack(sentence: string): Promise<void> {
    await open();
    await userEvent.click(submitButton());
    await settled();
    expect(writesOf(backend)).toEqual([]);
    expect(faults()).toEqual([sentence]);
    await noticed(sentence, "warning");
  }

  it.each([
    ["zh-TW", "第 1 筆〈人名〉的位置超出〈#3〉的文字範圍，請刪除後重標"],
    ["en", "Item 1 “人名” falls outside the text of “#3”. Delete it and mark it again."],
  ] as const)("[04-02-S445] 對話串的範圍超出那一則時擋下提交 (%s)", async (language, sentence) => {
    await changeInterfaceLanguage(language);
    store(3, 0, 2);
    await heldBack(sentence);
  });

  it.each([
    ["zh-TW", "第 1 筆〈人名〉記的發言不存在，請刪除後重標"],
    ["en", "Item 1 “人名” refers to a turn that does not exist. Delete it and mark it again."],
  ] as const)("[04-02-S462] 對話串記的發言不存在時擋下提交 (%s)", async (language, sentence) => {
    await changeInterfaceLanguage(language);
    store(9, 0, 2);
    await heldBack(sentence);
    expect(within(card()).getByTestId("mark-notes")).toBeVisible();
    // Its turn is not there to be read from, so the row has the words that were stored.
    const remove = within(card()).getByRole("button", { name: /^(刪除|Del)$/ });
    expect(remove.closest("li")).toHaveTextContent("好的");
    await userEvent.click(remove);
    expect(screen.getByTestId("ws-answer-status")).toHaveTextContent("好的");
  });
});

describe("平台自己擋下的", () => {
  it.each([
    [
      "not_markable",
      "outputs.0",
      "還沒設定對話串欄位，不能在這裡標記。請勾選「無法判定 (Bypass)」並在理由寫明，再回報專案負責人。",
    ],
    ["segment_missing", "outputs.0.value.spans.0", "第 1 筆〈ORG〉記的發言不存在，請刪除後重標"],
    [
      "out_of_text",
      "outputs.0.value.spans.0",
      "第 1 筆〈ORG〉的位置超出〈#1〉的文字範圍，請刪除後重標",
    ],
  ])("words %s though the page found nothing", async (code, field, sentence) => {
    await open();
    const [turn] = within(card()).getAllByTestId("dialogue-text");
    if (turn === undefined) throw new Error("no turn");
    dragSelect(turn, 0, 2);
    await userEvent.click(within(card()).getByRole("button", { name: "ORG" }));
    backend.answerWrite = () => refusal("ANNOTATION_INVALID", 400, [{ field, code }]);
    await userEvent.click(submitButton());

    await waitFor(() => {
      expect(faults()).toEqual([sentence]);
    });
  });
});
