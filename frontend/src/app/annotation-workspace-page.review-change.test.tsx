/**
 * Changing a review that was sent, on the real route
 * (annotation-review-submission 7.5; spec 04-02 §當事審核員重入爭議單位): it begins
 * with what he sent, stays in the workspace tab until it is sent, and is never
 * saved as a draft. MSW only drives the screen states.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  taskBody,
  taskData,
  taskHandler,
} from "@/features/annotation/annotation-list/annotation-fixtures.test-helper";
import {
  reviewSummaryDataHandler,
  unitsPageHandler,
} from "@/features/annotation/annotation-list/review/review-fixtures.test-helper";
import {
  FREE_TEXT,
  SINGLE,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  reviewBackend,
  reviewUrl,
  type ReviewBackend,
} from "@/features/annotation/annotation-workspace/review/review-fixtures.test-helper";
import {
  hasLosableReviews,
  pruneUnsavedReviews,
} from "@/features/annotation/annotation-workspace/review/unsaved-reviews";
import { server } from "@/test/msw-server";

import {
  DASHBOARD_PATH,
  LIST_PATH,
  currentRouter,
  currentUrl,
  openAt,
} from "./annotation-list-page.test-helper";

const CHANGE = "修改我的審核";
const CANCEL = "取消，維持原決策";
const SUBMIT = "送出審核";
let backend: ReviewBackend;

beforeEach(() => {
  backend = reviewBackend(2, 2);
  backend.outputTypes = [SINGLE, FREE_TEXT];
  for (const unit of backend.units) {
    unit.outputs = [
      ...unit.outputs,
      {
        outputType: FREE_TEXT.key,
        value: { text: "CANARY-原來的回答" },
        bypassed: false,
        bypassReason: "",
      },
    ];
  }
  // He has sent a review of the first unit: another label, and why.
  Object.assign(backend.unit(1), {
    state: "disputed",
    branch: "own_dispute",
    review: {
      version: 1,
      outputs: [
        {
          outputType: SINGLE.key,
          decision: "modify",
          reason: "CANARY-反諷",
          value: { paths: [["positive"]] },
          bypassed: false,
          bypassReason: "",
        },
        {
          outputType: FREE_TEXT.key,
          decision: "accept",
          reason: "",
          value: { text: "CANARY-原來的回答" },
          bypassed: false,
          bypassReason: "",
        },
      ],
    },
  });
  backend.submittedCount = 1;
  server.use(
    ...backend.handlers,
    taskHandler(() =>
      HttpResponse.json(
        taskBody(
          taskData({
            actingRole: "reviewer",
            itemCount: null,
            workStats: null,
            resumeDatasetItemId: null,
          }),
        ),
      ),
    ),
    unitsPageHandler({ items: [] }),
    reviewSummaryDataHandler(),
  );
});
afterEach(() => {
  pruneUnsavedReviews([]);
});

async function settled(ms = 60): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, ms)));
}
/** Opens his own review, and with `isChanging` begins to change it. */
async function open(isChanging = true): Promise<void> {
  openAt(reviewUrl(1));
  await screen.findByTestId("ws-review-submitted-card");
  await screen.findByTestId("ws-unit-list");
  await settled();
  if (isChanging) await click(CHANGE);
}
const click = (name: string) => userEvent.click(screen.getByRole("button", { name }));
const card = (index: number) => screen.getAllByTestId("ws-review-card")[index] ?? document.body;
const press = (name: string, index = 0) =>
  userEvent.click(within(card(index)).getByRole("button", { name }));
const isPressed = (name: string, index = 0) =>
  within(card(index)).getByRole("button", { name }).getAttribute("aria-pressed") === "true";
const dialog = () => screen.queryByRole("alertdialog");
const closeTab = () =>
  userEvent.click(screen.getByRole("button", { name: /^關閉 .*CANARY-任務甲/ }));

