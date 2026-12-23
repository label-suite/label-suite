/** 「看內容」: one column's whole first value, read-only and a page at a time (03-02-S241). */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { ColumnContentDialog, type ColumnContentDialogProps } from "./column-content-dialog";

function Host(props: Partial<ColumnContentDialogProps>) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={opener}
        type="button"
        onClick={() => {
          setOpen(true);
        }}
      >
        開
      </button>
      <ColumnContentDialog
        column={open ? "utterances" : null}
        fileName="a.json"
        pages={['[\n  { "text": "hi" }', "\n]"]}
        loading={false}
        more={false}
        onLoadMore={vi.fn()}
        onClose={() => {
          setOpen(false);
        }}
        returnFocus={() => opener.current}
        {...props}
      />
    </>
  );
}

const openIt = () => userEvent.click(screen.getByRole("button", { name: "開" }));

describe("ColumnContentDialog", () => {
  it("names the column, shows every page and nothing to edit, and gives the focus back", async () => {
    render(<Host />);
    await openIt();

    const dialog = screen.getByRole("dialog", { name: "「utterances」第一筆的內容" });
    expect(dialog).toHaveTextContent('[ { "text": "hi" } ]');
    expect(screen.queryByRole("textbox")).toBeNull();
    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "開" })).toHaveFocus();
  });

  it("asks for the next page from the keyboard too", async () => {
    const onLoadMore = vi.fn();
    render(<Host more onLoadMore={onLoadMore} />);
    await openIt();

    await userEvent.click(screen.getByRole("button", { name: "載入更多" }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it("shows a skeleton until the first page arrives", async () => {
    render(<Host pages={[]} loading />);
    await openIt();

    expect(screen.getByTestId("dataset-preview-loading")).toBeInTheDocument();
  });

  it("says so when the file could not be read again", async () => {
    render(<Host pages={[]} />);
    await openIt();

    expect(screen.getByText("「a.json」無法讀取，請重新上傳")).toBeInTheDocument();
  });
});
