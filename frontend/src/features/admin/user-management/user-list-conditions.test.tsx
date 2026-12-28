/**
 * What changing the account list's conditions leaves behind while the page
 * stays on screen (list-page-stays-mounted specs/user-management).
 */
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { chooseFilter, filterButton } from "@/test/list-filters";
import { server } from "@/test/msw-server";
import { CURRENT_SESSION_URL, SAMPLE_ADMIN, sessionBody } from "@/test/session-fixtures";
import {
  DISABLED_ROW,
  MEMBER_ROW,
  SAMPLE_ROWS,
  USERS_URL,
  userErrorResponse,
  userPageBody,
} from "@/test/user-fixtures";

import { emptyClear, toolbarClear } from "./clear-buttons.test-helper";
import { renderUserManagement } from "./render-user-management.test-helper";

const PATH = "/admin/user-management";
const NO_MATCH = "找不到符合條件的使用者";

beforeEach(() => {
  server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(SAMPLE_ADMIN))));
});

describe("重查失敗後換條件", () => {
  it("reads the new conditions once the platform answers again", async () => {
    let down = false;
    server.use(
      http.get(CURRENT_SESSION_URL, () =>
        down
          ? userErrorResponse("DATABASE_UNAVAILABLE", 503)
          : HttpResponse.json(sessionBody(SAMPLE_ADMIN)),
      ),
      http.get(USERS_URL, ({ request }) => {
        if (down) return userErrorResponse("PERMISSION_DENIED", 403);
        const inactive = new URL(request.url).searchParams.get("status") === "inactive";
        return HttpResponse.json(userPageBody(inactive ? [DISABLED_ROW] : SAMPLE_ROWS));
      }),
    );
    const user = userEvent.setup();
    renderUserManagement();
    await screen.findByRole("cell", { name: MEMBER_ROW.name ?? "" });

    down = true;
    await chooseFilter("狀態", "啟用", user);
    expect(await screen.findByText("載入中")).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: MEMBER_ROW.name ?? "" })).toBeNull();

    down = false;
    await chooseFilter("狀態", "停用", user);
    expect(await screen.findByRole("cell", { name: DISABLED_ROW.name ?? "" })).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole("cell", { name: MEMBER_ROW.name ?? "" })).toBeNull();
    });
  });
});

describe("清除篩選後的焦點", () => {
  /** Every account without a keyword, none with one; the answer waits for `release`. */
  function serve(): { release: () => void } {
    let release: () => void = () => undefined;
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get(USERS_URL, async ({ request }) => {
        if (new URL(request.url).searchParams.get("q") !== null) {
          return HttpResponse.json(userPageBody([]));
        }
        await wait;
        return HttpResponse.json(userPageBody(SAMPLE_ROWS));
      }),
    );
    return { release };
  }

  it("goes to the empty search box at once from the button where the table goes", async () => {
    const { release } = serve();
    const user = userEvent.setup();
    const view = renderUserManagement({ url: `${PATH}?q=nobody` });
    await screen.findByText(NO_MATCH);

    emptyClear().focus();
    await user.keyboard("{Enter}");

    expect(screen.getByRole("searchbox")).toHaveFocus();
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(view.location()).toBe(PATH);
    release();

    await screen.findByRole("cell", { name: MEMBER_ROW.name ?? "" });
    expect(screen.getByRole("searchbox")).toHaveFocus();
  });

  it("goes there from the toolbar's button too, which goes away", async () => {
    server.use(http.get(USERS_URL, () => HttpResponse.json(userPageBody(SAMPLE_ROWS))));
    const user = userEvent.setup();
    const view = renderUserManagement({ url: `${PATH}?q=lin&status=active` });
    await screen.findByRole("cell", { name: MEMBER_ROW.name ?? "" });

    toolbarClear()?.focus();
    await user.keyboard("{Enter}");

    expect(screen.getByRole("searchbox")).toHaveFocus();
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(view.location()).toBe(PATH);
    expect(toolbarClear()).toBeNull();
  });

  it("stays where the person went while the rows were on their way", async () => {
    const { release } = serve();
    const user = userEvent.setup();
    renderUserManagement({ url: `${PATH}?q=nobody` });

    await screen.findByText(NO_MATCH);
    await user.click(emptyClear());
    act(() => {
      filterButton("狀態").focus();
    });
    release();

    await screen.findByRole("cell", { name: MEMBER_ROW.name ?? "" });
    expect(filterButton("狀態")).toHaveFocus();
  });
});

