/**
 * A dialogue, one turn a row (dialogue-answering ui-design §和新增任務共用什麼).
 * Without a look it is what the New Task page always drew, class by class.
 */
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DialogueThread, type ThreadTurn } from "./dialogue-thread";
import threadSource from "./dialogue-thread.tsx?raw";

const TURNS: readonly ThreadTurn[] = [
  { number: "u1", speaker: "A", text: "你好\n嗎", indented: false },
  { number: "u2", speaker: null, text: "嗨…", indented: true },
];

describe("DialogueThread as the New Task page draws it", () => {
  it("is an ordered list with a frame of its own", () => {
    render(<DialogueThread turns={TURNS} />);
    const list = screen.getByRole("list");
    expect(list.tagName).toBe("OL");
    expect(list).toHaveAttribute("data-testid", "dialogue-thread-preview");
    expect(list.className).toBe(
      "flex flex-col gap-(--space-xs) rounded-(--radius-md) border border-border bg-card px-4 py-3.5 text-(length:--text-caption)",
    );
  });

  it("puts the number, the speaker and the text on one line, and moves only an indented turn", () => {
    render(<DialogueThread turns={TURNS} />);
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((row) => row.className)).toEqual([
      "flex gap-(--space-sm)",
      "flex gap-(--space-sm) pl-(--space-lg)",
    ]);
    expect(rows.map((row) => row.getAttribute("data-root"))).toEqual(["true", "false"]);
    const parts = (row: HTMLElement | undefined) =>
      [...(row?.children ?? [])].map((part) => [
        part.tagName,
        part.getAttribute("data-testid"),
        part.className,
        part.textContent,
      ]);
    const number = "shrink-0 text-muted-foreground";
    const text = "min-w-0 break-words whitespace-pre-wrap text-foreground";
    expect(parts(rows[0])).toEqual([
      ["SPAN", "dialogue-utt-id", number, "u1"],
      ["SPAN", "dialogue-speaker", "shrink-0 font-semibold text-foreground", "A"],
      ["SPAN", "dialogue-text", text, "你好\n嗎"],
    ]);
    expect(parts(rows[1])).toEqual([
      ["SPAN", "dialogue-utt-id", number, "u2"],
      ["SPAN", "dialogue-text", text, "嗨…"],
    ]);
  });

  it("draws the page's own last line about the turns it left out, and none without it", () => {
    const { rerender } = render(<DialogueThread turns={TURNS} more="…還有 30 則" />);
    const last = screen.getAllByRole("listitem").at(-1);
    expect(last).toHaveTextContent(/^…還有 30 則$/);
    expect(last?.className).toBe("text-muted-foreground");
    expect(last).not.toHaveAttribute("data-testid");
    rerender(<DialogueThread turns={TURNS} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
});

/** A turn as the workspace gives it. */
function turn(given: Partial<ThreadTurn> = {}): ThreadTurn {
  return { number: "1", speaker: "王小明", text: "你好", indented: false, ...given };
}

/** Draws turns the way the annotation workspace does. */
function renderFull(turns: readonly ThreadTurn[]) {
  return render(<DialogueThread look="full" turns={turns} empty="沒有內容" />);
}

/** The colour an avatar mixes its two from. */
function avatarColours(): string[] {
  return screen
    .getAllByTestId("dialogue-avatar")
    .map((avatar) => avatar.style.getPropertyValue("--avatar-color"));
}

describe("DialogueThread as the annotation workspace draws it", () => {
  it("[04-02-S121] 同一發言者同一顏色: H, B and D differ, both turns of H are the same", () => {
    renderFull(["H", "B", "D", "H"].map((speaker) => turn({ speaker })));
    const [first, second, third, fourth] = avatarColours();
    expect(first).toBe(fourth);
    expect(new Set([first, second, third]).size).toBe(3);
  });

  it("換到另一筆顏色也不變: a speaker's colour does not follow his place", () => {
    const { unmount } = renderFull([turn(), turn({ speaker: "陳大文" })]);
    const [before] = avatarColours();
    unmount();
    renderFull([turn({ speaker: "陳大文" }), turn({ speaker: "Lin" }), turn()]);
    expect(avatarColours()[2]).toBe(before);
  });

  it("[04-02-S122] 沒有發言者就不顯示頭像, and no empty place for it: the number and the text are there", () => {
    renderFull([turn({ speaker: null, number: "7" })]);
    const row = screen.getByTestId("dialogue-thread-row");
    expect(screen.queryByTestId("dialogue-avatar")).toBeNull();
    expect(screen.queryByTestId("dialogue-speaker")).toBeNull();
    expect(row.children).toHaveLength(1);
    expect(row).toHaveTextContent(/^#7你好$/);
  });

  it("writes the first character of the name, blanks aside, and hides the avatar from a screen reader", () => {
    renderFull([
      turn({ speaker: "  小明" }),
      turn({ speaker: "👩‍🏫老師" }),
      turn({ speaker: "𠮷野" }),
    ]);
    const avatars = screen.getAllByTestId("dialogue-avatar");
    expect(avatars.map((avatar) => avatar.textContent)).toEqual(["小", "👩", "𠮷"]);
    for (const avatar of avatars) {
      expect(avatar).toHaveAttribute("aria-hidden", "true");
      expect(avatar).toHaveClass("size-7", "shrink-0", "rounded-full");
    }
    expect(screen.getAllByTestId("dialogue-speaker")[0]?.textContent).toBe("  小明");
  });

  it("is an ordered list without a frame on one subtle ground, one turn a row", () => {
    renderFull([turn({ text: "第一行\n第二行" }), turn({ number: "2" })]);
    const list = screen.getByRole("list");
    expect(list.tagName).toBe("OL");
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    const ground = screen.getByTestId("dialogue-block");
    expect(ground).toHaveClass("bg-surface-subtle", "rounded-(--radius-md)", "px-3", "py-2.5");
    expect(ground.className).not.toMatch(/\bborder/);
    const [text] = screen.getAllByTestId("dialogue-text");
    expect(text?.textContent).toBe("第一行\n第二行");
    expect(text).toHaveClass("whitespace-pre-wrap", "[overflow-wrap:anywhere]");
    expect(text?.className).not.toMatch(/truncate|line-clamp/);
  });

  it("moves a turn that replies one step in and says to whom, in the page's words", () => {
    renderFull([
      turn(),
      turn({ number: "2", indented: true, reply: "跨發言 · 回應 #1" }),
      turn({ number: "3", indented: true, reply: "跨發言 · 回應 #2" }),
    ]);
    const rows = screen.getAllByTestId("dialogue-thread-row");
    expect(rows.map((row) => row.classList.contains("pl-(--space-xl)"))).toEqual([
      false,
      true,
      true,
    ]);
    expect(screen.getAllByTestId("dialogue-reply-tag").map((tag) => tag.textContent)).toEqual([
      "跨發言 · 回應 #1",
      "跨發言 · 回應 #2",
    ]);
    expect(rows[1]).toHaveTextContent(/^王王小明#2跨發言 · 回應 #1你好$/);
  });

  it("很長的名字與編號: both break anywhere, the reply moves to the next line, the avatar keeps its size", () => {
    renderFull([
      turn({ speaker: "n".repeat(40), number: "9".repeat(40), reply: "跨發言 · 回應 #1" }),
    ]);
    const head = screen.getByTestId("dialogue-speaker").parentElement;
    expect(head).toHaveClass("flex", "flex-wrap");
    for (const part of ["dialogue-speaker", "dialogue-utt-id", "dialogue-reply-tag"]) {
      expect(screen.getByTestId(part)).toHaveClass("min-w-0", "[overflow-wrap:anywhere]");
    }
    expect(screen.getByTestId("dialogue-speaker").textContent).toBe("n".repeat(40));
    expect(screen.getByTestId("dialogue-utt-id").textContent).toBe(`#${"9".repeat(40)}`);
  });

  it("沒有文字的發言寫沒有內容: only a text without a character, blanks are a text", () => {
    renderFull([turn({ text: "" }), turn({ text: "   " })]);
    const [none, blanks] = screen.getAllByTestId("dialogue-text");
    expect(none).toHaveTextContent("沒有內容");
    expect(none).toHaveAttribute("data-empty", "true");
    expect(none).toHaveClass("text-muted-foreground");
    expect(blanks?.textContent).toBe("   ");
    expect(blanks).not.toHaveAttribute("data-empty");
  });

  it("整串沒有文字只寫一次沒有內容: no row at all for a dialogue without turns", () => {
    renderFull([]);
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByTestId("dialogue-block").textContent).toBe("沒有內容");
  });

  it("takes names, numbers and texts as text and nothing else", () => {
    const hostile = "<img src=x onerror=alert(1)> https://example.com";
    renderFull([turn({ speaker: hostile, number: hostile, text: hostile })]);
    const row = screen.getByTestId("dialogue-thread-row");
    expect(row.querySelector("img, a")).toBeNull();
    expect(screen.getByTestId("dialogue-text").textContent).toBe(hostile);
  });
});

describe("DialogueThread in a very long dialogue", () => {
  /** Turns whose objects are new each time, as after a page read them again. */
  const turns = (length: number, changed = -1) =>
    Array.from({ length }, (_, index) =>
      turn({ number: String(index), text: index === changed ? "改過" : `第${String(index)}則` }),
    );

  /** What draws a turn's text, and which turns it drew since the last look. */
  function counting() {
    const drawn: number[] = [];
    return {
      take: () => drawn.splice(0),
      drawText: ({ index, text }: { index: number; text: string }, mark: string | undefined) => {
        drawn.push(index);
        return <b>{`${text}${mark ?? ""}`}</b>;
      },
    };
  }

  it("draws again only the turn whose own drawing changed, of 500", () => {
    const { take, drawText } = counting();
    const thread = (drawings: ReadonlyMap<number, string>) => (
      <DialogueThread
        look="full"
        turns={turns(500)}
        empty="沒有內容"
        drawText={drawText}
        drawings={drawings}
      />
    );
    const { rerender } = render(thread(new Map([[3, "甲"]])));
    expect(new Set(take()).size).toBe(500);

    rerender(
      thread(
        new Map([
          [3, "甲"],
          [250, "乙"],
        ]),
      ),
    );
    expect([...new Set(take())]).toEqual([250]);
    expect(screen.getAllByTestId("dialogue-thread-row")[250]).toHaveTextContent("第250則乙");

    rerender(thread(new Map()));
    expect([...new Set(take())]).toEqual([3, 250]);
  });

  it("draws again only the turn whose content changed", () => {
    const { take, drawText } = counting();
    const thread = (changed: number) => (
      <DialogueThread
        look="full"
        turns={turns(500, changed)}
        empty="沒有內容"
        drawText={drawText}
      />
    );
    const { rerender } = render(thread(-1));
    take();
    rerender(thread(42));
    expect([...new Set(take())]).toEqual([42]);
  });

  it("asks nobody to draw a turn without a text", () => {
    const { take, drawText } = counting();
    render(
      <DialogueThread
        look="full"
        turns={[turn({ text: "" }), turn()]}
        empty="沒有內容"
        drawText={drawText}
      />,
    );
    expect(new Set(take())).toEqual(new Set([1]));
    expect(screen.getByText("沒有內容")).toHaveAttribute("data-empty", "true");
  });

  it("keeps every turn in the page and lets the browser skip those out of sight", () => {
    renderFull(turns(500));
    const rows = screen.getAllByTestId("dialogue-thread-row");
    expect(rows).toHaveLength(500);
    for (const row of rows) expect(row).toHaveClass("[content-visibility:auto]");
    expect(rows[499]).toHaveTextContent("第499則");
  });

  it("guesses the height of a row out of sight in one place only", () => {
    expect(threadSource.match(/contain-intrinsic/g)).toHaveLength(1);
    expect(threadSource.match(/content-visibility:auto/g)).toHaveLength(1);
  });
});
