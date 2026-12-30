/**
 * The frame both left columns share, and how its rows are walked
 * (annotation-review-unit ui-design §左欄): the rows here are buttons, as the
 * reviewer's are; an annotator's links are tested with their own column.
 */
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { ListColumn } from "./list-column";
import { useRowList } from "./use-row-list";

const IDS = ["a", "b", "c"];
const reach = vi.fn();

function Rows() {
  const list = useRowList({ ids: IDS, reach }, "b");
  return (
    <div ref={list.listRef} onKeyDown={list.onKeyDown}>
      {IDS.map((id) => (
        <button key={id} type="button" ref={list.rowRef(id)} tabIndex={id === "b" ? 0 : -1}>
          {id}
        </button>
      ))}
    </div>
  );
}

it("walks rows of any element by their ids and asks for more at both ends", async () => {
  render(
    <ListColumn count="3 筆" queue={{ kind: "rows" }} skeleton={<p>骨架</p>}>
      <Rows />
    </ListColumn>,
  );
  expect(screen.getByRole("navigation", { name: "標記清單" })).toHaveTextContent("3 筆");
  expect(screen.queryByText("骨架")).toBeNull();

  await userEvent.tab();
  expect(screen.getByRole("button", { name: "b" })).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  expect(screen.getByRole("button", { name: "c" })).toHaveFocus();
  expect(reach).toHaveBeenLastCalledWith("after");
  await userEvent.keyboard("{Home}");
  expect(screen.getByRole("button", { name: "a" })).toHaveFocus();
  expect(reach).toHaveBeenLastCalledWith("before");
});

it("shows the skeleton it is given while the rows are read", () => {
  render(
    <ListColumn count={null} queue={{ kind: "loading" }} skeleton={<p>骨架</p>}>
      <p>列</p>
    </ListColumn>,
  );
  expect(screen.getByText("骨架")).toBeInTheDocument();
  expect(screen.queryByText("列")).toBeNull();
});

it("has the title its caller gives", () => {
  render(
    <ListColumn title="最終例外池" count="3 項" queue={{ kind: "loading" }} skeleton={<p>骨架</p>}>
      <Rows />
    </ListColumn>,
  );

  expect(screen.getByRole("navigation", { name: "最終例外池" })).toHaveTextContent("3 項");
  expect(screen.queryByText("標記清單")).toBeNull();
});
