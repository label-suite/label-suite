/**
 * What changing the account list's conditions leaves behind while the page
 * stays on screen (list-page-stays-mounted specs/user-management).
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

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

import { renderUserManagement } from "./render-user-management.test-helper";

const PATH = "/admin/user-management";

beforeEach(() => {
  server.use(http.get(CURRENT_SESSION_URL, () => HttpResponse.json(sessionBody(SAMPLE_ADMIN))));
});

/** The status filter. */
function statusFilter(): HTMLElement {
  return screen.getByRole("combobox", { name: "狀態篩選" });
}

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
    await user.selectOptions(statusFilter(), "active");
    expect(await screen.findByText("載入中")).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: MEMBER_ROW.name ?? "" })).toBeNull();

    down = false;
    await user.selectOptions(statusFilter(), "inactive");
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

  it("goes to the table once the rows are back", async () => {
    const { release } = serve();
    const user = userEvent.setup();
    const view = renderUserManagement({ url: `${PATH}?q=nobody` });
    const clear = await screen.findByRole("button", { name: "清除篩選" });

    clear.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => {
      expect(view.location()).toBe(PATH);
    });
    release();

    expect(await screen.findByRole("region", { name: "使用者列表" })).toHaveFocus();
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });

  it("stays where the person went while the rows were on their way", async () => {
    const { release } = serve();
    const user = userEvent.setup();
    renderUserManagement({ url: `${PATH}?q=nobody` });

    await user.click(await screen.findByRole("button", { name: "清除篩選" }));
    await user.click(screen.getByRole("searchbox"));
    release();

    expect(await screen.findByRole("region", { name: "使用者列表" })).toBeVisible();
    expect(screen.getByRole("searchbox")).toHaveFocus();
  });
});
