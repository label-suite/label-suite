/**
 * A Markdown file of the guidelines on the screen (spec 04-02 §說明檔案的三種預覽 第 5–11
 * 條, Q72; annotation-workspace-instructions spec guideline-markdown). The file is
 * written by people the platform does not vouch for.
 */
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type * as ReactMarkdown from "react-markdown";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { MarkdownDocument, type MarkdownDocumentProps } from "./markdown-document";

const BREAKS = "CANARY-breaks-the-formatter";

vi.mock("react-markdown", async (load) => {
  const real = await load<typeof ReactMarkdown>();
  return {
    ...real,
    default: (props: ReactMarkdown.Options) => {
      if (props.children?.includes(BREAKS) === true) throw new Error("cannot be formatted");
      return real.default(props);
    },
  };
});

const NEW_TAB = "（在新分頁開啟）";

const sizeOf = (text: string) => new TextEncoder().encode(text).length;

function Document({ text, ...props }: { text: string } & Partial<MarkdownDocumentProps>) {
  return <MarkdownDocument text={text} size={sizeOf(text)} topLevel={3} {...props} />;
}

/** Shows `text` and waits until it is formatted. */
async function show(text: string, props: Partial<MarkdownDocumentProps> = {}) {
  const view = render(<Document text={text} {...props} />);
  await waitFor(() => {
    expect(view.container.querySelector("[data-formatted]")).not.toBeNull();
  });
  const root = view.container.querySelector<HTMLElement>("[data-formatted]");
  if (root === null) throw new Error("not formatted");
  return { ...view, root };
}

/** Every link, as its text and where it leads. */
function links(root: HTMLElement) {
  return within(root)
    .queryAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);
}

/** The anchors of the headings, without the document's own prefix. */
function anchors(root: HTMLElement) {
  const ids = within(root)
    .getAllByRole("heading")
    .map(({ id }) => id);
  return ids.map((id) => id.slice(id.indexOf("-") + 1));
}

const scrolled = vi.fn();

