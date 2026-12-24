/**
 * An answer that can only be looked at (annotation-submission design D8,
 * ui-design §只能看的作答): everything in it can be read and selected, nothing
 * can be changed, whichever way it is tried.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dragAcross, dragSelect, fingerTap, longPress } from "./answer-controls.test-helper";
import { BypassRegion } from "./bypass-region";
import { BypassTick } from "./bypass-tick";
import { EntityControl } from "./entity-control";
import { EntityRelationControl, type EntityRelationControlProps } from "./entity-relation-control";
import { FreeTextControl } from "./free-text-control";
import { RelationControl } from "./relation-control";
import { placed, type Triple } from "./relation-triples";
import { ScoreControl } from "./score-control";
import { SequenceControl } from "./sequence-control";
import { SingleChoiceControl } from "./single-choice-control";
import type { LabelledSpan } from "./span-rules";
import { TaxonomySelector } from "./taxonomy-selector";

const TEXT = "吸菸導致肺癌";
const HELP = "鍵盤說明";
const ITEMS = [{ segment: null, name: null, source: { kind: "text" as const, text: TEXT } }];
const PAIR = [
  { segment: 0, name: "前提", source: { kind: "text" as const, text: TEXT } },
  { segment: 1, name: "假設", source: { kind: "text" as const, text: TEXT } },
];
const LABELS = [
  { name: "X", color: null },
  { name: "Y", color: null },
];
const SPANS: LabelledSpan[] = [
  { segment: null, start: 0, end: 2, label: "X" },
  { segment: null, start: 4, end: 6, label: "X" },
];
const part = (start: number, end: number) =>
  placed({ segment: null, start, end, text: TEXT.slice(start, end) });
const TRIPLE: Triple = { e1: part(0, 2), rel: part(2, 4), e2: part(4, 6), type: "causes" };
const NODES = ["a", "b"].map((id) => ({
  id,
  name: `節點 ${id}`,
  path: `節點 ${id}`,
  depth: 1,
}));
const DIMENSIONS = [
  { name: "情緒", min: 1, max: 5, step: 1 },
  { name: "強度", min: 1, max: 5, step: 1 },
];

/** What the workspace gives every control that marks a text. */
const MARKING = {
  labels: LABELS,
  snap: "character",
  locale: "zh-TW",
  touchSettle: true,
  keyboardSelect: HELP,
  snapNotice: "斷詞說明",
  onAnnounce: () => undefined,
};

type Change = (...changed: unknown[]) => void;

function unified(
  onChange: Change,
  readOnly?: boolean,
  given: Partial<EntityRelationControlProps> = {},
) {
  const tick = { on: false, version: 0, onToggle: onChange };
  return (
    <EntityRelationControl
      {...MARKING}
      items={ITEMS}
      entities={SPANS}
      onEntities={onChange}
      types={["causes", "treats"]}
      triples={[TRIPLE]}
      onTriples={onChange}
      entity={{ name: "實體", allowsBypass: true, tick: { ...tick, id: "entity" } }}
      relation={{ name: "關係", allowsBypass: true, tick: { ...tick, id: "relation" } }}
      framed={false}
      readOnly={readOnly}
      {...given}
    />
  );
}

/** The eight controls and the block of two, each with an answer in it. */
const CONTROLS: [string, (onChange: Change, readOnly?: boolean) => ReactElement][] = [
  [
    "one label",
    (onChange, readOnly) => (
      <SingleChoiceControl
        label="立場"
        options={LABELS}
        value="X"
        onChange={onChange}
        readOnly={readOnly}
      />
    ),
  ],
  [
    "several labels",
    (onChange, readOnly) => (
      <TaxonomySelector
        label="主題"
        nodes={NODES}
        selected={["a"]}
        limit={1}
        limitMessage="已達上限"
        errors={[]}
        onToggle={onChange}
        readOnly={readOnly}
      />
    ),
  ],
  [
    "one score",
    (onChange, readOnly) => (
      <ScoreControl
        dimensions={DIMENSIONS.slice(0, 1)}
        values={[4]}
        onChange={onChange}
        readOnly={readOnly}
      />
    ),
  ],
  [
    "several scores",
    (onChange, readOnly) => (
      <ScoreControl
        dimensions={DIMENSIONS}
        values={[4, null]}
        unscored="尚未評分"
        onChange={onChange}
        readOnly={readOnly}
      />
    ),
  ],
  [
    "marked ranges",
    (onChange, readOnly) => (
      <SequenceControl
        {...MARKING}
        items={ITEMS}
        marks={SPANS}
        onChange={onChange}
        readOnly={readOnly}
      />
    ),
  ],
  [
    "entities",
    (onChange, readOnly) => (
      <EntityControl
        {...MARKING}
        items={ITEMS}
        entities={SPANS}
        onChange={onChange}
        readOnly={readOnly}
      />
    ),
  ],
  [
    "relations",
    (onChange, readOnly) => (
      <RelationControl
        {...MARKING}
        name="關係"
        items={ITEMS}
        entities={SPANS.map((span) => ({ ...span, text: TEXT.slice(span.start, span.end) }))}
        types={["causes", "treats"]}
        triples={[TRIPLE]}
        onTriples={onChange}
        readOnly={readOnly}
      />
    ),
  ],
  [
    "a text",
    (onChange, readOnly) => (
      <FreeTextControl
        instructions={{ input: "題目", output: "回答" }}
        content={null}
        value="我的回答"
        maxLength={10}
        limitMessage="已達字數上限"
        onChange={onChange}
        readOnly={readOnly}
      />
    ),
  ],
  ["entities and relations", unified],
];

