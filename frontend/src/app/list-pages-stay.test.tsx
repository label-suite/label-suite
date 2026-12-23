/**
 * The list pages in the real router, guards and shell while their conditions
 * change (list-page-stays-mounted specs): the page is not drawn anew, so the
 * search box is the same element with every letter and the focus, and the old
 * rows stay until the answer for the last conditions is there. MSW only
 * drives the screens; the typing pauses between two letters for longer than
 * the search waits, and goes on only once the address has changed.
 */
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { clearWorkspaceTabs, dismissToast } from "@/features/app-shell";
import {
  accessHandler,
  catalogHandler,
  listHandler,
  pageBody,
  taskItem,
} from "@/features/task-management/task-list/task-list-fixtures.test-helper";
import { TASK_LIST_HREF } from "@/lib/route-paths";
import { server } from "@/test/msw-server";
import { SPEC_MEMBER, authOptionsHandler, signedInHandler } from "@/test/session-fixtures";

import { App } from "./app";
import { createQueryClient } from "./query-client";
import { createAppRouter, type AppRouter } from "./router";

let router: AppRouter | undefined;
let observer: MutationObserver | undefined;

/** Opens `path` in a fresh browser tab, through the real router. */
function openAt(path: string): AppRouter {
  window.history.replaceState(null, "", path);
  router = createAppRouter();
  render(<App router={router} queryClient={createQueryClient()} />);
  return router;
}

/** The current query as parameters. */
function query(): URLSearchParams {
  return new URLSearchParams(router?.state.location.search);
}

/** Notes whether any of `texts` is in the document at any time from now on. */
function watch(...texts: string[]): () => string[] {
  const seen = new Set<string>();
  const check = () => {
    const shown = document.body.textContent;
    for (const text of texts) if (shown.includes(text)) seen.add(text);
  };
  check();
  observer = new MutationObserver(check);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  return () => {
    check();
    return [...seen];
  };
}

/** A person at the keyboard: a short gap after every key. */
function typist() {
  return userEvent.setup({ delay: 20 });
}

/** An answer the test lets go of when it wants to. */
function held(): { wait: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

beforeEach(() => {
  server.use(signedInHandler(SPEC_MEMBER), authOptionsHandler());
});

afterEach(() => {
  observer?.disconnect();
  observer = undefined;
  cleanup();
  dismissToast();
  router?.dispose();
  router = undefined;
  document.title = "";
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
  clearWorkspaceTabs();
});

describe("the task list", () => {
  const NEWS = taskItem({ name: "news item review" });
  const OTHER = taskItem({ name: "sentiment" });

  /** Serves the tasks whose name holds the keyword, after `before` for that keyword. */
  function serve(before: (keyword: string) => Promise<void> | undefined = () => undefined) {
    const list = listHandler(async (request) => {
      const keyword = new URL(request.url).searchParams.get("keyword") ?? "";
      await before(keyword);
      const items = [NEWS, OTHER].filter((task) => task.name.includes(keyword));
      return HttpResponse.json(pageBody({ items }));
    });
    server.use(catalogHandler(), accessHandler(true), list);
    return list;
  }

  it("打字時頁面留著: every letter and the focus stay, over a pause and a space", async () => {
    const slow = held();
    serve((keyword) => (keyword === "" ? undefined : slow.wait));
    const user = typist();
    openAt(TASK_LIST_HREF);
    await screen.findByRole("link", { name: OTHER.name });
    const seen = watch("載入中");
    const box = screen.getByRole("searchbox");

    await user.click(box);
    await user.keyboard("news ");
    await waitFor(() => {
      expect(query().get("keyword")).toBe("news");
    });
    await user.keyboard("item");
    expect(screen.getByRole("searchbox")).toBe(box);
    expect(box).toHaveValue("news item");
    expect(box).toHaveFocus();
    // The answer is on its way: the old rows are there and say so.
    expect(screen.getByRole("link", { name: OTHER.name })).toBeVisible();
    expect(screen.getByRole("table")).toHaveAttribute("aria-busy", "true");

    await waitFor(() => {
      expect(query().get("keyword")).toBe("news item");
    });
    slow.release();
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: OTHER.name })).toBeNull();
    });
    expect(screen.getByRole("link", { name: NEWS.name })).toBeVisible();
    expect(screen.getByRole("searchbox")).toBe(box);
    expect(box).toHaveValue("news item");
    expect(box).toHaveFocus();
    expect(seen()).toEqual([]);
    expect(screen.getAllByRole("tab")).toHaveLength(1);
  });

  it("draws only the answer for the last conditions, whichever comes first", async () => {
    const first = held();
    const last = held();
    serve((keyword) => (keyword === "s" ? first.wait : keyword === "se" ? last.wait : undefined));
    const user = typist();
    openAt(TASK_LIST_HREF);
    await screen.findByRole("link", { name: NEWS.name });

    await user.type(screen.getByRole("searchbox"), "s");
    await waitFor(() => {
      expect(query().get("keyword")).toBe("s");
    });
    await user.keyboard("e");
    await waitFor(() => {
      expect(query().get("keyword")).toBe("se");
    });
    last.release();
    await waitFor(() => {
      expect(screen.queryByRole("link", { name: NEWS.name })).toBeNull();
    });
    first.release();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(screen.queryByRole("link", { name: NEWS.name })).toBeNull();
    expect(screen.getByRole("link", { name: OTHER.name })).toBeVisible();
    expect(screen.getByRole("searchbox")).toHaveValue("se");
  });

  it("用鍵盤換到最後一頁: the old rows stay until the page is there, focus on its number", async () => {
    const slow = held();
    server.use(
      catalogHandler(),
      accessHandler(true),
      listHandler(async (request) => {
        const second = new URL(request.url).searchParams.get("offset") === "20";
        if (second) await slow.wait;
        return HttpResponse.json(
          pageBody({ items: [second ? OTHER : NEWS], total: 21, offset: second ? 20 : 0 }),
        );
      }),
    );
    const user = typist();
    openAt(TASK_LIST_HREF);
    await screen.findByRole("link", { name: NEWS.name });
    const seen = watch("載入中");

    screen.getByRole("button", { name: "下一頁" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => {
      expect(query().get("page")).toBe("2");
    });
    expect(screen.getByRole("link", { name: NEWS.name })).toBeVisible();
    slow.release();

    expect(await screen.findByRole("link", { name: OTHER.name })).toBeVisible();
    const pages = within(screen.getByRole("navigation", { name: "分頁" }));
    expect(pages.getByRole("button", { name: "下一頁" })).toBeDisabled();
    expect(pages.getByRole("button", { name: "2" })).toHaveFocus();
    expect(seen()).toEqual([]);
  });
});
