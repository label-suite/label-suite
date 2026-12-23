/**
 * Where focus goes after an action on a list (annotation-list-shell ui-design
 * §狀態管理, §響應式與 a11y). A request belongs to the address its action leads to:
 * it survives the short unmount of the page when the address changes, is served
 * by the first mount under that address, and ends under any other address.
 */
import { act, render, screen } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearListFocus,
  peekListFocus,
  requestListFocusAt,
  takeListFocus,
  useRestoreListFocus,
} from "./list-focus";

afterEach(() => {
  clearListFocus();
});

/** The elements a target names. */
function find(target: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-focus="${target}"]`);
}

/** A part of a list that serves the targets it is given. */
function Part({
  accepts = () => true,
  ready = true,
}: {
  accepts?: (t: string) => boolean;
  ready?: boolean;
}) {
  useRestoreListFocus({ key: "list-a", accepts, find, ready });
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

/** Lets a test move the router. */
function Go({ to }: { to: string }) {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={() => {
        void navigate(to);
      }}
    >
      go {to}
    </button>
  );
}

/** Where the router is. */
function Here() {
  const location = useLocation();
  return <output>{`${location.pathname}${location.search}`}</output>;
}

describe("a request that stays where it was made", () => {
  it("is served at once by a part that is on screen, and only once", () => {
    render(
      <MemoryRouter initialEntries={["/list"]}>
        <Part />
      </MemoryRouter>,
    );

    act(() => {
      requestListFocusAt("list-a", "page-2", "/list", { stay: true });
    });

    expect(screen.getByRole("button", { name: "2" })).toHaveFocus();
    expect(takeListFocus("list-a")).toBeNull();
  });

  it("waits while the part is not ready, and is served when it is", () => {
    const view = render(
      <MemoryRouter initialEntries={["/list"]}>
        <Part ready={false} />
      </MemoryRouter>,
    );
    act(() => {
      requestListFocusAt("list-a", "title", "/list", { stay: true });
    });
    expect(document.body).toHaveFocus();

    view.rerender(
      <MemoryRouter initialEntries={["/list"]}>
        <Part ready />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "Task" })).toHaveFocus();
  });

  it("is dropped when the element is not there once the part is ready", () => {
    render(
      <MemoryRouter initialEntries={["/list"]}>
        <Part />
      </MemoryRouter>,
    );

    act(() => {
      requestListFocusAt("list-a", "nowhere", "/list", { stay: true });
    });

    expect(document.body).toHaveFocus();
    expect(peekListFocus("list-a")).toBeNull();
  });
});

describe("two parts of one list sharing a key", () => {
  it("leaves a request alone that it does not accept, so the part that does can take it", () => {
    render(
      <MemoryRouter initialEntries={["/list"]}>
        <Part accepts={(target) => target === "other"} />
        <Part accepts={(target) => target.startsWith("page")} />
      </MemoryRouter>,
    );

    act(() => {
      requestListFocusAt("list-a", "page-2", "/list", { stay: true });
    });

    expect(screen.getAllByRole("button", { name: "2" })[0]).toHaveFocus();
  });

  it("keeps a request for a target no part accepts, for a part that mounts later", () => {
    render(
      <MemoryRouter initialEntries={["/list"]}>
        <Part accepts={() => false} />
      </MemoryRouter>,
    );

    act(() => {
      requestListFocusAt("list-a", "title", "/list", { stay: true });
    });

    expect(peekListFocus("list-a")).toBe("title");
  });
});

describe("a request that leads to another address", () => {
  /** A page that is taken down for a moment and put up again when the address changes, as the tabs do. */
  function Tabs({ ready = true }: { ready?: boolean }) {
    const { pathname, search } = useLocation();
    const url = `${pathname}${search}`;
    const [shown, setShown] = useState(url);
    if (shown !== url) setShown(url);
    // The page is not there during the render that follows the change.
    return <PageAt key={shown} ready={ready} />;
  }
  function PageAt({ ready }: { ready: boolean }) {
    const [up, setUp] = useState(false);
    // Put up again one commit after it was taken down.
    if (!up)
      queueMicrotask(() => {
        setUp(true);
      });
    return up ? <Part ready={ready} /> : null;
  }

  it("survives the page being taken down and put up again, and is served by the first mount under that address", async () => {
    render(
      <MemoryRouter initialEntries={["/list?page=1"]}>
        <Tabs />
        <Go to="/list?page=2" />
        <Here />
      </MemoryRouter>,
    );
    await screen.findByRole("button", { name: "2" });

    act(() => {
      requestListFocusAt("list-a", "page-2", "/list?page=1", { to: "/list?page=2" });
    });
    expect(peekListFocus("list-a")).toBe("page-2");
    act(() => {
      screen.getByRole("button", { name: "go /list?page=2" }).click();
    });

    expect(await screen.findByRole("button", { name: "2" })).toHaveFocus();
    expect(peekListFocus("list-a")).toBeNull();
  });

  it("is served only under the exact address it names: under another one the focus is never moved, and the request ends", () => {
    const moved = vi.spyOn(HTMLElement.prototype, "focus");
    render(
      <MemoryRouter initialEntries={["/list?page=1"]}>
        <Part />
        <Go to="/list?page=3" />
        <Go to="/list?page=2" />
      </MemoryRouter>,
    );
    act(() => {
      requestListFocusAt("list-a", "page-2", "/list?page=1", { to: "/list?page=2" });
    });
    // Not served where it was made, and not at all yet.
    expect(moved).not.toHaveBeenCalled();
    expect(peekListFocus("list-a")).toBe("page-2");

    // The person goes to page 3 before page 2 is up: the request ends without a single focus.
    act(() => {
      screen.getByRole("button", { name: "go /list?page=3" }).click();
    });
    expect(peekListFocus("list-a")).toBeNull();
    act(() => {
      screen.getByRole("button", { name: "go /list?page=2" }).click();
    });

    expect(moved).not.toHaveBeenCalled();
    expect(document.body).toHaveFocus();
    moved.mockRestore();
  });
});

describe("the window has lost the focus", () => {
  it("does not serve the request, and ends it, while the person is in the address bar or another tab", () => {
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    render(
      <MemoryRouter initialEntries={["/list"]}>
        <Part />
      </MemoryRouter>,
    );

    act(() => {
      requestListFocusAt("list-a", "page-2", "/list", { stay: true });
    });

    expect(document.body).toHaveFocus();
    expect(peekListFocus("list-a")).toBeNull();
    hasFocus.mockRestore();
  });

  it("serves it while the window has the focus", () => {
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    render(
      <MemoryRouter initialEntries={["/list"]}>
        <Part />
      </MemoryRouter>,
    );

    act(() => {
      requestListFocusAt("list-a", "page-2", "/list", { stay: true });
    });

    expect(screen.getByRole("button", { name: "2" })).toHaveFocus();
    hasFocus.mockRestore();
  });
});

describe("the person has moved the focus", () => {
  it("keeps it: the request is not served and ends", () => {
    render(
      <MemoryRouter initialEntries={["/list"]}>
        <Part ready={false} />
        <input aria-label="elsewhere" />
      </MemoryRouter>,
    );
    act(() => {
      requestListFocusAt("list-a", "page-2", "/list", { stay: true });
    });
    screen.getByLabelText("elsewhere").focus();

    render(
      <MemoryRouter initialEntries={["/list"]}>
        <Part ready />
      </MemoryRouter>,
    );

    expect(screen.getByLabelText("elsewhere")).toHaveFocus();
    expect(peekListFocus("list-a")).toBeNull();
  });
});
