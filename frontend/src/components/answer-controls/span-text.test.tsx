/**
 * Three clicks take the whole text and replace the word the second one took
 * (dialogue-answering design D7; spec annotation-answer-controls 「連點三下選到
 * 整段」): in one text and in the first of a pair. The New Task page's trial has
 * its own case beside it.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { dragSelect, pairText, tripleClick } from "./answer-controls.test-helper";
import { EntityControl } from "./entity-control";
import { SequenceControl } from "./sequence-control";
import type { SourceItem } from "./source-text";
import type { LabelledSpan } from "./span-rules";
import { SpanText } from "./span-text";

const TEXT = "台積電董事長魏哲家出席";
const LABELS = [{ name: "ORG", color: null }];
const ONE: readonly SourceItem[] = [
  { segment: null, name: null, source: { kind: "text", text: TEXT } },
];
const PAIR: readonly SourceItem[] = [
  { segment: 0, name: "前提", source: { kind: "text", text: TEXT } },
  { segment: 1, name: "假設", source: { kind: "text", text: TEXT } },
];

function Entities({ items, start = [] }: { items: readonly SourceItem[]; start?: LabelledSpan[] }) {
  const [entities, setEntities] = useState(start);
  return (
    <EntityControl
      items={items}
      labels={LABELS}
      entities={entities}
      onChange={setEntities}
      snap="character"
      locale="zh-TW"
      refuseOverlap
    />
  );
}

function Sequence({ items }: { items: readonly SourceItem[] }) {
  const [marks, setMarks] = useState<LabelledSpan[]>([]);
  return (
    <SequenceControl
      items={items}
      labels={LABELS}
      marks={marks}
      onChange={setMarks}
      snap="character"
      locale="zh-TW"
    />
  );
}

const press = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
};
/** The rows of the list, without the type and 「刪除」. */
const listed = () =>
  screen.queryAllByRole("listitem").map((row) => /ORG(.*)刪除/.exec(row.textContent)?.[1]);

describe("連點三下選到整段", () => {
  it.each([
    ["one text", ONE, `${TEXT}(0, 11)`],
    ["the first text of a pair", PAIR, `${TEXT}前提(0, 11)`],
  ])("with a type chosen, in %s: one entity on the whole text, not two", (_name, items, row) => {
    render(<Entities items={items} />);
    press("ORG");
    tripleClick(items === ONE ? screen.getByTestId("sequence-source-text") : pairText(0), 0, 3);
    expect(listed()).toEqual([row]);
  });

  it.each([
    ["one text", ONE, `${TEXT}(0, 11)`],
    ["the first text of a pair", PAIR, `${TEXT}前提(0, 11)`],
  ])("with the type chosen after, in %s", (_name, items, row) => {
    for (const control of [
      <Entities key="e" items={items} />,
      <Sequence key="s" items={items} />,
    ]) {
      const { unmount } = render(control);
      tripleClick(items === ONE ? screen.getByTestId("sequence-source-text") : pairText(0), 0, 3);
      expect(listed()).toEqual([]);
      press("ORG");
      expect(listed()).toEqual([row]);
      unmount();
    }
  });

  it("replaces the word of its own second click only, not an earlier mark", () => {
    render(<Entities items={ONE} />);
    press("ORG");
    const text = screen.getByTestId("sequence-source-text");
    dragSelect(text, 0, 3);
    // The second click selected nothing here.
    fireEvent.mouseUp(text, { detail: 1 });
    fireEvent.mouseUp(text, { detail: 2 });
    fireEvent.mouseUp(text, { detail: 3 });
    // The whole text crosses the first mark: refused, and the first is still there.
    expect(listed()).toEqual(["台積電(0, 3)"]);
  });

  it("takes every line of a text and counts its characters", () => {
    const onSelect = vi.fn();
    render(
      <SpanText
        text={"\u{1F44D}第一行\n第二行"}
        marks={[]}
        highlight={null}
        onSelect={onSelect}
        testId="text"
      />,
    );
    tripleClick(screen.getByTestId("text"), 2, 4);
    expect(onSelect.mock.calls).toEqual([[{ start: 1, end: 3 }], [{ start: 0, end: 8 }, true]]);
    expect(window.getSelection()?.isCollapsed).toBe(true);
  });

  it("is the browser's own selection where nothing can be marked", () => {
    render(<SpanText text={TEXT} marks={[]} highlight={null} testId="text" />);
    tripleClick(screen.getByTestId("text"), 0, 3);
    expect(window.getSelection()?.toString()).toBe(TEXT);
    expect(within(screen.getByTestId("text")).queryByTestId("sequence-span-pending")).toBeNull();
  });
});