const texts = () => [...document.querySelectorAll<HTMLElement>("[data-span-text]")];
const everything = () => [...document.body.querySelectorAll<HTMLElement>("*")];

/** Every way there is to change an answer, on everything that is there. */
const WAYS: [string, () => Promise<void>][] = [
  [
    "mouse",
    async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      for (const element of everything()) {
        for (const text of texts()) dragSelect(text, 2, 4);
        if (element.isConnected) await user.click(element);
        if (element.matches("textarea")) await user.paste("7");
        if (element.matches("[type=range]")) fireEvent.change(element, { target: { value: "2" } });
      }
    },
  ],
  [
    "keyboard",
    async () => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const count = everything().filter((element) => element.tabIndex >= 0).length;
      const sliders = everything().filter((element) => element.matches("[type=range]"));
      for (const slider of sliders) fireEvent.keyDown(slider, { key: "ArrowRight" });
      for (let i = 0; i <= count; i += 1) {
        await user.tab();
        await user.keyboard("{ArrowRight}{Shift>}{ArrowRight}{ArrowRight}{/Shift}{Enter}7 {Enter}");
        await user.keyboard("{Delete}{Backspace}{Escape}");
      }
    },
  ],
  [
    "finger",
    () => {
      for (const element of everything()) {
        for (const text of texts()) longPress(text, 2, 4);
        act(() => {
          vi.advanceTimersByTime(900);
        });
        if (element.isConnected) fingerTap(element);
        if (element.matches("input, textarea"))
          fireEvent.change(element, { target: { value: "2" } });
      }
      return Promise.resolve();
    },
  ],
];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  window.getSelection()?.removeAllRanges();
});

describe.each(CONTROLS)("八種控制項都只能看: %s", (_, control) => {
  it.each(WAYS)(
    "does not change by %s, and would if it were not read-only",
    async (_way, tries) => {
      const onChange = vi.fn();
      const { container, unmount } = render(control(onChange, true));
      const before = container.innerHTML;
      await tries();
      expect(onChange).not.toHaveBeenCalled();
      expect(container.innerHTML).toBe(before);
      unmount();

      render(control(onChange));
      await tries();
      expect(onChange).toHaveBeenCalled();
    },
  );

  it("draws nothing to press, and hides nothing from a screen reader", () => {
    const { container } = render(control(vi.fn(), true));

    expect(screen.queryAllByRole("button", { hidden: true })).toEqual([]);
    expect(screen.queryByText(HELP)).toBeNull();
    expect(screen.queryByText("斷詞說明")).toBeNull();
    expect(container.querySelector("[inert]")).toBeNull();
    expect(container.querySelector("[class*=opacity]")).toBeNull();
  });
});

