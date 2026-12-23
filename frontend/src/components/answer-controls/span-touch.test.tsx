/** Selecting with a finger (design D9): what counts as done, what replaces what, and the text left alone. */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  dragSelect,
  fingerDown,
  fingerSelects,
  fingerTap,
  fingerUp,
  longPress,
  pairText,
} from "./answer-controls.test-helper";
import { EntityControl, type EntityControlProps } from "./entity-control";
import { SequenceControl } from "./sequence-control";
import type { LabelledSpan } from "./span-rules";

const TEXT = "台積電董事長魏哲家出席";
const LABELS = [
  { name: "ORG", color: null },
  { name: "PER", color: null },
];
const ONE: EntityControlProps["items"] = [
  { segment: null, name: null, source: { kind: "text", text: TEXT } },
];
const PAIR: EntityControlProps["items"] = [
  { segment: 0, name: "前提", source: { kind: "text", text: TEXT } },
  { segment: 1, name: "假設", source: { kind: "text", text: TEXT } },
];

function Entities({
  start = [],
  ...given
}: Partial<EntityControlProps> & { start?: LabelledSpan[] }) {
  const [entities, setEntities] = useState(start);
  return (
    <EntityControl
      items={ONE}
      labels={LABELS}
      entities={entities}
      onChange={setEntities}
      snap="character"
      locale="zh-TW"
      refuseOverlap
      touchSettle
      {...given}
    />
  );
}

function Sequence() {
  const [marks, setMarks] = useState<LabelledSpan[]>([]);
  return (
    <SequenceControl
      items={ONE}
      labels={LABELS}
      marks={marks}
      onChange={setMarks}
      snap="character"
      locale="zh-TW"
      touchSettle
    />
  );
}

const text = () => screen.getByTestId("sequence-source-text");
const chip = (name: string) => screen.getByRole("button", { name });
const rows = () =>
  screen.queryAllByRole("listitem").map((row) => row.textContent.replace(/\(.*$/, ""));
const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
const spans = () => screen.queryAllByTestId("sequence-span").map((span) => span.textContent);
const waiting = () => screen.queryByTestId("sequence-span-pending")?.textContent ?? null;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  window.getSelection()?.removeAllRanges();
  vi.useRealTimers();
});

describe("手指停住就算選好", () => {
  it("counts 0.8 seconds from the last change of the selection", () => {
    render(<Entities />);
    fireEvent.click(chip("ORG"));
    longPress(text(), 0, 2);
    wait(500);
    fingerSelects(text(), 0, 3);
    wait(799);
    expect(rows()).toEqual([]);
    wait(1);

    expect(rows()).toEqual(["ORG台積電"]);
  });

  it("takes what is selected when a type is pressed before that", () => {
    render(<Sequence />);
    longPress(text(), 0, 2);
    wait(300);
    fingerSelects(text(), 0, 3);
    fingerTap(chip("ORG"));

    expect(rows()).toEqual(["ORG台積電"]);
    wait(2000);
    expect(rows()).toHaveLength(1);
  });

  it("also in entity recognition, where the type then stays chosen", () => {
    render(<Entities />);
    longPress(text(), 0, 3);
    fingerTap(chip("PER"), { keeps: true });

    expect(rows()).toEqual(["PER台積電"]);
    expect(window.getSelection()?.rangeCount).toBe(0);
    expect(spans()).toEqual(["台積電"]);
  });

  it("drops a selection across the two texts of a pair", () => {
    render(<Entities items={PAIR} />);
    fireEvent.click(chip("ORG"));
    fingerDown(pairText(0));
    fingerSelects(pairText(0), 3, 2, { fresh: true, to: pairText(1) });
    fingerUp(pairText(0));
    wait(800);

    expect(rows()).toEqual([]);
    expect(waiting()).toBeNull();
    expect(window.getSelection()?.rangeCount).toBe(0);
  });
});

describe("手指還按著不算停住", () => {
  it.each(["touchEnd", "touchCancel"] as const)("counts from %s on", (as) => {
    render(<Entities />);
    fireEvent.click(chip("ORG"));
    fingerDown(text());
    fingerSelects(text(), 0, 3, { fresh: true });
    wait(1000);
    expect(rows()).toEqual([]);

    fingerUp(text(), as);
    wait(799);
    expect(rows()).toEqual([]);
    wait(1);
    expect(rows()).toEqual(["ORG台積電"]);
  });

  it("stops counting while the finger is down again", () => {
    render(<Entities />);
    fireEvent.click(chip("ORG"));
    longPress(text(), 0, 2);
    wait(500);
    fingerDown(text());
    wait(1000);
    expect(rows()).toEqual([]);
    fingerSelects(text(), 0, 3);
    fingerUp(text());
    wait(800);

    expect(rows()).toEqual(["ORG台積電"]);
  });
});

