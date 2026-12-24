/**
 * Marking inside the turns of a dialogue on the workspace's real route
 * (dialogue-answering 9.2; spec annotation-dialogue 「在單一發言裡圈選」「兩種顯示
 * 只換畫法」「沒有標示的要說有幾個」). How the shared controls select is their own
 * tests' matter, and that the platform takes such an answer is the platform's.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { AnnotationOutputData, PrefillSpanData } from "@/api/generated/label-suite.schemas";
import { dragSelect } from "@/components/answer-controls/answer-controls.test-helper";
import type { OutputType } from "@/features/annotation/annotation-workspace/answering/answer-blocks";
import {
  ENTITY,
  RELATION,
  SEQUENCE,
  SINGLE,
  dialogue,
  input,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import type { WorkspaceBackend } from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";

import {
  answeringBackend,
  card,
  lastSent,
  noticed,
  open,
  press,
  saveButton,
  status,
  submitButton,
  writesOf,
} from "./annotation-workspace-page.answers.test-helper";

const TURNS = ["今天天氣很好", "台北到台北", "", "去台北找王小明"];
const OVERLAPPING = { ...ENTITY, settings: { ...ENTITY.settings, allow_overlapping: true } };

let backend: WorkspaceBackend;

beforeEach(() => {
  backend = answeringBackend();
  backend.outputTypes = [ENTITY];
  backend.prefills = () => [];
  backend.fields = () => [dialogue("talk", TURNS)];
});

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
  window.getSelection()?.removeAllRanges();
});

const blocks = () => within(card()).getAllByTestId("ws-output-block");
const block = (index: number) => {
  const found = blocks()[index];
  if (found === undefined) throw new Error(`no block ${String(index)}`);
  return found;
};
const turn = (number: number, within_ = block(0)) => {
  const found = within(within_).getAllByTestId("dialogue-text")[number - 1];
  if (found === undefined) throw new Error(`no turn ${String(number)}`);
  return found;
};
const drawn = (at = block(0)) =>
  within(at)
    .queryAllByTestId("sequence-span")
    .map((each) => each.textContent);
/** The rows of the marked list, without their button. */
const listed = (at = block(0)) =>
  within(at)
    .queryAllByRole("button", { name: /^(刪除|Delete)$/ })
    .map((each) => each.closest("li")?.textContent.replace(/刪除|Delete/, ""));
const notes = () =>
  screen
    .queryAllByTestId("mark-notes")
    .flatMap((each) => Array.from(each.children, (sentence) => sentence.textContent));
const shows = (name: string, at = block(0)) => within(at).getByRole("button", { name });
const type = (name: string, at = block(0)) =>
  userEvent.click(within(at).getByRole("button", { name }));

const placed = (start: number, end: number, utterance = 1, label = "ORG") => ({
  text: TURNS[utterance - 1]?.slice(start, end) ?? "",
  label,
  start,
  end,
  utterance,
});
const words = (text: string, more: Partial<PrefillSpanData> = {}): PrefillSpanData => ({
  label: "ORG",
  text,
  segment: null,
  utterance: null,
  start: null,
  end: null,
  ...more,
});

/** Stores a draft of the n-th item, as if he had saved it before. */
function store(spans: unknown[], n = 1, outputType = ENTITY.key): void {
  const value = { spans } as AnnotationOutputData["value"];
  backend.stored.set(n, {
    status: "saved",
    savedAt: "2026-12-23T06:05:00.000Z",
    version: 1,
    outputs: [{ outputType, value, bypassed: false, bypassReason: "" }],
  });
}
const prefill = (...value: PrefillSpanData[]) => {
  backend.prefills = () => [{ outputType: ENTITY.key, value: { shape: "spans", value } }];
};
const overlapping = (n: number) => `有 ${String(n)} 個標記與同一發言內的其他標記重疊，未標示`;
const unplaced = (n: number) => `有 ${String(n)} 個標記無法定位到單一發言位置，未標示`;