/** An answer the test lets go of when it wants to. */
function held(): { wait: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

describe("沒有結果之後換條件", () => {
  it("draws the skeleton until the new answer, after 「清除篩選」 and after another keyword", async () => {
    const all = held();
    const other = held();
    server.use(
      http.get(USERS_URL, async ({ request }) => {
        const q = new URL(request.url).searchParams.get("q");
        if (q === null) await all.wait;
        if (q === "other") await other.wait;
        return HttpResponse.json(userPageBody(q === null ? SAMPLE_ROWS : []));
      }),
    );
    const user = userEvent.setup();
    const view = renderUserManagement({ url: `${PATH}?q=nobody` });
    await screen.findByText(NO_MATCH);

    await user.clear(screen.getByRole("searchbox"));
    await user.type(screen.getByRole("searchbox"), "other");
    await waitFor(() => {
      expect(view.location()).toBe(`${PATH}?q=other`);
    });
    expect(screen.getByText("載入中")).toBeInTheDocument();
    expect(screen.queryByText(NO_MATCH)).toBeNull();
    other.release();

    await screen.findByText(NO_MATCH);
    await user.click(emptyClear());
    expect(screen.getByText("載入中")).toBeInTheDocument();
    expect(screen.queryByText(NO_MATCH)).toBeNull();
    all.release();

    expect(await screen.findByRole("cell", { name: MEMBER_ROW.name ?? "" })).toBeVisible();
  });
});

describe("載入失敗之後換條件", () => {
  it("draws the skeleton, not the rows from before the failure", async () => {
    const slow = held();
    server.use(
      http.get(USERS_URL, async ({ request }) => {
        const status = new URL(request.url).searchParams.get("status");
        if (status === "active") return userErrorResponse("DATABASE_UNAVAILABLE", 503);
        if (status === "inactive") await slow.wait;
        return HttpResponse.json(userPageBody(status === null ? [MEMBER_ROW] : [DISABLED_ROW]));
      }),
    );
    const user = userEvent.setup();
    renderUserManagement();
    await screen.findByRole("cell", { name: MEMBER_ROW.name ?? "" });
    await chooseFilter("狀態", "啟用", user);
    await screen.findByText("平台暫時沒有回應，請稍後再試。");

    await chooseFilter("狀態", "停用", user);
    expect(await screen.findByText("載入中")).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: MEMBER_ROW.name ?? "" })).toBeNull();
    slow.release();

    expect(await screen.findByRole("cell", { name: DISABLED_ROW.name ?? "" })).toBeVisible();
  });
});

describe("頁次超過時打字仍等停頓", () => {
  it("writes no keyword and says nothing about a match while the first page is on its way", async () => {
    const first = held();
    server.use(
      http.get(USERS_URL, async ({ request }) => {
        const search = new URL(request.url).searchParams;
        if (search.get("offset") !== "0") {
          return HttpResponse.json(userPageBody([], { total: 5, offset: 160 }));
        }
        if (search.get("q") === null) await first.wait;
        return HttpResponse.json(userPageBody([MEMBER_ROW]));
      }),
    );
    const user = userEvent.setup({ delay: 20 });
    const view = renderUserManagement({ url: `${PATH}?page=9` });
    await waitFor(() => {
      expect(view.location()).toBe(PATH);
    });

    for (const letter of "lin") {
      await user.type(screen.getByRole("searchbox"), letter);
      expect(view.location()).toBe(PATH);
      expect(screen.queryByText(NO_MATCH)).toBeNull();
      expect(screen.getByText("載入中")).toBeInTheDocument();
    }
    await waitFor(() => {
      expect(view.location()).toBe(`${PATH}?q=lin`);
    });
    expect(screen.getByRole("searchbox")).toHaveValue("lin");
    expect(await screen.findByRole("cell", { name: MEMBER_ROW.name ?? "" })).toBeVisible();
    first.release();
  });
});
