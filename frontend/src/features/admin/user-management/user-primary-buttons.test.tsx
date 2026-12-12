/**
 * The primary actions of the user management page use the `cta` button variant
 * (change primary-button-cta, spec user-management: 新增使用者, 新增表單與編輯表單的
 * 儲存). Only the variant is asserted here; the measured colours live in the PR.
 */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { server } from "@/test/msw-server";
import {
  ADMIN_ROW,
  INVITEE_ROW,
  MEMBER_ROW,
  USERS_URL,
  USER_URL,
  userPageBody,
} from "@/test/user-fixtures";

import { renderUserManagement } from "./render-user-management.test-helper";

function serveList(): void {
  server.use(
    http.get(USERS_URL, () =>
      HttpResponse.json(userPageBody([INVITEE_ROW, MEMBER_ROW, ADMIN_ROW])),
    ),
  );
}

describe("user management primary buttons", () => {
  it("新增使用者 uses the cta variant", async () => {
    serveList();
    renderUserManagement();
    await screen.findByRole("cell", { name: "Rachel Su" });

    expect(screen.getByRole("button", { name: "新增使用者" })).toHaveAttribute(
      "data-variant",
      "cta",
    );
  });

  it("the add form's 儲存 is cta and 取消 is not", async () => {
    serveList();
    const user = userEvent.setup();
    renderUserManagement();
    await screen.findByRole("cell", { name: "Rachel Su" });
    await user.click(screen.getByRole("button", { name: "新增使用者" }));

    const dialog = screen.getByRole("dialog", { name: "新增使用者" });
    expect(within(dialog).getByRole("button", { name: "儲存" })).toHaveAttribute(
      "data-variant",
      "cta",
    );
    expect(within(dialog).getByRole("button", { name: "取消" })).not.toHaveAttribute(
      "data-variant",
      "cta",
    );
  });

  it("the edit form's 儲存 is cta, and a second click while sending sends nothing", async () => {
    serveList();
    let puts = 0;
    server.use(
      http.put(USER_URL, () => {
        puts += 1;
        return new Promise<Response>(() => undefined);
      }),
    );
    const user = userEvent.setup();
    renderUserManagement();
    await screen.findByRole("cell", { name: "Alex Wang" });
    await user.click(screen.getByRole("button", { name: "編輯 Alex Wang" }));

    const dialog = screen.getByRole("dialog", { name: "編輯使用者" });
    const save = within(dialog).getByRole("button", { name: "儲存" });
    expect(save).toHaveAttribute("data-variant", "cta");
    expect(within(dialog).getByRole("button", { name: "取消" })).not.toHaveAttribute(
      "data-variant",
      "cta",
    );

    await user.click(save);
    await waitFor(() => {
      expect(save).toHaveAttribute("aria-busy", "true");
    });
    expect(save).toHaveAttribute("aria-disabled", "true");
    await user.click(save);
    expect(puts).toBe(1);
  });
});
