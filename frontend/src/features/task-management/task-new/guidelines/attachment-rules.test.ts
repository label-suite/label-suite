/**
 * Step four's attachment and guideline-length checks (design D7;
 * clarification Q12, P4, P5; spec task-creation 「附件逐檔檢查」「說明字數上限」).
 */
import { describe, expect, it } from "vitest";

import { admitAttachments, guidelineTextTooLong, type AttachmentLimits } from "./attachment-rules";

const LIMITS: AttachmentLimits = { maxBytes: 20_971_520, maxCount: 10 };

/** A file of `size` bytes without allocating them. */
function sized(name: string, size: number): File {
  const file = new File([], name);
  Object.defineProperty(file, "size", { value: size });
  return file;
}

function file(name: string): File {
  return sized(name, 10);
}

describe("admitAttachments", () => {
  it("接受的附件格式: accepts the seven extensions in any case", () => {
    const incoming = ["a.pdf", "b.PNG", "c.jpg", "d.JPEG", "e.webp", "f.md", "g.Markdown"].map(
      file,
    );

    const result = admitAttachments([], incoming, LIMITS);

    expect(result.accepted).toEqual(incoming);
    expect(result.rejected).toEqual([]);
  });

  it("不支援的附件格式被擋下: .docx and .gif are format, the rest of the batch still goes in", () => {
    const ok = file("a.pdf");

    const result = admitAttachments([], [file("b.docx"), ok, file("c.gif")], LIMITS);

    expect(result.accepted).toEqual([ok]);
    expect(result.rejected).toEqual([
      { name: "b.docx", reason: "format" },
      { name: "c.gif", reason: "format" },
    ]);
  });

  it("空檔案被當成格式不支援: a 0-byte file is format", () => {
    const result = admitAttachments([], [sized("e.md", 0)], LIMITS);

    expect(result.rejected).toEqual([{ name: "e.md", reason: "format" }]);
  });

  it("a file without an extension is format", () => {
    expect(admitAttachments([], [file("README")], LIMITS).rejected).toEqual([
      { name: "README", reason: "format" },
    ]);
  });

  it("超過大小上限: 20,971,521 bytes is size, 20,971,520 is fine", () => {
    const fits = sized("fits.pdf", 20_971_520);

    const result = admitAttachments([], [sized("big.pdf", 20_971_521), fits], LIMITS);

    expect(result.accepted).toEqual([fits]);
    expect(result.rejected).toEqual([{ name: "big.pdf", reason: "size" }]);
  });

  it("超過數量上限: with 9 already, the first good one goes in and every later one is count", () => {
    const existing = Array.from({ length: 9 }, (_, i) => file(`old-${String(i)}.pdf`));
    const first = file("x.pdf");

    const result = admitAttachments(existing, [first, file("y.pdf"), file("z.pdf")], LIMITS);

    expect(result.accepted).toEqual([first]);
    expect(result.rejected).toEqual([
      { name: "y.pdf", reason: "count" },
      { name: "z.pdf", reason: "count" },
    ]);
  });

  it("a format problem does not take a slot and is reported as format even when full", () => {
    const existing = Array.from({ length: 10 }, (_, i) => file(`old-${String(i)}.pdf`));

    const result = admitAttachments(existing, [file("b.gif"), file("c.pdf")], LIMITS);

    expect(result.rejected).toEqual([
      { name: "b.gif", reason: "format" },
      { name: "c.pdf", reason: "count" },
    ]);
  });

  it("同名檔案各自一列: files with the same name are each accepted", () => {
    const one = file("guide.pdf");
    const two = file("guide.pdf");

    const result = admitAttachments([one], [two], LIMITS);

    expect(result.accepted).toEqual([two]);
  });
});

describe("guidelineTextTooLong", () => {
  it("10,000 characters fit and 10,001 do not", () => {
    expect(guidelineTextTooLong("a".repeat(10_000), 10_000)).toBe(false);
    expect(guidelineTextTooLong("a".repeat(10_001), 10_000)).toBe(true);
  });

  it("counts code points, so an emoji is one character", () => {
    const emoji = "😀".repeat(10_000);

    expect(emoji.length).toBe(20_000);
    expect(guidelineTextTooLong(emoji, 10_000)).toBe(false);
    expect(guidelineTextTooLong(`${emoji}a`, 10_000)).toBe(true);
  });
});
