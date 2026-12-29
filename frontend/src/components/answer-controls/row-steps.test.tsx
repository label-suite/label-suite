/** Long lists of marks and triples are drawn in steps; up to 200 rows nothing is different. */
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarkedSpanList } from "./marked-span-list";
import { RelationBuilder } from "./relation-builder";
import type { Triple } from "./relation-triples";

/** Reports that the end of what is drawn came near; replaced by each new observer. */
let comesNear: (() => void) | null = null;

beforeEach(() => {
  comesNear = null;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private readonly report: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        comesNear = () => {
          this.report([{ isIntersecting: true }]);
        };
      }
      disconnect() {
        comesNear = null;
      }
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const near = () => {
  act(() => {
    comesNear?.();
  });
};
const names = (count: number) => Array.from({ length: count }, (_, i) => `字${String(i)}`);

/** The list over texts of its own, with a button that adds one, as marking does. */
function Marks({ start }: { start: number }) {
  const [texts, setTexts] = useState(names(start));
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setTexts([...texts, `新${String(texts.length)}`]);
        }}
      >
        加
      </button>
      <button
        type="button"
        onClick={() => {
          setTexts(texts.length === 0 ? names(start) : []);
        }}
      >
        清
      </button>
      <MarkedSpanList
        title="已標記清單"
        spans={texts.map((text, i) => ({ label: "ORG", text, start: i, end: i + 1, color: "red" }))}
        onDelete={(index) => {
          setTexts(texts.filter((_, i) => i !== index));
        }}
        keepsFocus
      />
    </>
  );
}

const rows = () =>
  screen.queryAllByRole("listitem").map((row) => /(字|新)\d+/.exec(row.textContent)?.[0]);
const rowOf = (text: string) => {
  const row = screen.getAllByRole("listitem").find((each) => each.textContent.includes(`${text}(`));
  if (row === undefined) throw new Error(`no row ${text}`);
  return row;
};
const remove = (text: string) =>
  userEvent.click(within(rowOf(text)).getByRole("button", { name: "刪除" }));

describe("the list of marks", () => {
  it("draws 200 rows whole, without a word about more", () => {
    render(<Marks start={200} />);

    expect(rows()).toEqual(names(200));
    expect(rowOf("字0")).not.toHaveAttribute("aria-setsize");
    expect(comesNear).toBeNull();
  });

  it("draws the first 200 of more, and 200 more each time their end comes near", () => {
    render(<Marks start={450} />);
    expect(rows()).toEqual(names(200));
    expect(rowOf("字199")).toHaveAttribute("aria-posinset", "200");
    expect(rowOf("字199")).toHaveAttribute("aria-setsize", "450");

    near();
    expect(rows()).toEqual(names(400));
    near();
    expect(rows()).toEqual(names(450));
    expect(comesNear).toBeNull();
  });

  it("always draws what the annotator adds, with its place in the whole list", async () => {
    render(<Marks start={450} />);
    await userEvent.click(screen.getByRole("button", { name: "加" }));

    expect(rows()).toEqual([...names(200), "新450"]);
    expect(rowOf("新450")).toHaveAttribute("aria-posinset", "451");
    await remove("字5");
    expect(rows()).toContain("新450");
    expect(rowOf("新450")).toHaveAttribute("aria-posinset", "450");
  });

  it("moves the focus as in a short list: to the next row, though it was not drawn", async () => {
    render(<Marks start={450} />);
    await remove("字199");
    expect(within(rowOf("字200")).getByRole("button")).toHaveFocus();

    await userEvent.click(screen.getByRole("button", { name: "加" }));
    await remove("新449");
    expect(within(rowOf("字449")).getByRole("button")).toHaveFocus();
  });

  it("begins again when all of them come back at once, as after a tick is taken off", async () => {
    render(<Marks start={450} />);
    await userEvent.click(screen.getByRole("button", { name: "清" }));
    expect(rows()).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "清" }));

    expect(rows()).toEqual(names(200));
  });
});

it("the list of triples is drawn the same way", () => {
  const triples = names(450).map((text): Triple => {
    const part = { text, position: null };
    return { e1: part, rel: part, e2: part, type: null };
  });
  render(
    <RelationBuilder
      name="關係"
      types={[]}
      triples={triples}
      onTriples={() => undefined}
      itemNames={[null]}
      selection={null}
      resolve={() => null}
      refusal=""
    />,
  );
  const drawn = () => screen.getAllByTestId("relation-triple-row");
  expect(drawn()).toHaveLength(200);
  expect(drawn()[0]).toHaveAttribute("aria-setsize", "450");
  near();
  expect(drawn()).toHaveLength(400);
});
