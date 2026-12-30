/**
 * An answer of his own (final-exceptions 7.4; spec 04-02 §最終例外池 第 11、12 條,
 * §仲裁版面 第 22 條): the controls of an annotator, empty, what they may connect,
 * and what is told before he confirms.
 */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type {
  AnnotationWorkspaceOutputTypeData,
  ReviewedOutputData,
} from "@/api/generated/label-suite.schemas";
import { dragSelect } from "@/components/answer-controls/answer-controls.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";

import {
  EIGHT,
  ENTITY,
  FREE_TEXT,
  MULTI,
  RELATION,
  SCORE,
  SCORES,
  SEQUENCE,
  SINGLE,
  input,
  rules,
} from "../answering/answering-fixtures.test-helper";
import {
  TEXT,
  UNDECIDABLE,
  UNDECIDED_ENTITIES,
  dispute,
  entity,
  relationTo,
  sideWith,
} from "../review/arbitration/arbitration-fixtures.test-helper";
import { reviewed } from "../review/review-unit-data.test-helper";
import {
  exceptionBackend,
  exceptionIdOf,
  exceptionUnit,
  left,
  type ExceptionBackend,
  type FixtureDispute,
} from "./exception-fixtures.test-helper";
import {
  action,
  confirm,
  drawException,
  dropAll,
  keyOf,
  open,
  readFrom,
  summary,
} from "./exception-harness.test-helper";
import { getException } from "./unsaved-exceptions";

const LANGUAGES = ["zh-TW", "en"] as const;
const WORDS = {
  "zh-TW": {
    replaces: "這個答案會取代「實體辨識」的整份答案，並一併收尾同一個審核單位的另外 2 項：",
    settled: "已經定案的 1 項也會被取代：",
    refused: "這個單位的「實體辨識」已經有項目排除於資料集，不能再用自訂答案取代整份答案。",
    noneYet: "還沒有定案的實體可以連。請先處置實體辨識的項目，或勾選「無法判定 (Bypass)」。",
    none: "這筆資料沒有可以連的實體，請勾選「無法判定 (Bypass)」。",
    bypass: "無法判定 (Bypass)",
    leaves: "用到的實體不在最終答案裡，一起不列入",
    empty: "關係識別的最終答案會是空的。",
    value: "定稿值：",
    nothing: "（無）",
    add: "新增",
  },
  en: {
    replaces:
      "This answer replaces the whole 實體辨識 answer and also settles 2 other items of this review unit: ",
    settled: "1 item already settled will also be replaced: ",
    refused:
      "An item of this 實體辨識 answer is already excluded from the dataset, so a custom answer cannot replace the whole answer.",
    noneYet:
      "There are no settled entities to connect yet. Handle the 實體辨識 items first, or tick “Unable to determine (Bypass)”.",
    none: 'This item has no entities to connect. Select "Unable to determine (Bypass)".',
    bypass: "Unable to determine (Bypass)",
    leaves: "left out because an entity it uses is not in the final answer",
    empty: "The final answer for 關係識別 will be empty.",
    value: "Final value: ",
    nothing: "(none)",
    add: "Add",
  },
} as const;

const custom = () => screen.getByTestId("ws-exception-pool-custom-answer");
const inCustom = () => within(custom());
const triples = () => inCustom().queryAllByTestId("relation-triple-row");
const HAS: Partial<Record<string, ReviewedOutputData["value"]>> = {
  [SINGLE.key]: { paths: [["negative"]] },
  [MULTI.key]: { paths: [["surprise"]] },
  [SCORE.key]: { scores: [{ dimension: "score", value: 4 }] },
  [SCORES.key]: {
    scores: [
      { dimension: "流暢度", value: 4 },
      { dimension: "忠實度", value: 2 },
    ],
  },
  [SEQUENCE.key]: { spans: [entity("心房", "PER")] },
  [ENTITY.key]: { spans: [entity("心房", "PER")] },
  [FREE_TEXT.key]: { text: "CANARY-標記員寫的" },
};

