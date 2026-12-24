/** What a selection in a dialogue is (dialogue-answering ui-design §選到兩則), without any component. */
import { afterEach, describe, expect, it } from "vitest";

import { placeIn, turnSelectionIn } from "./turn-selection";

/** A dialogue's rows as the thread draws them: an avatar, a line with the name and the number, the text. */
function rowsOf(...texts: (string | null)[]) {
  document.body.innerHTML = `<h3>前面</h3><section><button>純文字</button><ol>${texts
    .map(
      (text, index) => `<li><span data-part="avatar">甲</span><div><div>
        <span data-part="name">甲${String(index)}</span><span data-part="number">#${String(index)}</span></div>${
          text === null
            ? '<p data-empty="true">沒有內容</p>'
            : `<p data-span-text="" data-segment="${String(index)}"><span>${text}</span></p>`
        }</div></li>`,
    )
    .join("")}</ol></section>`;
  const root = document.querySelector("section");
  if (root === null) throw new Error("no dialogue");
  return root;
}

/** The first text node of what `selector` finds. */
function nodeOf(selector: string): Node {
  const node = document.querySelector(selector);
  const text = node?.querySelector("span")?.firstChild ?? node?.firstChild;
  if (text == null) throw new Error(`nothing at ${selector}`);
  return text;
}
const text = (segment: number) => nodeOf(`[data-segment="${String(segment)}"]`);

function select(from: [Node, number], to: [Node, number]) {
  const range = document.createRange();
  range.setStart(...from);
  range.setEnd(...to);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("turnSelectionIn", () => {
  it("is a range of the one turn it is in, in characters, with what was selected", () => {
    const root = rowsOf("第一則", "\u{1F600}第二則", "第三則");
    select([text(1), 2], [text(1), 4]);
    expect(turnSelectionIn(root)).toEqual({ segment: 1, start: 1, end: 3, said: "第二" });
  });

  it("crosses when characters of two turns are selected, next to each other or far apart", () => {
    const root = rowsOf("第一則", "第二則", "第三則", "第四則");
    select([text(0), 1], [text(1), 1]);
    expect(turnSelectionIn(root)).toBe("crossing");
    select([text(0), 1], [text(3), 3]);
    expect(turnSelectionIn(root)).toBe("crossing");
  });

  it.each(["avatar", "name", "number"])("crosses when the %s is selected, alone or too", (part) => {
    const root = rowsOf("第一則", "第二則");
    const own = nodeOf(`li:nth-child(2) [data-part=${part}]`);
    select([own, 0], [own, 1]);
    expect(turnSelectionIn(root)).toBe("crossing");
    select([own, 0], [text(1), 2]);
    expect(turnSelectionIn(root)).toBe("crossing");
  });

  it("does not cross when it only ends where the next turn begins: to the end of its own", () => {
    const root = rowsOf("第一則", "第二則");
    const next = document.querySelector("li:nth-child(2)");
    if (next === null) throw new Error("no second turn");
    select([text(0), 1], [nodeOf("li:nth-child(2) [data-part=avatar]"), 0]);
    expect(turnSelectionIn(root)).toEqual({ segment: 0, start: 1, end: 3, said: "一則" });
    select([text(0), 1], [next, 0]);
    expect(turnSelectionIn(root)).toEqual({ segment: 0, start: 1, end: 3, said: "一則" });
  });

  it("is nothing for only blanks between the parts, 「沒有內容」, or a caret", () => {
    const root = rowsOf("第一則", null, "第三則");
    const none = nodeOf("[data-empty]");
    select([none, 0], [none, 4]);
    expect(turnSelectionIn(root)).toBeNull();
    select([text(0), 1], [text(0), 1]);
    expect(turnSelectionIn(root)).toBeNull();
    const head = document.querySelector("li:nth-child(1) div div");
    if (head === null) throw new Error("no head");
    select([head, 0], [head, 1]);
    expect(turnSelectionIn(root)).toBeNull();
  });

  it("is nothing outside the turns, and crosses when it comes from above the dialogue", () => {
    const root = rowsOf("第一則", "第二則");
    select([nodeOf("h3"), 0], [nodeOf("h3"), 2]);
    expect(turnSelectionIn(root)).toBeNull();
    select([nodeOf("button"), 0], [nodeOf("button"), 2]);
    expect(turnSelectionIn(root)).toBeNull();
    select([nodeOf("h3"), 0], [text(0), 2]);
    expect(turnSelectionIn(root)).toBe("crossing");
    window.getSelection()?.removeAllRanges();
    expect(turnSelectionIn(root)).toBeNull();
  });
});

describe("a selection that goes on after the last turn", () => {
  it("crosses when it has characters below the dialogue, and not when it only ends there", () => {
    const root = rowsOf("第一則", "第二則");
    document.body.insertAdjacentHTML("beforeend", "<p id='below'>實體類型</p>");
    select([text(1), 1], [nodeOf("#below"), 2]);
    expect(turnSelectionIn(root)).toBe("crossing");
    select([text(1), 1], [nodeOf("#below"), 0]);
    expect(turnSelectionIn(root)).toEqual({ segment: 1, start: 1, end: 3, said: "二則" });
  });
});

describe("placeIn", () => {
  const said = (range: { start: number; end: number }, words: string) => ({
    ...range,
    said: words,
  });

  it("is the place itself when the text says there what was selected", () => {
    expect(placeIn("台北到台北", said({ start: 3, end: 5 }, "台北"))).toEqual({ start: 3, end: 5 });
  });

  it("[04-02-S460] 反白歧義不取第一次出現: twice or not at all is no place, once is that one", () => {
    expect(placeIn("在台北轉車再回台北", said({ start: 0, end: 2 }, "台北"))).toBeNull();
    expect(placeIn("在台北轉車再回台北", said({ start: 0, end: 2 }, "高雄"))).toBeNull();
    expect(placeIn("\u{1F600}在高雄轉車", said({ start: 0, end: 2 }, "高雄"))).toEqual({
      start: 2,
      end: 4,
    });
  });

  it("counts places that lie over each other", () => {
    expect(placeIn("哈哈哈嗎", said({ start: 2, end: 4 }, "哈哈"))).toBeNull();
  });
});