beforeEach(() => {
  scrolled.mockReset();
  // jsdom does not scroll.
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled(this.id);
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("只排版規格列的語法", () => {
  it("[04-02-S51] Markdown 顯示排版後的內容: no mark of the syntax is left", async () => {
    const { root } = await show(
      [
        "# 判準",
        "一段**粗體**與*斜體*，`code` 一段。",
        "- 甲\n- 乙",
        "3. 丙\n4. 丁",
        "```\nif (a) {\n  b\n}\n```",
        "[說明](https://other.example/a)",
        "| 標籤 | 意思 |\n| :-- | --: |\n| pos | 正向 |",
        "![圖](/a.png)",
      ].join("\n\n"),
    );

    expect(within(root).getByRole("heading", { name: "判準" })).toBeVisible();
    expect(within(root).getByText("粗體").tagName).toBe("STRONG");
    expect(within(root).getByText("斜體").tagName).toBe("EM");
    expect(within(root).getByText("code").tagName).toBe("CODE");
    expect(within(root).getAllByRole("listitem")).toHaveLength(4);
    expect(root.querySelector("ol")).toHaveAttribute("start", "3");
    expect(root.querySelector("pre")).toHaveTextContent("if (a) { b }");
    expect(within(root).getByRole("columnheader", { name: "標籤" })).toBeVisible();
    expect(within(root).getByRole("cell", { name: "正向" })).toBeVisible();
    expect(within(root).getByRole("img", { name: "圖" })).toBeVisible();
    expect(root.textContent).not.toMatch(/[#*`|]|\[說明/);
  });

  it("[04-02-S392] 沒有列的語法只留文字", async () => {
    const { root } = await show(
      [
        "~~舊的~~ 的規則[^1]，再看一次[^1]。",
        "- [x] 讀完\n- [ ] 問過",
        "> 引用的一句",
        "---",
        "https://other.example/guide 與 lead@example.com",
        "[^1]: 註腳的內容",
      ].join("\n\n"),
    );

    expect(root.textContent).toContain("舊的 的規則1，再看一次1。");
    expect(root.textContent).toContain("註腳的內容");
    expect(root.textContent).toContain("引用的一句");
    expect(
      within(root)
        .getAllByRole("listitem")
        .map((item) => item.textContent.trim()),
    ).toEqual(["[x] 讀完", "[ ] 問過", "註腳的內容"]);
    expect(links(root)).toEqual([
      [`https://other.example/guide${NEW_TAB}`, "https://other.example/guide"],
      ["lead@example.com", "mailto:lead@example.com"],
    ]);
    expect(root.querySelector("input, del, sup, section, blockquote, hr, [id]")).toBeNull();
    expect(within(root).queryByRole("heading")).toBeNull();
  });

  it("lets a wide table and a block of code be reached and scrolled by the keyboard", async () => {
    const { root } = await show("| a | b |\n| - | - |\n| c | d |\n\n```\nlong\n```");

    for (const inner of ["table", "pre code"]) {
      const box = root.querySelector(inner)?.parentElement;
      expect(box).toHaveAttribute("tabindex", "0");
      expect(box).toHaveClass("overflow-x-auto");
    }
  });
});

describe("內容一律當成不可信", () => {
  it("[04-02-S54] 夾帶的網頁標記當文字: in a block, in a line, in a cell and in code", async () => {
    const markup = "<img src=x onerror=alert(1)>";
    const { root } = await show(
      [
        `${markup}\n  <b>粗</b>`,
        `一行裡的 <b>粗</b> 與 ${markup}`,
        `\`\`\`\n${markup}<b>粗</b>\n\`\`\``,
        `| a |\n| - |\n| <b>格</b> |`,
        "<!-- 註解 -->",
        "<script>alert(1)</script>",
      ].join("\n\n"),
    );

    expect(root.textContent).toContain(`${markup}\n  <b>粗</b>`);
    expect(root.textContent).toContain(`一行裡的 <b>粗</b> 與 ${markup}`);
    expect(root.querySelector("pre")).toHaveTextContent(`${markup}<b>粗</b>`);
    expect(within(root).getByRole("cell")).toHaveTextContent("<b>格</b>");
    expect(root.textContent).toContain("<!-- 註解 -->");
    expect(root.textContent).toContain("<script>alert(1)</script>");
    expect(root.querySelector("img, b, script")).toBeNull();
  });

  it("[04-02-S55] 不安全的連結降級", async () => {
    const { root } = await show(
      [
        "[甲](javascript:alert(1))",
        "[乙](data:text/html,x)",
        "[丙](file:///etc/hosts)",
        "[丁](JaVaScRiPt:alert(1))",
        "[戊](<  java&#10;script:alert(1)>)",
        "[己][ref]",
        "<javascript:alert(1)>",
        "[ref]: vbscript:x",
      ].join("\n\n"),
    );

    expect(within(root).queryByRole("link")).toBeNull();
    expect(root.querySelector("a")).toBeNull();
    for (const text of ["甲", "乙", "丙", "丁", "戊", "己"]) {
      expect(within(root).getByText(text)).toBeVisible();
    }
  });

  it("opens a link in a new tab, which cannot reach this page, and says so", async () => {
    const { root } = await show("[說明](/help) [信](mailto:lead@example.com)");

    const link = within(root).getByRole("link", { name: `說明${NEW_TAB}` });
    expect(link).toHaveAttribute("href", new URL("/help", window.location.href).href);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(within(root).getByRole("link", { name: "信" })).not.toHaveAttribute("target");
  });
});

describe("連到同一份說明的標題就在視窗裡捲", () => {
  it("scrolls to the heading, and stays where it is without one", async () => {
    const user = userEvent.setup();
    const address = window.location.href;
    const { root } = await show("[去](#判準) [沒有](#nowhere)\n\n## 判準");

    await user.click(within(root).getByRole("link", { name: "去" }));

    const heading = within(root).getByRole("heading", { name: "判準" });
    expect(scrolled.mock.calls).toEqual([[heading.id]]);
    expect(heading).toHaveFocus();
    await user.click(within(root).getByRole("link", { name: "沒有" }));
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(window.location.href).toBe(address);
  });

  it("兩份說明有同名的標題: goes to the one in its own file", async () => {
    const user = userEvent.setup();
    const text = "[去](#判準)\n\n## 判準";
    render(
      <>
        <Document text={text} />
        <Document text={text} />
      </>,
    );
    const second = (await screen.findAllByRole("link", { name: "去" }))[1];
    if (second === undefined) throw new Error("the second file is not shown");

    await user.click(second);

    const headings = screen.getAllByRole("heading", { name: "判準" });
    expect(headings[1]).toHaveFocus();
    expect(headings[0]?.id).not.toBe(headings[1]?.id);
  });
});

describe("其他網站的圖片不載入", () => {
  it("shows a link in the place of the picture, and no img element", async () => {
    const { root } = await show(
      "![標記範例](https://other.example/a.png) ![](//other.example/b.png) ![自己的](/c.png)",
    );

    expect(links(root)).toEqual([
      [`標記範例${NEW_TAB}`, "https://other.example/a.png"],
      ["在新分頁開啟圖片", expect.stringContaining("//other.example/b.png")],
    ]);
    expect([...root.querySelectorAll("img")].map((image) => image.src)).toEqual([
      new URL("/c.png", window.location.href).href,
    ]);
  });

  it("says it in English, too", async () => {
    await changeInterfaceLanguage("en");
    const { root } = await show("![](https://other.example/b.png)");

    expect(within(root).getByRole("link", { name: "Open image in a new tab" })).toBeVisible();
  });

  it("連結裡包著外部圖片: only the outer link is one", async () => {
    const { root } = await show(
      [
        "[![範例](https://other.example/a.png)](https://other.example/page)",
        "[![](https://other.example/a.png)](https://other.example/two)",
        "[![壞的](https://other.example/a.png)](javascript:alert(1))",
      ].join("\n\n"),
    );

    expect(links(root)).toEqual([
      [`範例${NEW_TAB}`, "https://other.example/page"],
      [`在新分頁開啟圖片${NEW_TAB}`, "https://other.example/two"],
      [`壞的${NEW_TAB}`, "https://other.example/a.png"],
    ]);
    expect(root.querySelector("a a, img")).toBeNull();
  });

  it("leaves the alternative text of a picture with an address it does not take", async () => {
    const { root } = await show(
      "![甲](data:image/png;base64,AA) ![乙](mailto:a@example.com) ![丙](#x)",
    );

    expect(root).toHaveTextContent("甲 乙 丙");
    expect(root.querySelector("img, a")).toBeNull();
  });
});

describe("標題", () => {
  it("[04-02-S57] 錨點穩定: opened twice, the file has the same anchors", async () => {
    const text = "# **Bold** Title\n\n## 正向（positive）的判準\n\n## !!!";
    const first = await show(text);
    const before = anchors(first.root);
    first.unmount();

    const second = await show(text);

    expect(before).toEqual(["bold-title", "正向-positive-的判準", "section"]);
    expect(anchors(second.root)).toEqual(before);
  });

  it("[04-02-S58] 同名標題錨點不撞: two headings of the same text have two anchors", async () => {
    const { root } = await show("## 判準\n\n## 判準\n\n## 判準-2");

    expect(anchors(root)).toEqual(["判準", "判準-2", "判準-2-2"]);
  });

  it("keeps the anchor of a heading with a picture in both languages", async () => {
    const text = "## ![](https://other.example/a.png)";
    const chinese = await show(text);
    const before = anchors(chinese.root);
    chinese.unmount();
    await changeInterfaceLanguage("en");

    expect(anchors((await show(text)).root)).toEqual(before);
  });

  it("goes down from the heading above it without a gap", async () => {
    const text = "### a\n\n##### b\n\n# c\n\n## d\n\n### e\n\n#### f\n\n##### g";
    const levels = (root: HTMLElement) =>
      within(root)
        .getAllByRole("heading")
        .map(({ tagName }) => tagName);

    const window = await show(text);
    expect(levels(window.root)).toEqual(["H3", "H4", "H3", "H4", "H5", "H6", "H6"]);
    window.unmount();
    expect(levels((await show(text, { topLevel: 4 })).root)).toEqual([
      "H4",
      "H5",
      "H4",
      "H5",
      "H6",
      "H6",
      "H6",
    ]);
  });
});

describe("很大的檔案改用純文字", () => {
  const LIMIT = 1_048_576;

  /** A file of `size` bytes with a heading at its start and words in its last line. */
  function fileOf(size: number): string {
    const [head, tail] = ["# 判準\n\n", "\n\n最後一行"];
    return `${head}${"a".repeat(size - sizeOf(head + tail))}${tail}`;
  }

  it("[04-02-S391] formats 1,048,576 bytes, and shows one more as it was written", async () => {
    const { root, unmount } = await show(fileOf(LIMIT));
    expect(within(root).getByRole("heading", { name: "判準" })).toBeVisible();
    unmount();

    const larger = fileOf(LIMIT + 1);
    const { container } = render(<Document text={larger} />);

    expect(container.textContent).toBe(larger);
    expect(container.firstElementChild).toHaveClass("whitespace-pre-wrap");
    expect(screen.queryByRole("heading")).toBeNull();
    // A megabyte takes more than the default five seconds on a busy CI machine.
  }, 60_000);

  it("goes by the size of the file, not by what became of its bytes", () => {
    render(<Document text="# 判準" size={LIMIT + 1} />);

    expect(screen.getByText("# 判準")).toBeVisible();
  });

  it("says that an empty file has no content", () => {
    render(<Document text={" \n"} />);

    expect(screen.getByText("沒有內容")).toBeVisible();
  });
});

describe("不能排版時仍讀得到全文", () => {
  it("shows the one that breaks the formatter as text, and formats the other", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const broken = `# 甲\n\n${BREAKS}`;
    const { container } = render(
      <>
        <Document text={broken} />
        <Document text="# 乙" />
      </>,
    );

    expect(await screen.findByRole("heading", { name: "乙" })).toBeVisible();
    expect(container.firstElementChild?.textContent).toBe(broken);
    expect(screen.queryByRole("heading", { name: "甲" })).toBeNull();
  });

  it("formats the next file in the same place again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { rerender } = render(<Document text={BREAKS} />);
    await screen.findByText(BREAKS);

    rerender(<Document text="# 乙" />);

    expect(await screen.findByRole("heading", { name: "乙" })).toBeVisible();
  });
});