describe("選好之後再調整就換掉那一筆", () => {
  it("keeps the browser's selection and one mark, the last one", () => {
    render(<Entities />);
    fireEvent.click(chip("ORG"));
    longPress(text(), 0, 2);
    wait(800);
    expect(rows()).toEqual(["ORG台積"]);
    expect(window.getSelection()?.toString()).toBe("台積");

    fingerSelects(text(), 0, 3);
    wait(800);
    expect(rows()).toEqual(["ORG台積電"]);
  });

  it("is still the same one after a touch that began nothing: the browser says so all the same", () => {
    render(<Entities />);
    fireEvent.click(chip("ORG"));
    longPress(text(), 0, 2);
    wait(800);
    fingerDown(text());
    fingerSelects(text(), 0, 3);
    fingerUp(text());
    // Chromium makes up a mouse press for a touch, whose selectstart changes no selection.
    fireEvent.mouseDown(text());
    fingerSelects(text(), 0, 3, { fresh: true });
    wait(800);

    expect(rows()).toEqual(["ORG台積電"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not repeat itself for a selection that did not change", () => {
    render(<Entities />);
    fireEvent.click(chip("ORG"));
    longPress(text(), 0, 2);
    wait(800);
    fingerSelects(text(), 0, 2);
    wait(800);

    expect(rows()).toEqual(["ORG台積"]);
  });

  it("refused it keeps the mark; allowed again it is replaced and the message goes", () => {
    render(<Entities start={[{ segment: null, start: 6, end: 9, label: "PER" }]} />);
    fireEvent.click(chip("ORG"));
    longPress(text(), 0, 3);
    wait(800);
    fingerSelects(text(), 0, 7);
    wait(800);
    expect(rows()).toEqual(["PER魏哲家", "ORG台積電"]);
    expect(screen.getByRole("alert")).toHaveTextContent("PER「魏哲家」");

    fingerSelects(text(), 0, 6);
    wait(800);
    expect(rows()).toEqual(["PER魏哲家", "ORG台積電董事長"]);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("選取還在時不重畫原文", () => {
  it("leaves the text's nodes alone while the selection lives, and draws the mark after it", () => {
    render(<Entities />);
    fireEvent.click(chip("ORG"));
    const node = text().firstChild?.firstChild;
    longPress(text(), 0, 2);
    wait(800);

    expect(rows()).toEqual(["ORG台積"]);
    expect(text().firstChild?.firstChild).toBe(node);
    expect(node?.textContent).toBe(TEXT);
    expect(spans()).toEqual([]);

    fingerTap(document.body);
    expect(spans()).toEqual(["台積"]);
  });

  it("scrolling does not end it", () => {
    render(<Entities />);
    fireEvent.click(chip("ORG"));
    longPress(text(), 0, 2);
    wait(800);
    fingerDown(document.body);
    fireEvent.scroll(document);
    fireEvent.pointerCancel(document.body, { pointerType: "touch" });
    fingerUp(document.body, "touchCancel");
    fingerSelects(text(), 0, 3);
    wait(800);

    expect(rows()).toEqual(["ORG台積電"]);
  });
});

describe("選取結束之後是新的一筆", () => {
  it.each([
    [
      "a tap elsewhere",
      () => {
        fingerTap(document.body);
      },
    ],
    [
      "Esc",
      () => {
        fireEvent.keyDown(document.body, { key: "Escape" });
      },
    ],
    ["a long press on the next word", () => undefined],
  ])("after %s", (_, end) => {
    render(<Entities />);
    fireEvent.click(chip("ORG"));
    longPress(text(), 0, 3);
    wait(800);
    end();
    longPress(text(), 3, 6);
    wait(800);
    fingerTap(document.body);

    expect(rows()).toEqual(["ORG台積電", "ORG董事長"]);
    expect(spans()).toEqual(["台積電", "董事長"]);
  });

  it("a second long press at the same place is one too: marked again once the first is deleted", () => {
    render(<Entities />);
    fireEvent.click(chip("ORG"));
    longPress(text(), 0, 3);
    wait(800);
    fingerTap(chip("刪除"), { keeps: true });
    expect(rows()).toEqual([]);
    longPress(text(), 0, 3);
    wait(800);

    expect(rows()).toEqual(["ORG台積電"]);
  });

  it.each(["touchEnd", "touchCancel"] as const)(
    "a second long press at the same place, ended by %s, is refused for the mark that is there",
    (as) => {
      render(<Entities />);
      fireEvent.click(chip("ORG"));
      longPress(text(), 0, 3);
      wait(800);
      expect(screen.queryByRole("alert")).toBeNull();
      fingerDown(text());
      if (as === "touchCancel") fingerUp(text(), as);
      fingerSelects(text(), 0, 3, { fresh: true });
      if (as === "touchEnd") fingerUp(text(), as);
      wait(800);

      expect(rows()).toEqual(["ORG台積電"]);
      expect(screen.getByRole("alert")).toHaveTextContent("ORG「台積電」");
    },
  );

  it("both ends moved at once: a second one, because it cannot be told apart", () => {
    render(<Entities />);
    fireEvent.click(chip("ORG"));
    longPress(text(), 0, 3);
    wait(800);
    fingerSelects(text(), 3, 6);
    wait(800);

    expect(rows()).toEqual(["ORG台積電", "ORG董事長"]);
  });
});

it("stops counting when it leaves the page, as for another item or a tick", () => {
  const onChange = vi.fn();
  const { rerender } = render(<Entities key="1" onChange={onChange} />);
  fireEvent.click(chip("ORG"));
  longPress(text(), 0, 3);
  rerender(<Entities key="2" onChange={onChange} />);
  wait(2000);

  expect(onChange).not.toHaveBeenCalled();
});

it("滑鼠不必等: a drag counts when it is released, and the finger's rules end with it", () => {
  render(<Entities />);
  fireEvent.click(chip("ORG"));
  fireEvent.pointerDown(text(), { pointerType: "mouse" });
  dragSelect(text(), 0, 3);

  expect(rows()).toEqual(["ORG台積電"]);
  expect(window.getSelection()?.rangeCount).toBe(0);
});

it("without touchSettle a finger's selection counts for nothing", () => {
  render(<Entities touchSettle={false} />);
  fireEvent.click(chip("ORG"));
  longPress(text(), 0, 3);
  wait(2000);

  expect(rows()).toEqual([]);
});
