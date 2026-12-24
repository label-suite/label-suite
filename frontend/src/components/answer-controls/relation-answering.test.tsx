/** Relations as the workspace asks for them (04-02 §關係識別, §整合模式): alone and over entities being marked. */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  dragSelect,
  fingerSelects,
  fingerTap,
  longPress,
  tripleEnds,
} from "./answer-controls.test-helper";
import type { Announcement } from "./announcement";
import { EntityRelationControl } from "./entity-relation-control";
import { RelationControl } from "./relation-control";
import { placed, type PlacedText, type Triple } from "./relation-triples";
import type { LabelledSpan } from "./span-rules";

const TEXT = "吸菸導致肺癌與氣喘";
const ITEMS = [{ segment: null, name: null, source: { kind: "text" as const, text: TEXT } }];
const part = (text: string): PlacedText => {
  const start = TEXT.indexOf(text);
  return placed({ segment: null, start, end: start + text.length, text });
};
const entity = (text: string, label = "X"): LabelledSpan => {
  const start = TEXT.indexOf(text);
  return { segment: null, start, end: start + text.length, label };
};
const triple = (e1: string, e2: string, type: string | null = null): Triple => ({
  e1: part(e1),
  rel: part("導致"),
  e2: part(e2),
  type,
});
const SAME = "這一筆已經在清單裡";

interface Given {
  start?: Triple[];
  types?: string[];
  onAnnounce?: (said: Announcement) => void;
  onTriples?: (triples: Triple[]) => void;
}

/** Relations alone, over the entities 吸菸, 肺癌 and 氣喘. */
function Relations({ start = [], types = ["causes", "treats"], onTriples, ...given }: Given) {
  const [triples, setTriples] = useState(start);
  return (
    <RelationControl
      name="關係"
      items={ITEMS}
      entities={["吸菸", "肺癌", "氣喘"].map((text) => ({ ...entity(text), text }))}
      types={types}
      triples={triples}
      onTriples={(next) => {
        setTriples(next);
        onTriples?.(next);
      }}
      duplicateMessage={SAME}
      touchSettle
      {...given}
    />
  );
}

/** Entities and relations in one block; crossing is refused. */
function Unified({
  start = [],
  entities: first = [entity("吸菸"), entity("肺癌"), entity("氣喘")],
  onAnnounce,
}: Given & { entities?: LabelledSpan[] }) {
  const [entities, setEntities] = useState(first);
  const [triples, setTriples] = useState(start);
  const tick = { on: false, version: 0, onToggle: () => undefined };
  return (
    <EntityRelationControl
      items={ITEMS}
      labels={[
        { name: "X", color: null },
        { name: "Y", color: null },
      ]}
      entities={entities}
      onEntities={setEntities}
      types={[]}
      triples={triples}
      onTriples={setTriples}
      snap="character"
      locale="zh-TW"
      entity={{ name: "實體", allowsBypass: true, tick: { ...tick, id: "entity" } }}
      relation={{ name: "關係", allowsBypass: true, tick: { ...tick, id: "relation" } }}
      framed={false}
      refuseOverlap
      overlapMessage={(marks) => `相交：${marks.map(({ text }) => text).join("、")}`}
      duplicateMessage={SAME}
      keyboardSelect="鍵盤說明"
      cascadeMessage={(count) => `已一併刪除用到它的 ${String(count)} 筆三元組`}
      touchSettle
      onAnnounce={onAnnounce}
    />
  );
}