describe("在發言裡標記", () => {
  it("對話串內的座標: stores the turn and the place in it, and draws it there when it is read back", async () => {
    await open();
    dragSelect(turn(4), 4, 7);
    await type("ORG");
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");

    expect(lastSent(backend)).toEqual({ spans: [placed(4, 7, 4)] });
    await press("下一筆");
    await press("上一筆");
    await screen.findByText("王小明", { selector: "[data-testid=sequence-span]" });
    expect(within(turn(4)).getByTestId("sequence-span")).toHaveTextContent("王小明");
    expect(listed()).toEqual(["ORG王小明(#4: 4, 7)"]);
  });

  it("[04-02-S458] 三元組的三個部分各記所屬發言", async () => {
    backend.outputTypes = [ENTITY, RELATION];
    store([placed(0, 2, 1), placed(4, 7, 4)]);
    await open();
    for (const [number, start, end, step] of [
      [1, 0, 2, "E1/Arg1"],
      [2, 2, 3, "Relation"],
      [4, 4, 7, "E2/Arg2"],
    ] as const) {
      dragSelect(turn(number), start, end);
      await type(step);
    }
    await type("新增");
    await userEvent.click(submitButton());
    await noticed("標記已送出", "success");

    expect(writesOf(backend).at(-1)?.sent?.outputs[1]?.value).toEqual({
      triples: [
        {
          subject: placed(0, 2, 1),
          relation: { text: "到", start: 2, end: 3, utterance: 2 },
          object: placed(4, 7, 4),
        },
      ],
    });
  });

  it("還沒存的內容換筆還在", async () => {
    await open();
    dragSelect(turn(1), 0, 2);
    await type("ORG");
    await press("下一筆");
    await press("上一筆");

    expect(await screen.findByTestId("sequence-span")).toHaveTextContent("今天");
    expect(status()).toBe("尚未儲存的變更");
  });

  it("標了又刪掉不算有變更: what has no place keeps its place in the list", async () => {
    store([placed(0, 2), { label: "ORG", text: "高雄" }, placed(2, 4)]);
    await open();
    const before = status();
    dragSelect(turn(4), 4, 7);
    await type("ORG");
    expect(status()).toBe("尚未儲存的變更");
    const added = within(block(0)).getAllByRole("button", { name: "刪除" }).at(-1);
    if (added === undefined) throw new Error("no row");
    await userEvent.click(added);

    expect(status()).toBe(before);
    expect(listed()).toEqual(["ORG今天(#1: 0, 2)", "ORG高雄", "ORG天氣(#1: 2, 4)"]);
  });

  it("虛構的輸出類型在對話串上: one block for the two, known by what they declare", async () => {
    const marks: OutputType = { ...ENTITY, key: "made_up_marks", name: "虛構標記" };
    const links: OutputType = {
      ...RELATION,
      key: "made_up_links",
      name: "虛構關係",
      entitySource: "made_up_marks",
    };
    backend.outputTypes = [links, marks];
    await open();
    expect(blocks()).toHaveLength(1);
    dragSelect(turn(2), 0, 2);
    await type("ORG");
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");

    expect(writesOf(backend).at(-1)?.sent?.outputs[1]).toMatchObject({
      outputType: "made_up_marks",
      value: { spans: [placed(0, 2, 2)] },
    });
  });
});

describe("兩個顯示按鈕", () => {
  it("[04-02-S127] 純文字模式: draws nothing, and marks and lists as before", async () => {
    store([placed(0, 2)]);
    await open();
    await userEvent.click(shows("純文字"));
    expect(drawn()).toEqual([]);
    expect(listed()).toHaveLength(1);

    dragSelect(turn(4), 4, 7);
    await type("ORG");
    expect(drawn()).toEqual([]);
    expect(listed()).toHaveLength(2);
    await userEvent.click(shows("顯示已標實體"));
    expect(drawn()).toEqual(["今天", "王小明"]);
  });

  it("[04-02-S453] 顯示按鈕一塊一組: each block has its own", async () => {
    backend.outputTypes = [SEQUENCE, ENTITY, RELATION];
    const spans = [placed(0, 2)];
    backend.stored.set(1, {
      status: "saved",
      savedAt: "2026-12-23T06:05:00.000Z",
      version: 1,
      outputs: [SEQUENCE.key, ENTITY.key].map((outputType) => ({
        outputType,
        value: { spans },
        bypassed: false,
        bypassReason: "",
      })),
    });
    await open();
    await userEvent.click(shows("純文字", block(0)));

    expect(drawn(block(0))).toEqual([]);
    expect(drawn(block(1))).toEqual(["今天"]);
  });

  it("[04-02-S453] 顯示按鈕一塊一組: a block that is not marked has none", async () => {
    backend.outputTypes = [SEQUENCE, SINGLE];
    await open();

    expect(screen.getAllByRole("button", { name: "純文字" })).toHaveLength(1);
    expect(within(block(1)).queryByRole("button", { name: "純文字" })).toBeNull();
    expect(screen.queryByTestId("ws-question-card")).toBeNull();
  });

  it("[04-02-S455] 切換顯示不算作答", async () => {
    store([placed(0, 2)]);
    await open();
    const before = status();
    await userEvent.click(shows("純文字"));

    expect(status()).toBe(before);
    expect(before).toMatch(/^上次儲存於/);
  });

  it("[04-02-S456] 換筆回到顯示已標實體", async () => {
    store([placed(0, 2)], 1);
    store([placed(2, 4)], 2);
    await open();
    await userEvent.click(shows("純文字"));
    await press("下一筆");
    await screen.findByText("天氣", { selector: "[data-testid=sequence-span]" });

    expect(shows("顯示已標實體")).toHaveAttribute("aria-pressed", "true");
    expect(drawn()).toEqual(["天氣"]);
  });

  it.each([
    ["zh-TW", "對話串的顯示方式"],
    ["en", "How the dialogue is shown"],
  ] as const)("[04-02-S465] 顯示按鈕那一組有名稱 (%s)", async (language, name) => {
    await changeInterfaceLanguage(language);
    backend.outputTypes = [SEQUENCE];
    await open();

    expect(within(screen.getByRole("group", { name })).getAllByRole("button")).toHaveLength(2);
    expect(screen.queryByText(name)).toBeNull();
  });
});

