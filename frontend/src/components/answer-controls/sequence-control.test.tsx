/** The sequence marks are given and reported; the selection waiting for a type is kept here. */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { dragSelect, itemTitles, pairText } from "./answer-controls.test-helper";
import { SequenceControl, type SequenceControlProps } from "./sequence-control";
import type { LabelledSpan } from "./span-rules";

const PER: LabelledSpan = { segment: null, start: 0, end: 3, label: "PER" };

it("draws the marks it is given, reports a new one and a deletion, and refuses an overlap", async () => {
  const user = userEvent.setup();
  const onChange = vi.fn<(marks: LabelledSpan[]) => void>();
  render(
    <SequenceControl
      items={[{ segment: null, name: null, source: { kind: "text", text: "王小明在台北" } }]}
      labels={[
        { name: "PER", color: null },
        { name: "LOC", color: null },
      ]}
      marks={[PER]}
      onChange={onChange}
      snap="character"
      locale="zh-TW"
      notes={<p>沒帶入的</p>}
    />,
  );
  const text = screen.getByTestId("sequence-source-text");
  const type = (name: string) => screen.getByRole("button", { name });

  expect(screen.getByTestId("sequence-span")).toHaveTextContent("王小明");
  expect(screen.getByText("沒帶入的")).toBeInTheDocument();
  dragSelect(text, 4, 6);
  await user.click(type("LOC"));
  expect(onChange).toHaveBeenLastCalledWith([
    PER,
    { segment: null, start: 4, end: 6, label: "LOC" },
  ]);
  expect(screen.getAllByTestId("sequence-span")).toHaveLength(1);

  dragSelect(text, 2, 5);
  await user.click(type("LOC"));
  expect(screen.getByRole("alert")).toHaveTextContent("PER「王小明」");
  expect(onChange).toHaveBeenCalledOnce();

  await user.click(type("刪除"));
  expect(onChange).toHaveBeenLastCalledWith([]);
});

/** The control over marks of its own; each change is also handed to `onMarks`. */
function Answer({
  start = [],
  onMarks,
  ...given
}: Partial<SequenceControlProps> & {
  start?: LabelledSpan[];
  onMarks?: (marks: LabelledSpan[]) => void;
}) {
  const [marks, setMarks] = useState(start);
  return (
    <SequenceControl
      items={[{ segment: null, name: null, source: { kind: "text", text: "台積電董事長 說話" } }]}
      labels={[
        { name: "ORG", color: null },
        { name: "PER", color: null },
      ]}
      marks={marks}
      onChange={(next) => {
        setMarks(next);
        onMarks?.(next);
      }}
      snap="character"
      locale="zh-TW"
      overlapMessage={(crossed) =>
        `新圈選的範圍與既有標記相交：${crossed
          .map(({ label, text }) => `${label}「${text}」`)
          .join("、")}，請重新圈選`
      }
      {...given}
    />
  );
}

const ORG: LabelledSpan = { segment: null, start: 0, end: 3, label: "ORG" };
const PAIR: SequenceControlProps["items"] = [
  { segment: 0, name: "前提", source: { kind: "text", text: "有人在聊天" } },
  { segment: 1, name: "hypothesis", source: { kind: "text", text: "有人喝咖啡" } },
];
const NOTICE = "此瀏覽器不支援詞界判定，圈選會停在放開滑鼠的位置，請自行對齊詞的起訖。";
const rows = () => screen.queryAllByRole("listitem").map((row) => row.textContent);
const source = () => screen.getByTestId("sequence-source-text");

describe("sequence tagging in the workspace (04-02)", () => {
  it("[04-02-S96] 範圍相交被拒: said at once, naming the mark; the list stays", () => {
    render(<Answer start={[ORG]} />);
    dragSelect(source(), 2, 5);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "新圈選的範圍與既有標記相交：ORG「台積電」，請重新圈選",
    );
    expect(rows()).toHaveLength(1);
  });

  it("[04-02-S97] 相鄰不相交可以", async () => {
    const user = userEvent.setup();
    render(<Answer start={[ORG]} />);
    dragSelect(source(), 3, 6);
    await user.click(screen.getByRole("button", { name: "PER" }));

    expect(rows()).toEqual(["ORG台積電(0, 3)刪除", "PER董事長(3, 6)刪除"]);
  });

  it("[04-02-S98] 畫面沒有預先切格的版面: one piece of text, and no scheme or its prefixes", () => {
    const { container } = render(<Answer />);

    expect(source().childNodes).toHaveLength(1);
    expect(container.textContent).not.toMatch(/[BIES]-|標記方案/);
  });

  it("[04-02-S292] 配對任務兩段同起訖不算相交", async () => {
    const user = userEvent.setup();
    const onMarks = vi.fn();
    render(<Answer items={PAIR} start={[{ ...ORG, segment: 0, end: 2 }]} onMarks={onMarks} />);
    dragSelect(pairText(1), 0, 2);
    await user.click(screen.getByRole("button", { name: "ORG" }));

    expect(screen.queryByRole("alert")).toBeNull();
    expect(onMarks).toHaveBeenLastCalledWith([
      { segment: 0, start: 0, end: 2, label: "ORG" },
      { segment: 1, start: 0, end: 2, label: "ORG" },
    ]);
  });

  it("[04-02-S306] 配對任務的兩段上下排、各帶小標: without the numbers of the texts", () => {
    render(<Answer items={PAIR} />);

    expect(itemTitles()).toEqual(["前提", "hypothesis"]);
    expect(pairText(0).compareDocumentPosition(pairText(1))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

describe("snapping only changes how a drag feels (04-02)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const mark = async (snap: string, start: number, end: number) => {
    const user = userEvent.setup();
    const onMarks = vi.fn();
    const { unmount } = render(
      <Answer snap={snap} locale="en" snapNotice={NOTICE} onMarks={onMarks} />,
    );
    dragSelect(source(), start, end);
    await user.click(screen.getByRole("button", { name: "ORG" }));
    const note = screen.queryByRole("note");
    unmount();
    return { marks: onMarks.mock.calls[0]?.[0] as unknown, note };
  };
  const withoutWords = () => {
    vi.stubGlobal("Intl", { ...Intl, Segmenter: undefined });
  };

  it("[04-02-S99] 吸附不改資料: the same range gives the same answer with and without it", async () => {
    const free = await mark("character", 7, 9);
    const snapped = await mark("word", 7, 9);

    expect(free.marks).toEqual([{ segment: null, start: 7, end: 9, label: "ORG" }]);
    expect(snapped.marks).toEqual(free.marks);
    expect(snapped.note).toBeNull();
  });

  it("[04-02-S100] 降級環境的提示只講手感: a muted note, not a warning, and only for snapping", async () => {
    withoutWords();
    const { note } = await mark("word", 7, 8);

    expect(note).toHaveTextContent(NOTICE);
    expect(note).toHaveClass("text-muted-foreground");
    expect(note?.className).not.toMatch(/warning|error/);
    expect((await mark("character", 7, 8)).note).toBeNull();
  });

  it("[04-02-S101] 降級者的答案照常納入計算: the place it was released at, without a sign of it", async () => {
    withoutWords();

    expect((await mark("word", 7, 8)).marks).toEqual([
      { segment: null, start: 7, end: 8, label: "ORG" },
    ]);
  });
});
