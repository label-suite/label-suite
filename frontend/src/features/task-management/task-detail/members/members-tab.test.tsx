/**
 * The member management tab (spec task-members 「成員管理的載入中、載入失敗與
 * 沒有未儲存變更」「成員管理分頁由上而下是加入成員、目前成員清單與審核指派」):
 * the skeleton with one 「載入中」, its own load error with the page's Retry,
 * a lost permission handed to the page, and the cards once read.
 */
import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { server } from "@/test/msw-server";

import { taskData } from "../task-detail-fixtures.test-helper";
import {
  envelope,
  memberError,
  memberUrl,
  overviewData,
  renderMembers,
} from "./member-fixtures.test-helper";
import { MembersTab } from "./members-tab";

function setup() {
  const onRetry = vi.fn();
  const onAccessLoss = vi.fn();
  const view = renderMembers(
    <MembersTab task={taskData()} onRetry={onRetry} onAccessLoss={onAccessLoss} notify={vi.fn()} />,
  );
  return { ...view, onRetry, onAccessLoss };
}

describe("MembersTab", () => {
  it("shows the skeleton with one 載入中 and no member data before the read answers", async () => {
    server.use(
      http.get(memberUrl("task-member-overview"), () =>
        HttpResponse.json(envelope(overviewData())),
      ),
    );
    setup();

    expect(screen.getByRole("status")).toHaveTextContent("載入中");
    expect(document.body.textContent).not.toMatch(/王小明|@example\.com/);
    expect(await screen.findByRole("region", { name: "加入成員" })).toBeInTheDocument();
  });

  it("shows the tab's load error and the page's Retry", async () => {
    server.use(
      http.get(memberUrl("task-member-overview"), () => memberError(500, "INTERNAL_ERROR")),
    );
    const { user, onRetry } = setup();

    expect(await screen.findByText("這個分頁載入失敗")).toBeInTheDocument();
    expect(screen.getByText("其他分頁仍然可以使用。重試會重新載入整個頁面。")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重試" }));
    expect(onRetry).toHaveBeenCalled();
  });

  it("hands a refused read to the page with no Retry of its own", async () => {
    server.use(
      http.get(memberUrl("task-member-overview"), () => memberError(403, "PERMISSION_DENIED")),
    );
    const { onAccessLoss } = setup();

    await waitFor(() => {
      expect(onAccessLoss).toHaveBeenCalled();
    });
    expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
  });

  it("draws the three cards from top to bottom once read", async () => {
    server.use(
      http.get(memberUrl("task-member-overview"), () =>
        HttpResponse.json(envelope(overviewData())),
      ),
    );
    setup();

    await screen.findByRole("region", { name: "加入成員" });
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "加入成員",
      "目前成員清單",
      "審核指派",
    ]);
  });
});
