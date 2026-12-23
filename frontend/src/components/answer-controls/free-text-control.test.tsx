/** The free text draws the answer it is given and reports what is typed, cut at the limit. */
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { FreeTextControl, type FreeTextControlProps } from "./free-text-control";

it("draws the answer, its count and the caller's content, and reports a longer one cut", () => {
  const onChange = vi.fn<(value: string) => void>();
  render(
    <FreeTextControl
      instructions={{ input: "請閱讀", output: "請作答" }}
      content={<p>題目</p>}
      value="好"
      onChange={onChange}
      maxLength={3}
    />,
  );
  const box = screen.getByRole("textbox", { name: "請作答" });

  expect(screen.getByText("題目")).toBeInTheDocument();
  expect(box).toHaveValue("好");
  expect(screen.getByText("1 / 3")).toBeInTheDocument();
  fireEvent.change(box, { target: { value: "\u{1F600}一二三" } });

  expect(onChange).toHaveBeenCalledExactlyOnceWith("\u{1F600}一二");
  expect(box).toHaveValue("好");
});

const FULL = "已達字數上限 100 字";

/** The control over an answer of its own, as the workspace asks for it. */
function Answer({ start = "", ...given }: Partial<FreeTextControlProps> & { start?: string }) {
  const [value, setValue] = useState(start);
  return (
    <FreeTextControl
      instructions={{ input: "請閱讀", output: "請摘要" }}
      content={<p>題目</p>}
      value={value}
      onChange={setValue}
      maxLength={100}
      limitMessage={FULL}
      counter={(count, max) =>
        max === null
          ? count.toLocaleString("en")
          : `${count.toLocaleString("en")} / ${max.toLocaleString("en")}`
      }
      headingLevel={3}
      {...given}
    />
  );
}

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "請摘要" });
const long = (count: number) => "字".repeat(count);

describe("free text in the workspace (04-02)", () => {
  it("[04-02-S114] 自由文本的順序與計數", async () => {
    const user = userEvent.setup();
    const { container } = render(<Answer maxLength={512} />);
    await user.type(box(), "很好\u{1F600}");

    expect(container.textContent).toBe("請閱讀題目請摘要很好\u{1F600}3 / 512");
    expect(screen.getAllByRole("heading").map((title) => title.tagName)).toEqual(["H3", "H3"]);
  });

  it("writes the count the page's way, and the count alone without a limit", () => {
    const { rerender } = render(<Answer key="1" start={long(1024)} maxLength={2000} />);
    expect(screen.getByText("1,024 / 2,000")).toBeInTheDocument();
    rerender(<Answer key="2" start={long(1024)} maxLength={null} />);
    expect(screen.getByText("1,024")).toBeInTheDocument();
  });

  it("[04-02-S115] 超過字數上限: typed, pasted and composed all stop at 100", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Answer start={long(99)} />);
    expect(screen.queryByText(FULL)).toBeNull();
    await user.type(box(), "ab");
    expect(box()).toHaveValue(`${long(99)}a`);
    expect(screen.getByRole("status")).toHaveTextContent(FULL);
    await user.type(box(), "{Backspace}");
    expect(screen.queryByText(FULL)).toBeNull();
    unmount();

    render(<Answer start={long(80)} />);
    await user.click(box());
    await user.paste("b".repeat(50));
    expect(box()).toHaveValue(long(80) + "b".repeat(20));
    expect(screen.getByText(FULL)).toBeInTheDocument();
  });

  it("cuts nothing while an input method composes, only what was chosen", () => {
    const onChange = vi.fn();
    render(<Answer value={long(99)} onChange={onChange} />);
    fireEvent.compositionStart(box());
    fireEvent.change(box(), { target: { value: `${long(99)}ㄋㄧˇ` } });
    expect(box()).toHaveValue(`${long(99)}ㄋㄧˇ`);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(box(), { target: { value: `${long(99)}你好` } });
    fireEvent.compositionEnd(box());

    expect(onChange).toHaveBeenCalledExactlyOnceWith(`${long(99)}你`);
  });

  it("keeps the end of a full answer when something is typed into its middle", async () => {
    const user = userEvent.setup();
    render(<Answer start={`${long(99)}尾`} />);
    await user.type(box(), "x", { initialSelectionStart: 5, initialSelectionEnd: 5 });

    expect(box()).toHaveValue(`${long(99)}尾`);
    expect(box().selectionStart).toBe(5);
  });

  it("ticked as undecidable, only the box is off: the question can still be read", () => {
    render(<Answer disabled />);

    expect(box()).toBeDisabled();
    expect(screen.getByText("題目").closest("[inert]")).toBeNull();
  });
});
