/**
 * Where focus goes when the read after a change of order fails (specs
 * user-management and task-members 「換排序時讀取失敗」).
 */
import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import type { ListSort } from "./list-sort";
import { useSortFocus, type SortRead } from "./use-sort-focus";

const NAME: ListSort = { column: "name", direction: "asc" };
const DATE: ListSort = { column: "date", direction: "desc" };

/** The state a test moves from outside: the read and the order in the URL. */
interface State {
  read: SortRead;
  sort: ListSort;
}

const retryOnPage = () => document.querySelector<HTMLElement>("[data-retry]");

/** A list that goes away when its read fails, as both users of the hook do. */
function setup() {
  let set: (state: State) => void = () => undefined;
  function List() {
    const [state, setState] = useState<State>({ read: "done", sort: DATE });
    set = setState;
    const watch = useSortFocus(state.read, state.sort, retryOnPage);
    return (
      <>
        <input aria-label="search" />
        {state.read === "failed" ? (
          <button key="retry" data-retry="">
            Retry
          </button>
        ) : (
          <button
            key="head"
            onClick={() => {
              watch(NAME);
            }}
          >
            head
          </button>
        )}
      </>
    );
  }
  render(<List />);
  const to = (read: SortRead, sort: ListSort) => {
    act(() => {
      set({ read, sort });
    });
  };
  const head = () => screen.getByRole("button", { name: "head" });
  /** Presses the head, which keeps the focus. */
  const choose = () => {
    act(() => {
      head().focus();
      head().click();
    });
  };
  return { to, choose, head, retry: () => screen.getByRole("button", { name: "Retry" }) };
}

describe("useSortFocus", () => {
  it("moves the focus to Retry when the head went away with the failed read", () => {
    const { to, choose, retry } = setup();
    choose();
    to("reading", NAME);
    to("failed", NAME);

    expect(retry()).toHaveFocus();
  });

  it("moves it as well when the failure is there in the render that has the new order", () => {
    const { to, choose, retry } = setup();
    choose();
    to("failed", NAME);

    expect(retry()).toHaveFocus();
  });

  it("leaves the focus on the head while the list stays", () => {
    const { to, choose, head } = setup();
    choose();
    to("reading", NAME);
    expect(head()).toHaveFocus();
    to("done", NAME);

    expect(head()).toHaveFocus();
  });

  it("leaves the focus where the person moved it meanwhile", () => {
    const { to, choose, retry } = setup();
    choose();
    to("reading", NAME);
    act(() => {
      screen.getByRole("textbox").focus();
    });
    to("failed", NAME);

    expect(retry()).toBeVisible();
    expect(screen.getByRole("textbox")).toHaveFocus();
  });

  it("moves nothing for a read that no change of order started", () => {
    const { to } = setup();
    to("reading", DATE);
    to("failed", DATE);

    expect(document.body).toHaveFocus();
  });

  it("moves nothing for a later read of an order that was read once", () => {
    const { to, choose } = setup();
    choose();
    to("reading", NAME);
    to("done", NAME);
    to("reading", NAME);
    to("failed", NAME);

    expect(document.body).toHaveFocus();
  });
});