describe("修改我的審核", () => {
  it("帶出的是自己送出的, not the annotator's, whose answer stands above it", async () => {
    await open();

    expect(isPressed("修正")).toBe(true);
    expect(isPressed("positive")).toBe(true);
    expect(isPressed("通過", 1)).toBe(true);
    expect(within(card(0)).getByRole("textbox", { name: "理由（選填）" })).toHaveValue(
      "CANARY-反諷",
    );
    expect(within(card(0)).getByTestId("ws-original-answer")).toHaveTextContent("negative");
  });

  it("取消什麼都不寫: no request at all, and what he sent is there again", async () => {
    await open();
    const before = backend.asked.length;
    await press("negative");
    await press("通過");
    await click(CANCEL);
    await settled(700);

    expect(backend.asked).toHaveLength(before);
    expect(screen.getByTestId("ws-review-submitted-card")).toHaveTextContent("positive");
    expect(hasLosableReviews()).toBe(false);
    expect(screen.queryByRole("button", { name: SUBMIT })).toBeNull();
  });

  it("no draft is saved of it, whatever he changes", async () => {
    await open();
    await userEvent.type(
      within(card(0)).getByRole("textbox", { name: "理由（選填）" }),
      "，再補一句",
    );
    await press("無法裁決", 1);
    await press("negative");
    await settled(700);

    expect(backend.count("draft")).toBe(0);
    expect(screen.queryByTestId("ws-action-note")).toBeNull();
  });

  it("「A」 and 「B」 work, and the key that submits", async () => {
    await open();
    await userEvent.keyboard("b");
    expect([isPressed("無法裁決"), isPressed("無法裁決", 1)]).toEqual([true, true]);
    await press("negative");
    await userEvent.keyboard("a");
    expect([isPressed("通過"), isPressed("通過", 1)]).toEqual([true, true]);
    expect(screen.getByTestId("ws-review-submit-consequence")).toHaveTextContent("送出後即定稿");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");

    expect(await screen.findByTestId("ws-review-finalized-card")).toBeVisible();
    expect(backend.reviews()).toHaveLength(1);
    expect(backend.reviews()[0]?.reviewRevision).toBe("1");
    expect(backend.unit(1).review?.version).toBe(2);
    // He had reviewed the unit before, so his progress is what it was.
    expect(screen.getByTestId("ws-content-scroll")).toHaveTextContent(
      "我已送出審核 1 / 4 個審核單位",
    );
    await click("流程與目前狀態");
    expect(await screen.findByTestId("ws-flow-route")).toHaveTextContent(
      "審核員改判為全部通過後定稿",
    );
  });

  it("the keys do nothing before 「修改我的審核」 was pressed", async () => {
    await open(false);
    await userEvent.keyboard("a");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await settled();

    expect(backend.count("review")).toBe(0);
    expect(screen.getByTestId("ws-review-submitted-card")).toHaveTextContent("positive");
  });

  it("sent again as it was: nothing is written, and he goes on", async () => {
    await open();
    await click(SUBMIT);
    await screen.findByText("審核已送出");
    await waitFor(() => {
      expect(screen.getByTestId("entry-breadcrumb")).toHaveTextContent("審核單位 s-1 · 標記員2");
    });

    expect(backend.unit(1).review?.version).toBe(1);
  });
});

