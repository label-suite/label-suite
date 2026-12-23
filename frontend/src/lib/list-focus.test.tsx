/**
 * Where focus goes after a page change or a task pick (annotation-list-shell
 * ui-design §狀態管理, §響應式與 a11y): the answer is kept in memory, not in the
 * component, because changing the URL mounts the page again.
 */
import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { clearListFocus, requestListFocus, takeListFocus, useRestoreListFocus } from "./list-focus";

afterEach(() => {
  clearListFocus();
});

interface ListProps {
  /** The key the list asks under. */
  focusKey: string;
  /** Whether the list has what it needs on screen. */
  ready?: boolean;
}

/** A list that takes back the focus it was asked to. */
function List({ focusKey, ready = true }: ListProps) {
  useRestoreListFocus({
    key: focusKey,
    accepts: () => true,
    find: (target) => document.querySelector<HTMLElement>(`[data-focus="${target}"]`),
    ready,
  });
  return (
    <div>
      <button type="button" data-focus="page-2">
        2
      </button>
      <h2 tabIndex={-1} data-focus="title">
        Task
      </h2>
    </div>
  );
}

describe("requestListFocus and takeListFocus", () => {
  it("hands a request over once", () => {
    requestListFocus("list-a", "page-2");

    expect(takeListFocus("list-a")).toBe("page-2");
    expect(takeListFocus("list-a")).toBeNull();
  });

  it("keeps requests of two lists apart, and the newer one wins on one key", () => {
    requestListFocus("list-a", "page-2");
    requestListFocus("list-b", "title");
    requestListFocus("list-a", "title");

    expect(takeListFocus("list-b")).toBe("title");
    expect(takeListFocus("list-a")).toBe("title");
  });

  it("forgets every request when cleared", () => {
    requestListFocus("list-a", "page-2");
    clearListFocus();

    expect(takeListFocus("list-a")).toBeNull();
  });
});

describe("useRestoreListFocus", () => {
  it("focuses the element a request names when the page mounts again", () => {
    requestListFocus("list-a", "page-2");

    render(<List focusKey="list-a" />);

    expect(screen.getByRole("button", { name: "2" })).toHaveFocus();
  });

  it("does not take focus without a request, or for another list's request", () => {
    requestListFocus("list-b", "title");

    render(<List focusKey="list-a" />);

    expect(document.body).toHaveFocus();
    expect(takeListFocus("list-b")).toBe("title");
  });

  it("waits until the list is ready, then takes focus once", () => {
    requestListFocus("list-a", "title");
    function Wrapper() {
      const [ready, setReady] = useState(false);
      return (
        <>
          <button
            type="button"
            onClick={() => {
              setReady(true);
            }}
          >
            ready
          </button>
          <List focusKey="list-a" ready={ready} />
        </>
      );
    }
    render(<Wrapper />);
    expect(screen.getByRole("heading", { name: "Task" })).not.toHaveFocus();

    screen.getByRole("button", { name: "ready" }).click();

    return screen.findByRole("heading", { name: "Task" }).then((heading) => {
      expect(heading).toHaveFocus();
      expect(takeListFocus("list-a")).toBeNull();
    });
  });

  it("drops the request when the element is not there", () => {
    requestListFocus("list-a", "nowhere");

    render(<List focusKey="list-a" />);

    expect(document.body).toHaveFocus();
    expect(takeListFocus("list-a")).toBeNull();
  });
});

describe("a request made while the list is on screen (no new mount)", () => {
  it("focuses the element at once, without the list being mounted again", () => {
    render(<List focusKey="list-a" />);
    expect(document.body).toHaveFocus();

    act(() => {
      requestListFocus("list-a", "page-2");
    });

    expect(screen.getByRole("button", { name: "2" })).toHaveFocus();
    expect(takeListFocus("list-a")).toBeNull();
  });

  it("keeps a request while the list is not ready, and takes it when it is", () => {
    function Late({ show }: { show: boolean }) {
      useRestoreListFocus({
        key: "list-a",
        accepts: () => true,
        find: (target) => document.querySelector<HTMLElement>(`[data-focus="${target}"]`),
        ready: show,
      });
      return show ? (
        <button type="button" data-focus="page-3">
          3
        </button>
      ) : null;
    }
    const view = render(<Late show={false} />);

    act(() => {
      requestListFocus("list-a", "page-3");
    });
    expect(document.body).toHaveFocus();
    view.rerender(<Late show />);

    expect(screen.getByRole("button", { name: "3" })).toHaveFocus();
  });

  it("drops a same-mount request when the list goes away, so it cannot fire when the person comes back", () => {
    function Page() {
      useRestoreListFocus({
        key: "list-a",
        accepts: () => true,
        find: (target) => document.querySelector<HTMLElement>(`[data-focus="${target}"]`),
        ready: false,
        sameMount: (target) => target.startsWith("page:"),
      });
      return null;
    }
    const view = render(<Page />);
    act(() => {
      requestListFocus("list-a", "page:3");
      requestListFocus("list-b", "title");
    });

    view.unmount();

    expect(takeListFocus("list-a")).toBeNull();
    // A request meant for the next mount stays.
    expect(takeListFocus("list-b")).toBe("title");
  });
});

describe("two parts of one list sharing a key", () => {
  it("leaves a request alone that it does not accept, so the part that does can take it", () => {
    function Card() {
      useRestoreListFocus({
        key: "list-a",
        accepts: (target) => target === "title",
        find: () => null,
      });
      return null;
    }
    function Bar() {
      useRestoreListFocus({
        key: "list-a",
        accepts: (target) => target.startsWith("page:"),
        find: (target) => document.querySelector<HTMLElement>(`[data-focus="${target}"]`),
      });
      return (
        <button type="button" data-focus="page:2">
          2
        </button>
      );
    }
    render(
      <>
        <Card />
        <Bar />
      </>,
    );

    act(() => {
      requestListFocus("list-a", "page:2");
    });

    expect(screen.getByRole("button", { name: "2" })).toHaveFocus();
  });

  it("keeps a request for a target no part accepts, for a part that mounts later", () => {
    function Card() {
      useRestoreListFocus({ key: "list-a", accepts: () => false, find: () => null });
      return null;
    }
    render(<Card />);

    act(() => {
      requestListFocus("list-a", "title");
    });

    expect(takeListFocus("list-a")).toBe("title");
  });
});