/** One output type, whose whole answer both have and the arbiter took neither of. */
function wholeOf(output: AnnotationWorkspaceOutputTypeData, value: ReviewedOutputData["value"]) {
  const backend = exceptionBackend([
    exceptionUnit({
      n: 1,
      answer: [reviewed(output, value, { answerMark: null })],
      disputes: [{ ...dispute(output, sideWith(value), UNDECIDABLE), isWhole: true }],
    }),
  ]);
  backend.outputTypes = [output];
  return backend;
}

const FOUR = ["左心耳", "左心房", "心房", "淤滯"];
/** The whole of the relations, left to him. */
const relations = (): FixtureDispute => ({
  ...dispute(
    RELATION,
    sideWith({ triples: [relationTo("左心房"), relationTo("淤滯", "產生")] }),
    UNDECIDABLE,
  ),
  isWhole: true,
});
/** Relations beside these entities in dispute, of four the annotator marked. */
function withEntities(disputes: FixtureDispute[]): ExceptionBackend {
  const backend = exceptionBackend([
    exceptionUnit({
      n: 1,
      answer: [
        reviewed(ENTITY, { spans: FOUR.map((text) => entity(text)) }, { answerMark: null }),
        reviewed(
          RELATION,
          { triples: [relationTo("左心房"), relationTo("淤滯", "產生")] },
          { answerMark: null },
        ),
      ],
      disputes: [...disputes, relations()],
    }),
  ]);
  backend.outputTypes = [ENTITY, RELATION];
  return backend;
}

/** Selects words in the text of the control. */
function mark(text: string): void {
  const paragraph = custom().querySelector<HTMLElement>("[data-testid=preview-segment] p, p");
  const place = [...custom().querySelectorAll<HTMLElement>("p, div")].find(
    (each) => each.textContent === TEXT && each.children.length !== 1,
  );
  const at = TEXT.indexOf(text);
  dragSelect(place ?? paragraph ?? custom(), at, at + text.length);
}
/** Draws a relation between two marks. */
async function relate(e1: string, rel: string, e2: string, add = "新增"): Promise<void> {
  for (const [text, step] of [
    [e1, "E1/Arg1"],
    [rel, "Relation"],
    [e2, "E2/Arg2"],
  ] as const) {
    mark(text);
    await userEvent.click(inCustom().getByRole("button", { name: step }));
  }
  await userEvent.click(inCustom().getByRole("button", { name: add }));
}

afterEach(async () => {
  dropAll();
  await changeInterfaceLanguage("zh-TW");
});