describe("what is read", () => {
  it("says which label was chosen, once and not by its colour alone", () => {
    render(CONTROLS[0]?.[1](vi.fn(), true));
    const group = screen.getByRole("group", { name: "立場" });

    expect(group).toHaveTextContent(/^X 已選取Y$/);
    expect(screen.getByText("已選取")).toHaveClass("sr-only");
    const chosen = screen.getByText("X");
    expect(chosen).toHaveClass("bg-(--chip-color)", "text-primary-foreground");
    expect(chosen).not.toHaveClass("cursor-pointer");
  });

  it("keeps the chosen labels without what removes them or chooses more", () => {
    render(CONTROLS[1]?.[1](vi.fn(), true));

    expect(screen.getByTestId("taxonomy-selected-path")).toHaveTextContent(/^節點 a$/);
    expect(screen.queryByText("已達上限")).toBeNull();
  });

  it("keeps the slider's colour, and a number box to stop at and copy from", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(CONTROLS[2]?.[1](vi.fn(), true));
    const slider = screen.getByRole("slider", { name: "情緒" });
    const box = screen.getByRole("spinbutton", { name: "情緒 數值輸入" });

    expect(slider).toHaveAttribute("aria-disabled", "true");
    // The browser greys a slider that is `disabled`.
    expect(slider).toBeEnabled();
    expect(slider).toHaveClass("accent-(--dimension-color)");
    expect(slider).toHaveValue("4");
    await user.tab();
    expect(box).toHaveFocus();
    expect(box).toHaveAttribute("readonly");
    expect(box).toHaveValue(4);
  });

  it("keeps a text to stop at and copy, without the invitation to type", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(CONTROLS[7]?.[1](vi.fn(), true));
    const box = screen.getByRole("textbox", { name: "回答" });

    await user.tab();
    expect(box).toHaveFocus();
    expect(box).toHaveAttribute("readonly");
    expect(box).toBeEnabled();
    expect(box).not.toHaveAttribute("placeholder");
    expect(box).toHaveValue("我的回答");
  });

  it("lists the entities and the relations, and leaves out what builds them", () => {
    render(unified(vi.fn(), true));

    expect(screen.getAllByRole("heading").map((title) => title.textContent)).toEqual([
      "整合預覽",
      "已標記實體",
      "已建立的三元組",
    ]);
    const row = within(screen.getByTestId("relation-triple-row"));
    expect(row.getByText("類型：causes")).toBeInTheDocument();
    expect(screen.queryByText(/^(E1|Rel|E2|目前選取)：/)).toBeNull();
  });

  it("does not ask to add a relation when there is none", () => {
    render(unified(vi.fn(), true, { triples: [] }));

    expect(screen.queryByText("已建立的三元組")).toBeNull();
    expect(screen.queryByText(/請從上方新增/)).toBeNull();
  });
});

describe("the text", () => {
  it.each(CONTROLS.slice(4, 7))("can be selected the browser's own way: %s", (_, control) => {
    render(control(vi.fn(), true));
    const [text] = texts();
    if (text === undefined) throw new Error("no text");
    dragSelect(text, 2, 4);

    expect(window.getSelection()?.toString()).toBe("導致");
    expect(screen.queryByTestId("sequence-span-pending")).toBeNull();
  });

  it("can be selected across the two texts of a pair", () => {
    render(<EntityControl {...MARKING} items={PAIR} entities={[]} onChange={vi.fn()} readOnly />);
    const [first, second] = texts();
    if (first === undefined || second === undefined) throw new Error("no pair");
    dragAcross(first, 4, second, 2);

    expect(window.getSelection()?.isCollapsed).toBe(false);
  });

  it("drops what was selected half way when it becomes read-only", () => {
    const { rerender } = render(unified(vi.fn(), false, { entities: [], triples: [] }));
    const [text] = texts();
    if (text === undefined) throw new Error("no text");
    dragSelect(text, 2, 4);
    fireEvent.click(screen.getByRole("button", { name: "E1/Arg1" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByTestId("sequence-span-pending")).toBeInTheDocument();

    rerender(unified(vi.fn(), true, { entities: [], triples: [] }));

    expect(screen.queryByTestId("sequence-span-pending")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("「無法判定」", () => {
  const LABEL = "無法判定 (Bypass)";
  const tick = (pressed: boolean) => (
    <BypassTick label={LABEL} pressed={pressed} controls="area" onToggle={vi.fn()} readOnly />
  );

  it("is a text when it is ticked, and not there when it is not", () => {
    const { container, rerender } = render(tick(true));
    expect(container).toHaveTextContent(`${LABEL} 已選取`);
    expect(screen.queryByRole("button")).toBeNull();

    rerender(tick(false));
    expect(container).toBeEmptyDOMElement();
  });

  it("fades its area, whose question can still be read and selected", () => {
    render(
      <BypassRegion tick={{ on: true, version: 1, id: "area", onToggle: vi.fn() }} readOnly>
        題目
      </BypassRegion>,
    );
    const area = screen.getByText("題目");

    expect(area).toHaveClass("opacity-50");
    expect(area).not.toHaveAttribute("inert");
  });

  it("does the same for the entities and the relations with them", () => {
    const ticked = { on: true, version: 1, onToggle: vi.fn() };
    const { container } = render(
      unified(vi.fn(), true, {
        entities: [],
        triples: [],
        linkedNote: "一併記為無法判定",
        entity: { name: "實體", allowsBypass: true, tick: { ...ticked, id: "entity" } },
      }),
    );

    expect(container.querySelector("[inert]")).toBeNull();
    expect(screen.getByText("一併記為無法判定")).toBeInTheDocument();
    expect(screen.getAllByText("已選取")).toHaveLength(2);
    expect(screen.queryByRole("button")).toBeNull();
    expect(texts()[0]?.closest(".opacity-50")).not.toBeNull();
  });
});