const source = () => {
  const text = document.querySelector<HTMLElement>("[data-span-text]");
  if (text === null) throw new Error("no text");
  return text;
};
const button = (name: string) => screen.getByRole("button", { name });
const select = (text: string) => {
  const start = TEXT.indexOf(text);
  dragSelect(source(), start, start + text.length);
};
const rows = () => screen.queryAllByTestId("relation-triple-row");
const slotOf = (name: string) => screen.getByText(new RegExp(`^${name}：`)).textContent;
const press = async (...names: string[]) => {
  for (const name of names) await userEvent.click(button(name));
};
/** Fills the three slots with `texts`. */
const fill = async (...texts: string[]) => {
  for (const [index, step] of ["E1/Arg1", "Relation", "E2/Arg2"].entries()) {
    const text = texts[index];
    if (text === undefined) return;
    select(text);
    await press(step);
  }
};
const entityRow = (text: string, nth = 0) => {
  const row = screen
    .getAllByRole("listitem")
    .filter((each) => each.dataset.testid !== "relation-triple-row")
    .filter((each) => each.textContent.includes(text))[nth];
  if (row === undefined) throw new Error(`no entity ${text}`);
  return row;
};
const remove = (row: HTMLElement | undefined) => {
  if (row === undefined) throw new Error("no row");
  return userEvent.click(within(row).getByRole("button", { name: "刪除" }));
};

describe("relations between entities that are there", () => {
  it("[04-02-S108] 三格未填妥不能新增", async () => {
    render(<Relations />);
    await fill("吸菸");

    expect(button("E2/Arg2")).toBeDisabled();
    expect(button("新增")).toBeDisabled();
    expect(button("Relation")).toBeEnabled();
  });

  it("選取不是既有實體: an end takes an entity only, the relation any text", async () => {
    render(<Relations />);
    await press("E1/Arg1");
    expect(screen.getByRole("alert")).toHaveTextContent("請先在文字中選取");
    select("導致");
    await press("E1/Arg1");
    expect(screen.getByRole("alert")).toHaveTextContent("該選取不是資料中的既有實體");
    expect(slotOf("E1")).toBe("E1：—");

    await fill("吸菸");
    select("導致");
    await press("Relation");
    expect(slotOf("Rel")).toBe("Rel：導致 (2,4)");
  });

  it("[04-02-S110] 關係類型是選填: a triple without a type stays one", async () => {
    const onTriples = vi.fn();
    render(<Relations onTriples={onTriples} />);
    await fill("吸菸", "導致", "肺癌");
    await press("新增");

    expect(onTriples).toHaveBeenLastCalledWith([triple("吸菸", "肺癌")]);
    expect(rows()[0]).not.toHaveTextContent("類型：");
  });

  it("[04-02-S111] 類型清單為空就沒有選單", () => {
    render(<Relations types={[]} start={[triple("吸菸", "肺癌", "causes")]} />);

    expect(screen.queryByRole("button", { name: "類型" })).toBeNull();
    expect(rows()[0]).not.toHaveTextContent(/類型|causes/);
  });

  it("[04-02-S113] 位置缺失時差異照常呈現: one without places is left as it came", async () => {
    const onTriples = vi.fn();
    const bare: Triple = {
      e1: { text: "左心耳", position: null },
      rel: { text: "位於", position: null },
      e2: { text: "心臟", position: null },
      type: null,
    };
    render(<Relations start={[bare, triple("吸菸", "肺癌")]} onTriples={onTriples} />);
    await remove(rows()[1]);
    await fill("肺癌", "導致", "氣喘");
    await press("新增");

    expect(tripleEnds()).toEqual(["左心耳", "位於", "心臟"]);
    expect(onTriples).toHaveBeenLastCalledWith([bare, triple("肺癌", "氣喘")]);
  });

  it("adds nothing that is in the list, says so and keeps the slots", async () => {
    render(<Relations start={[triple("吸菸", "肺癌")]} />);
    await fill("吸菸", "導致", "肺癌");
    await press("新增");

    expect(rows()).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent(SAME);
    expect(slotOf("E2")).toBe("E2：肺癌 (4,6)");
    await press("退回");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not make two the same by a type, and says so in that row", async () => {
    render(
      <Relations start={[triple("吸菸", "肺癌", "causes"), triple("吸菸", "肺癌", "treats")]} />,
    );
    const second = rows()[1];
    if (second === undefined) throw new Error("no row");
    await userEvent.click(within(second).getByRole("button", { name: "類型" }));
    await userEvent.click(screen.getByRole("button", { name: "causes" }));
    await userEvent.keyboard("{Escape}");

    expect(second).toHaveTextContent("類型：treats");
    expect(within(second).getByRole("alert")).toHaveTextContent(SAME);
  });

  it("重複時比合併鍵: places count, a text only where there is no place", async () => {
    const elsewhere: Triple = { ...triple("吸菸", "肺癌"), rel: { text: "導致", position: null } };
    render(<Relations start={[elsewhere]} />);
    await fill("吸菸", "導致", "肺癌");
    await press("新增");

    expect(rows()).toHaveLength(2);
  });

  it("退回只動草稿: it takes back the last slot, never what is in the list", async () => {
    render(<Relations start={[triple("肺癌", "氣喘")]} />);
    await fill("吸菸", "導致", "肺癌");
    await press("退回");
    expect([slotOf("E1"), slotOf("Rel"), slotOf("E2")]).toEqual([
      "E1：吸菸 (0,2)",
      "Rel：導致 (2,4)",
      "E2：—",
    ]);
    await press("退回");
    expect(slotOf("Rel")).toBe("Rel：—");
    expect(rows()).toHaveLength(1);
  });
});