describe.each(LANGUAGES)("%s", (language) => {
  const words = WORDS[language];
  beforeEach(() => changeInterfaceLanguage(language));

  it("[04-02-S257] 自訂答案只在正式標記", async () => {
    await drawException(exceptionBackend(), { runType: "dry_run" });

    expect(
      within(screen.getByTestId("ws-exception-pool")).queryByTestId(
        "ws-exception-pool-action-custom_answer",
      ),
    ).toBeNull();
    for (const name of ["annotator", "reviewer", "exclude"] as const)
      expect(action(name)).toBeVisible();
    expect(screen.queryByTestId("ws-exception-pool-custom-blocked")).toBeNull();
  });

  it("[04-02-S361] 確認前看得到會一併收尾的項目", async () => {
    const backend = withEntities([
      left("左心耳"),
      left("左心房"),
      left("心房"),
      { ...left("淤滯"), taken: "annotator" },
    ]);
    await drawException(backend);
    await userEvent.click(action("custom"));

    const lines = [...summary().querySelectorAll("p")].map(({ textContent }) => textContent);
    const replaced = lines.find((line) => line.startsWith(words.replaces)) ?? "";
    expect(replaced).toMatch(/左心房.*心房/);
    expect(replaced).not.toMatch(/左心耳|淤滯|關係識別/);
    const settled = lines.find((line) => line.startsWith(words.settled)) ?? "";
    expect(settled).toContain("淤滯");
    expect(settled).not.toContain("左心房");
    expect(backend.sent()).toEqual([]);
  });

  it("[04-02-S370] 已有一項排除時不提供自訂答案", async () => {
    const backend = withEntities([left("左心耳"), left("心房")]);
    backend.resolveElsewhere(1, 1, { action: "exclude" });
    await drawException(backend, { exceptionId: exceptionIdOf(1, 2) });

    expect(screen.queryByTestId("ws-exception-pool-action-custom_answer")).toBeNull();
    expect(screen.getByTestId("ws-exception-pool-custom-blocked")).toHaveTextContent(words.refused);
    for (const name of ["annotator", "reviewer", "exclude"] as const) {
      await userEvent.click(action(name));
      expect(action(name)).toHaveAttribute("aria-pressed", "true");
    }
  });

  describe("[04-02-S490] 沒有定案的實體可以連時先處置實體", () => {
    const tick = () => inCustom().getByRole("button", { name: words.bypass });
    const [whole] = UNDECIDED_ENTITIES.items;
    if (whole === undefined) throw new Error("one item");

    it("(1) every entity is still left", async () => {
      await drawException(withEntities([whole]), { exceptionId: exceptionIdOf(1, 2) });
      await userEvent.click(action("custom"));

      expect(inCustom().getByText(words.noneYet)).toBeVisible();
      expect(inCustom().queryByText(words.none)).toBeNull();
      expect(inCustom().queryByRole("button", { name: "E1/Arg1" })).toBeNull();
      await userEvent.click(tick());
      expect(tick()).toHaveAttribute("aria-pressed", "true");
      expect(summary()).toHaveTextContent(words.bypass);
    });

    it("(2) the entities could not be determined", async () => {
      const backend = withEntities([whole]);
      backend.resolveElsewhere(1, 1, { action: "reviewer" });
      await drawException(backend, { exceptionId: exceptionIdOf(1, 2) });
      await userEvent.click(action("custom"));

      expect(inCustom().getByText(words.none)).toBeVisible();
      expect(inCustom().queryByText(words.noneYet)).toBeNull();
      await userEvent.click(tick());
      expect(tick()).toHaveAttribute("aria-pressed", "true");
    });

    it("(3) a task of relations alone, and the item has no entities", async () => {
      const backend = wholeOf(RELATION, { triples: [relationTo("左心房")] });
      await drawException(backend);
      await userEvent.click(action("custom"));

      expect(inCustom().getByText(words.none)).toBeVisible();
      await userEvent.click(tick());
      expect(tick()).toHaveAttribute("aria-pressed", "true");
    });
  });

  it("a relation that leaves says so in its own row, and is not in the final value", async () => {
    const backend = withEntities([{ ...left("心房"), taken: "annotator" }]);
    const id = exceptionIdOf(1, 2);
    await drawException(backend, { exceptionId: id });
    await userEvent.click(action("custom"));
    await relate("左心耳", "位於", "左心房", words.add);
    await relate("左心耳", "產生", "淤滯", words.add);
    expect(triples()).toHaveLength(2);
    // Another window takes one entity, and then the other, out of the entities.
    const own = (texts: string[]) => ({
      action: "custom" as const,
      customAnswer: { value: { spans: texts.map((text) => entity(text)) }, bypassed: false },
    });
    backend.units[0]?.disputes.splice(0, 1, left("心房"));
    backend.resolveElsewhere(1, 1, own(["左心耳", "淤滯"]));
    open(backend, await readFrom(backend, id));

    expect(triples().map((row) => row.textContent.includes(words.leaves))).toEqual([true, false]);
    expect(screen.queryByTestId("ws-relations-leaving")).toBeNull();
    const value = () => summary().textContent.split(words.value)[1] ?? "";
    expect(value()).toContain("產生");
    expect(value()).not.toContain("位於");
    expect(screen.queryByText(words.empty)).toBeNull();
    expect(confirm()).not.toHaveAttribute("aria-disabled", "true");

    backend.unit(1).batches.length = 0;
    backend.resolveElsewhere(1, 1, own(["心房"]));
    open(backend, await readFrom(backend, id));
    expect(triples().map((row) => row.textContent.includes(words.leaves))).toEqual([true, true]);
    expect(value()).toMatch(new RegExp(`^${words.nothing.replace(/[()]/g, "\\$&")}`));
    expect(screen.getByText(words.empty)).toBeVisible();
    expect(confirm()).not.toHaveAttribute("aria-disabled", "true");
  });
});