describe("改到一半", () => {
  it("換單位再回來還在", async () => {
    await open();
    await press("negative");
    await press("通過");
    await click("下一筆");
    await waitFor(() => {
      expect(screen.getByTestId("entry-breadcrumb")).toHaveTextContent("標記員2");
    });
    await screen.findAllByTestId("ws-review-card");
    await click("上一筆");
    await waitFor(() => {
      expect(screen.getByTestId("entry-breadcrumb")).toHaveTextContent("標記員1");
    });
    await screen.findByRole("button", { name: CANCEL });

    expect(isPressed("通過")).toBe(true);
    expect(isPressed("negative")).toBe(true);
  });

  it("改到一半關閉頁籤會問, and not while nothing is changed", async () => {
    await open();
    expect(hasLosableReviews()).toBe(false);
    await press("negative");
    await closeTab();
    expect(dialog()).toHaveTextContent("s-1 · 標記員1");
    await userEvent.click(within(dialog() ?? document.body).getByRole("button", { name: "取消" }));

    expect(isPressed("negative")).toBe(true);
    await click(CANCEL);
    await closeTab();
    expect(dialog()).toBeNull();
  });

  it("another window settled it meanwhile: he sees that, and what he changed is gone", async () => {
    await open();
    await press("negative");
    backend.reviewElsewhere(1, [{ decision: "accept" }, { decision: "accept" }]);
    await press("無法裁決");
    await click(SUBMIT);

    expect(await screen.findByText("這個單位已經在其他分頁送出審核，這次沒有寫入。")).toBeVisible();
    expect(await screen.findByTestId("ws-review-finalized-card")).toBeVisible();
    expect(hasLosableReviews()).toBe(false);
  });

  it("nothing is left to review, but another unit has changes: he is not taken away from them", async () => {
    Object.assign(backend.unit(3), { state: "finalized", branch: "finalized" });
    Object.assign(backend.unit(4), { state: "finalized", branch: "finalized" });
    await open();
    await press("negative");
    await click("下一筆");
    await waitFor(() => {
      expect(screen.getByTestId("entry-breadcrumb")).toHaveTextContent("標記員2");
    });
    await screen.findAllByTestId("ws-review-card");
    await press("無法裁決");
    await press("通過", 1);
    await settled();
    await click(SUBMIT);
    await screen.findByText("審核已送出");
    await settled();

    expect(currentUrl()).not.toContain(LIST_PATH);
    expect(hasLosableReviews()).toBe(true);
    expect(await screen.findByTestId("ws-review-submitted-card")).toBeVisible();
  });
});

describe("another window changed it meanwhile", () => {
  /** Goes to another workspace tab and back, so that the unit is read again. */
  async function awayAndBack(during: () => void): Promise<void> {
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await waitFor(() => {
      expect(screen.queryByTestId("ws-root")).toBeNull();
    });
    during();
    await userEvent.click(await screen.findByRole("tab", { name: /審核 CANARY-任務甲/ }));
    await screen.findByTestId("ws-unit-list");
    await settled();
  }

  it("his own review: the decisions of now, not the former ones", async () => {
    await open(false);
    await awayAndBack(() => {
      backend.reviewElsewhere(1, [{ decision: "bypass" }, { decision: "accept" }]);
    });

    const card = screen.getByTestId("ws-review-submitted-card");
    expect(card).toHaveTextContent("單一標籤：無法裁決");
    expect(card).not.toHaveTextContent("CANARY-反諷");
    // 「修改我的審核」 begins with them, too, and goes with their mark.
    await click(CHANGE);
    expect(isPressed("無法裁決")).toBe(true);
    await userEvent.keyboard("a");
    await click(SUBMIT);
    await screen.findByTestId("ws-review-finalized-card");
    expect(backend.reviews()[0]?.reviewRevision).toBe("2");
  });

  it("what he is changing stays whole", async () => {
    await open();
    await press("negative");
    await awayAndBack(() => {
      backend.reviewElsewhere(1, [{ decision: "bypass" }, { decision: "accept" }]);
    });

    expect(isPressed("negative")).toBe(true);
    expect(isPressed("修正")).toBe(true);
    expect(screen.queryByTestId("ws-review-submitted-card")).toBeNull();
  });

  it("the last unit is reviewed: the final card says that nothing is left, with the link", async () => {
    for (const n of [1, 2, 3])
      Object.assign(backend.unit(n), { state: "finalized", branch: "finalized" });
    openAt(reviewUrl(1));
    const card = within(await screen.findByTestId("ws-review-finalized-card"));
    expect(card.getByText("本任務你還有 1 個可處理的審核單位。")).toBeVisible();
    await screen.findByTestId("ws-unit-list");
    await awayAndBack(() => {
      backend.reviewElsewhere(4, [{ decision: "accept" }, { decision: "accept" }]);
    });

    const now = within(screen.getByTestId("ws-review-finalized-card"));
    expect(now.getByRole("link", { name: "回到審核清單" })).toBeVisible();
    expect(now.queryByText(/本任務你還有/)).toBeNull();
  });
});