describe("a finger's selection for a slot", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is what is selected at the press, and the last one when it was adjusted", () => {
    vi.useFakeTimers();
    render(<Relations />);
    longPress(source(), 0, 2);
    fingerTap(button("E1/Arg1"));
    expect(slotOf("E1")).toBe("E1：吸菸 (0,2)");

    longPress(source(), 2, 3);
    act(() => {
      vi.advanceTimersByTime(800);
    });
    fingerSelects(source(), 2, 4);
    act(() => {
      vi.advanceTimersByTime(800);
    });
    fingerTap(button("Relation"));
    expect(slotOf("Rel")).toBe("Rel：導致 (2,4)");
  });
});

describe("deleting an entity that triples use", () => {
  it("[04-02-S109] 刪除實體連帶刪三元組: those, the slot of the draft, and a line that says how many", async () => {
    render(
      <Unified start={[triple("吸菸", "肺癌"), triple("肺癌", "氣喘"), triple("氣喘", "吸菸")]} />,
    );
    await fill("吸菸");
    await remove(entityRow("吸菸"));

    expect(rows()).toHaveLength(1);
    expect(tripleEnds()).toEqual(["肺癌 (4,6)", "導致 (2,4)", "氣喘 (7,9)"]);
    expect(slotOf("E1")).toBe("E1：—");
    expect(screen.getByText("已一併刪除用到它的 2 筆三元組")).toBeInTheDocument();

    select("與");
    await press("X");
    expect(screen.queryByText(/已一併刪除/)).toBeNull();
  });

  it("another entity on the same place keeps them, and one that none uses says nothing", async () => {
    render(
      <Unified
        entities={[entity("吸菸"), entity("吸菸", "Y"), entity("肺癌"), entity("氣喘")]}
        start={[triple("吸菸", "肺癌")]}
      />,
    );
    await remove(entityRow("吸菸"));
    await remove(entityRow("氣喘"));

    expect(rows()).toHaveLength(1);
    expect(screen.queryByText(/已一併刪除/)).toBeNull();
  });

  it("沒有位置的一端不算用到: the same words are not the same place", async () => {
    render(
      <Unified start={[{ ...triple("吸菸", "肺癌"), e1: { text: "吸菸", position: null } }]} />,
    );
    await remove(entityRow("吸菸"));

    expect(rows()).toHaveLength(1);
    expect(screen.queryByText(/已一併刪除/)).toBeNull();
  });
});

const byMouse = (start: number, end: number) => {
  dragSelect(source(), start, end);
};
const byFinger = (start: number, end: number) => {
  longPress(source(), start, end);
  act(() => {
    vi.advanceTimersByTime(800);
  });
};

const byKeyboard = (start: number, end: number) => {
  source().focus();
  const step = (shiftKey: boolean, count: number) => {
    for (let i = 0; i < count; i += 1) fireEvent.keyDown(source(), { key: "ArrowRight", shiftKey });
  };
  fireEvent.keyDown(source(), { key: "Home" });
  step(false, start);
  step(true, end - start);
  fireEvent.keyDown(source(), { key: "Enter" });
};