describe("[04-02-S258] 自訂答案用原本的作答控件", () => {
  it("分類: only the labels of the settings can be chosen, and what he chose is the final value", async () => {
    await drawException(wholeOf(SINGLE, HAS[SINGLE.key] ?? null));
    await userEvent.click(action("custom"));
    const labels = inCustom()
      .getAllByRole("button")
      .map(({ textContent }) => textContent);
    expect(labels).toEqual(["positive", "negative", "無法判定 (Bypass)"]);
    expect(summary()).not.toHaveTextContent("定稿值");
    await userEvent.click(inCustom().getByRole("button", { name: "positive" }));

    expect(summary()).toHaveTextContent("已選擇：自訂答案，定稿值：positive");
  });

  it.each(
    EIGHT.filter(({ key }) => key !== RELATION.key).map((output) => [output.name, output] as const),
  )("%s can be filled in and begins empty", async (_name, output) => {
    const backend = wholeOf(output, HAS[output.key] ?? null);
    await drawException(backend);
    await userEvent.click(action("custom"));
    expect(custom()).not.toHaveTextContent("CANARY-標記員寫的");
    expect(inCustom().queryAllByRole("button", { pressed: true })).toEqual([]);
    expect(summary()).not.toHaveTextContent("定稿值");

    if (output.key === SINGLE.key)
      await userEvent.click(inCustom().getByRole("button", { name: "positive" }));
    else if (output.key === MULTI.key) {
      await userEvent.click(inCustom().getAllByRole("button")[0] ?? custom());
      await userEvent.click(screen.getByRole("checkbox", { name: /surprise/ }));
    } else if (output.key === FREE_TEXT.key)
      await userEvent.type(inCustom().getByRole("textbox"), "自己寫的");
    else if (output.preview.startsWith("slider"))
      for (const box of inCustom().getAllByRole("spinbutton")) {
        await userEvent.type(box, "3");
        await userEvent.tab();
      }
    else {
      mark("心房");
      await userEvent.click(inCustom().getByRole("button", { name: /^ORG/ }));
    }

    expect(summary()).toHaveTextContent("定稿值：");
  });

  it("an output type nobody ships needs nothing of its own here", async () => {
    const made = {
      ...ENTITY,
      ...{ key: "made_up", name: "虛構的標記", answerRules: rules({ labelSetting: "kinds" }) },
      fields: [{ key: "kinds", kind: "label_list" as const, dimensionKeys: null }],
      settings: { kinds: [{ name: "甲", color: null }] },
    };
    await drawException(wholeOf(made, { spans: [entity("心房", "甲")] }));
    await userEvent.click(action("custom"));
    mark("淤滯");
    await userEvent.click(inCustom().getByRole("button", { name: /^甲/ }));

    expect(summary()).toHaveTextContent("定稿值：甲「淤滯」");
  });
});

describe("[04-02-S478] 自訂答案從空白開始", () => {
  it.each([
    ["(1) may be bypassed", true],
    ["(2) may not", false],
  ] as const)("%s", async (_what, allowsBypass) => {
    await drawException(wholeOf({ ...MULTI, allowsBypass }, { paths: [["surprise"]] }));
    await userEvent.click(action("custom"));

    expect(inCustom().queryAllByRole("button", { pressed: true })).toEqual([]);
    expect(custom()).not.toHaveTextContent("surprise ×");
    expect(inCustom().queryAllByRole("button", { name: "無法判定 (Bypass)" })).toHaveLength(
      allowsBypass ? 1 : 0,
    );
    if (!allowsBypass) return;
    await userEvent.click(inCustom().getByRole("button", { name: "無法判定 (Bypass)" }));
    expect(screen.queryByTestId("bypass-reason")).toBeNull();
    expect(summary()).toHaveTextContent("定稿值：無法判定 (Bypass)");
  });

  it("(3) relations: only the entities that are settled, to look at, and one tick", async () => {
    const backend = withEntities([{ ...left("左心房"), taken: "reviewer" }, left("心房")]);
    await drawException(backend, { exceptionId: exceptionIdOf(1, 3) });
    await userEvent.click(action("custom"));

    const listed = inCustom()
      .getAllByRole("listitem")
      .map(({ textContent }) => textContent);
    expect(listed).toHaveLength(2);
    expect(listed.join()).toMatch(/左心耳.*淤滯/);
    expect(inCustom().queryByRole("button", { name: /刪除|PER|ORG/ })).toBeNull();
    expect(triples()).toEqual([]);
    expect(inCustom().getAllByRole("button", { name: /無法判定/ })).toHaveLength(1);
    await relate("左心耳", "產生", "淤滯");
    expect(triples()).toHaveLength(1);
    // An entity that is still left cannot be an end.
    mark("心房");
    await userEvent.click(inCustom().getByRole("button", { name: "E1/Arg1" }));
    expect(inCustom().getByRole("alert")).toBeVisible();
  });
});