describe("沒有標示的說有幾個", () => {
  it.each([
    ["three times", ["台北、台北、台北"]],
    ["nowhere", ["今天"]],
  ])("[04-02-S128] 定位不到就不猜: words that are there %s", async (_name, turns) => {
    backend.fields = () => [dialogue("talk", turns)];
    prefill(words("台北"));
    await open();

    expect(drawn()).toEqual([]);
    expect(notes()).toEqual([unplaced(1)]);
    expect(listed()).toEqual(["ORG台北"]);
  });

  it("定位不到的實體照樣送出: untouched, with the turn it names", async () => {
    prefill(words("台北", { utterance: 2 }), words("高雄"));
    await open();
    await userEvent.click(submitButton());
    await noticed("標記已送出", "success");

    expect(lastSent(backend)).toEqual({
      spans: [
        { label: "ORG", text: "台北", utterance: 2 },
        { label: "ORG", text: "高雄" },
      ],
    });
  });

  it("[04-02-S441] 定位不到的實體可以刪", async () => {
    prefill(words("台北"));
    await open();
    expect(notes()).toEqual([unplaced(1)]);
    await type("刪除");

    expect(listed()).toEqual([]);
    expect(notes()).toEqual([]);
  });

  it("[04-02-S461] 定位不到的相同實體算一個", async () => {
    prefill(words("台北"), words("台北"));
    await open();

    expect(listed()).toEqual(["ORG台北"]);
    expect(notes()).toEqual([unplaced(1)]);
  });

  it("[04-02-S129] 重疊實體顯示數量: the later one is not drawn, and stays as it is", async () => {
    backend.outputTypes = [OVERLAPPING];
    const spans = [placed(0, 4), placed(2, 6)];
    store(spans);
    await open();
    expect(drawn()).toEqual(["今天天氣"]);
    expect(notes()).toEqual([overlapping(1)]);
    await userEvent.click(saveButton());
    await noticed("已儲存", "success");

    expect(lastSent(backend)).toEqual({ spans });
  });

  it.each([
    [[placed(3, 5), placed(1, 4)], ["天天氣"]],
    [[placed(1, 3), placed(1, 5)], ["天天"]],
    [
      [placed(0, 2), placed(1, 4), placed(3, 6)],
      ["今天", "氣很好"],
    ],
  ])("[04-02-S449] 重疊時畫哪一個 (%#)", async (spans, shown) => {
    backend.outputTypes = [OVERLAPPING];
    store(spans);
    await open();

    expect(drawn()).toEqual(shown);
    expect(notes()).toEqual([overlapping(1)]);
    expect(listed()).toHaveLength(spans.length);
  });

  it("[04-02-S450] 擋住的實體刪除後就畫出來", async () => {
    backend.outputTypes = [OVERLAPPING];
    store([placed(1, 4), placed(3, 5)]);
    await open();
    const [first] = within(block(0)).getAllByRole("button", { name: "刪除" });
    if (first === undefined) throw new Error("no row");
    await userEvent.click(first);

    expect(drawn()).toEqual(["氣很"]);
    expect(notes()).toEqual([]);
  });

  it.each([
    ["zh-TW", [overlapping(2), unplaced(1)], "純文字"],
    [
      "en",
      [
        "2 mark(s) overlap another mark in the same turn and are not shown",
        "1 mark(s) could not be located to a single turn position and are not shown",
      ],
      "Plain text",
    ],
  ] as const)("兩種數量分開寫 (%s)", async (language, sentences, plain) => {
    await changeInterfaceLanguage(language);
    backend.outputTypes = [OVERLAPPING, RELATION];
    store([{ label: "ORG", text: "高雄" }, placed(0, 4), placed(1, 5), placed(2, 6)]);
    await open();
    expect(notes()).toEqual(sentences);
    await userEvent.click(shows(plain));

    expect(notes()).toEqual(sentences);
  });
});

describe("一段文字的那一筆", () => {
  it("一段文字的那一筆也說有幾個: and draws all that overlap", async () => {
    backend.outputTypes = [OVERLAPPING];
    backend.fields = () => [input("talk", "台北到台北找人")];
    const at = (start: number, end: number) => words("", { text: null, start, end });
    prefill(words("台北"), at(2, 5), at(4, 7));
    await open();

    expect(notes()).toEqual([unplaced(1)]);
    expect(listed()).toEqual(["ORG台北", "ORG到台北(2, 5)", "ORG北找人(4, 7)"]);
    expect(drawn().join("")).toBe("到台北找人");
    expect(screen.queryByRole("button", { name: "純文字" })).toBeNull();
  });
});