describe.each([
  ["mouse", byMouse],
  ["keyboard", byKeyboard],
  ["finger", byFinger],
])("[04-02-S318] 不允許重疊時實體相交被拒, by %s", (_, choose) => {
  const click = (name: string) => {
    act(() => {
      button(name).click();
    });
  };
  const only = [entity("肺癌")];
  const listed = () => screen.getAllByRole("listitem").length;

  it.each([
    [
      "(1) crossing it is refused when the selection is done",
      () => {
        choose(3, 5);
        expect(screen.getByRole("alert")).toHaveTextContent("相交：肺癌");
      },
    ],
    [
      "(2) exactly it, with a type chosen: only selected, 再圈一次時選定的類型不變",
      () => {
        click("Y");
        choose(4, 6);
        expect(screen.queryByRole("alert")).toBeNull();
        expect(button("Y")).toHaveAttribute("aria-pressed", "true");
      },
    ],
    [
      "(3) exactly it, then E1/Arg1: the slot takes the entity",
      () => {
        choose(4, 6);
        click("E1/Arg1");
        expect(slotOf("E1")).toBe("E1：肺癌 (4,6)");
      },
    ],
    [
      "(4) exactly it, then a type: refused at the press",
      () => {
        choose(4, 6);
        expect(screen.queryByRole("alert")).toBeNull();
        click("Y");
        expect(screen.getByRole("alert")).toHaveTextContent("相交：肺癌");
      },
    ],
  ])("%s", (__, steps) => {
    vi.useFakeTimers();
    render(<Unified entities={only} />);
    steps();
    expect(listed()).toBe(1);
    vi.useRealTimers();
  });
});

describe("焦點與朗讀", () => {
  it("goes to the next row's button, then the one before, then the text, and says each once", async () => {
    const said = vi.fn<(event: Announcement) => void>();
    render(<Unified onAnnounce={said} />);
    await remove(entityRow("肺癌"));
    expect(within(entityRow("氣喘")).getByRole("button")).toHaveFocus();
    await remove(entityRow("氣喘"));
    expect(within(entityRow("吸菸")).getByRole("button")).toHaveFocus();
    await remove(entityRow("吸菸"));

    expect(said.mock.calls.map(([event]) => event)).toEqual([
      { kind: "deleted", label: "X", text: "肺癌", count: 2 },
      { kind: "deleted", label: "X", text: "氣喘", count: 1 },
      { kind: "deleted", label: "X", text: "吸菸", count: 0 },
    ]);
  });

  it("says the triples that went with an entity in the same announcement", async () => {
    const said = vi.fn<(event: Announcement) => void>();
    render(<Unified start={[triple("吸菸", "肺癌")]} onAnnounce={said} />);
    await remove(entityRow("吸菸"));

    expect(said).toHaveBeenCalledExactlyOnceWith({
      kind: "deleted",
      label: "X",
      text: "吸菸",
      count: 2,
      triples: 1,
    });
  });

  it("keeps the focus on a step though it cannot be pressed any more, and says the triple", async () => {
    const said = vi.fn<(event: Announcement) => void>();
    render(<Relations onAnnounce={said} />);
    expect(button("新增")).toHaveAttribute("aria-disabled", "true");
    await press("新增");
    expect(rows()).toHaveLength(0);
    await fill("吸菸", "導致", "肺癌");
    await press("新增");

    expect(button("新增")).toHaveFocus();
    expect(button("新增")).toHaveAttribute("aria-disabled", "true");
    expect(said).toHaveBeenLastCalledWith({ kind: "tripleAdded", count: 1 });
    await remove(rows()[0]);
    expect(said).toHaveBeenLastCalledWith({ kind: "tripleDeleted", count: 0 });
  });

  it("says what is selected and what was marked, long texts cut", async () => {
    const said = vi.fn<(event: Announcement) => void>();
    render(<Unified entities={[]} onAnnounce={said} />);
    select("肺癌");
    expect(said).toHaveBeenLastCalledWith({ kind: "selected", text: "肺癌" });
    await press("X");
    expect(said).toHaveBeenLastCalledWith({ kind: "added", label: "X", text: "肺癌", count: 1 });
    expect(said).toHaveBeenCalledTimes(2);
  });
});