describe("只有關係的任務拉得出關係", () => {
  it("the dataset's entities are marked in the text, and there is no list of them", async () => {
    const backend = wholeOf(RELATION, { triples: [relationTo("左心房")] });
    backend.shownEntities = ["左心耳", "淤滯"].map((text) => {
      const { start, end } = entity(text);
      return { text, start, end };
    });
    await drawException(backend);
    await userEvent.click(action("custom"));
    expect(inCustom().queryByText("已標記實體")).toBeNull();
    expect(triples()).toEqual([]);
    await relate("左心耳", "產生", "淤滯");
    expect(triples()).toHaveLength(1);
    expect(summary()).toHaveTextContent("定稿值：左心耳");
    mark("之間");
    await userEvent.click(inCustom().getByRole("button", { name: "E1/Arg1" }));

    expect(inCustom().getByRole("alert")).toBeVisible();
  });
});

describe("題目的文字只出現一次", () => {
  const texts = () =>
    [...document.querySelectorAll("p, div, span")].filter(
      ({ textContent, children }) =>
        textContent === TEXT && ![...children].some((child) => child.textContent === TEXT),
    );

  it("in the control that marks it while it is open, on its card otherwise", async () => {
    await drawException(exceptionBackend());
    expect(screen.getByTestId("ws-question-card")).toHaveTextContent(TEXT);
    expect(texts()).toHaveLength(1);
    await userEvent.click(action("custom"));
    expect(screen.queryByTestId("ws-question-card")).toBeNull();
    expect(custom()).toHaveTextContent(TEXT);
    expect(texts()).toHaveLength(1);
    expect(action("custom")).toHaveFocus();
    await userEvent.click(action("annotator"));

    expect(screen.getByTestId("ws-question-card")).toHaveTextContent(TEXT);
    expect(texts()).toHaveLength(1);
    expect(screen.queryByTestId("ws-exception-pool-custom-answer")).toBeNull();
  });

  it("a choice shows no text of its own, so the card stays", async () => {
    const backend = wholeOf(SINGLE, { paths: [["negative"]] });
    backend.fields = () => [input("text", TEXT)];
    await drawException(backend);
    await userEvent.click(action("custom"));

    expect(screen.getByTestId("ws-question-card")).toHaveTextContent(TEXT);
  });
});

describe("換到別的處置", () => {
  it("what he filled in is still there when he comes back to it", async () => {
    await drawException(wholeOf(SINGLE, { paths: [["negative"]] }));
    await userEvent.click(action("custom"));
    await userEvent.click(inCustom().getByRole("button", { name: "positive" }));
    await userEvent.click(action("exclude"));
    expect(summary().textContent).toBe("已選擇：排除於資料集");
    await userEvent.click(action("custom"));

    expect(inCustom().getByRole("button", { name: "positive" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("neither side's answer is anywhere in what he begins with", async () => {
    const backend = wholeOf(FREE_TEXT, { text: "CANARY-標記員寫的" });
    await drawException(backend);
    await userEvent.click(action("custom"));

    const held = getException(keyOf(exceptionIdOf(1)))?.custom;
    expect(JSON.stringify(held)).not.toContain("CANARY-");
  });
});
