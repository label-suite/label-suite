/**
 * From a press to its result for 「退回草稿」, 「標記完成」 and 「重試計算」 (spec
 * task-lifecycle 「三個動作送出中只送一次並顯示結果」, 「三個動作沒有成功時說明
 * 原因」; ui-design §狀態管理): what is sent, when, and what is kept. What the
 * page shows is overview-tab's; MSW answers.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { HttpResponse } from "msw";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TaskOverviewData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import type { ToastNotice } from "@/components/ui/toast";
import { server } from "@/test/msw-server";

import { settingsEditKey } from "../settings/settings-edit-store";
import { TASK_ID, getTaskHandler, taskData } from "../task-detail-fixtures.test-helper";
import {
  closureData,
  closureHandler,
  cycleData,
  draftOption,
  draftOverview,
  officialOption,
  officialOverview,
  overviewError,
  overviewHandler,
  publicationHandler,
  retryData,
  retryHandler,
  roundData,
  sentBackCycle,
  waitingOverview,
} from "./overview-fixtures.test-helper";
import { getPublishWork, prunePublishWork, type LifecycleAction } from "./publish-store";
import { useLifecycleFlow } from "./use-lifecycle-flow";
import { usePublishFlow } from "./use-publish-flow";
import { useTaskOverview } from "./use-task-overview";

const KEY = settingsEditKey("tab-1", TASK_ID);
const REASON = "測試用的退回原因";
const FAILED = waitingOverview({ rounds: [roundData({ iaaStatus: "failed" })] });
const PENDING = waitingOverview({ rounds: [roundData({ iaaStatus: "pending" })] });
const SENT_BACK = draftOverview({ cycles: [sentBackCycle(REASON)], rounds: [roundData()] });
const COMPLETED = officialOverview({
  status: "completed",
  progress: null,
  cycles: [cycleData({ closeReason: "completed" })],
});

interface Answers {
  closures?: Parameters<typeof closureHandler>;
  retries?: Parameters<typeof retryHandler>;
}

/** Both flows of the card, as the overview holds them, once the first overview was read. */
async function setup(
  overviews: [TaskOverviewData, ...(TaskOverviewData | Response)[]],
  { closures = [closureData()], retries = [retryData()] }: Answers = {},
) {
  const closure = closureHandler(...closures);
  const retry = retryHandler(...retries);
  const publication = publicationHandler();
  server.use(
    closure.handler,
    retry.handler,
    publication.handler,
    overviewHandler(...overviews).handler,
    getTaskHandler(taskData()).handler,
  );
  const client = createQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const notify = vi.fn<(notice: ToastNotice) => void>();
  const view = renderHook(
    () => {
      const { overview } = useTaskOverview(TASK_ID);
      return {
        overview,
        lifecycle: useLifecycleFlow(KEY, TASK_ID, overview, notify),
        publish: usePublishFlow(KEY, TASK_ID, overview, notify),
      };
    },
    { wrapper },
  );
  await waitFor(() => {
    expect(view.result.current.overview).not.toBeNull();
  });
  const lifecycle = () => view.result.current.lifecycle;
  return {
    view,
    lifecycle,
    publish: () => view.result.current.publish,
    messages: () => notify.mock.calls.map(([notice]) => notice.message),
    closures: closure.sent,
    retries: retry.sent,
    publications: publication.sent,
    start: (action: LifecycleAction) => {
      act(() => {
        lifecycle().start(action);
      });
    },
    type: (reason: string) => {
      act(() => {
        lifecycle().changeReason(reason);
      });
    },
    submit: () => act(() => lifecycle().submitReason()),
    idle: () =>
      waitFor(() => {
        expect(getPublishWork(KEY).sending).toBeNull();
      }),
  };
}

afterEach(() => {
  prunePublishWork([]);
});

describe("what is sent", () => {
  it("a return to draft only once it is confirmed, trimmed, for the cycle and round on screen", async () => {
    const flow = await setup([waitingOverview(), SENT_BACK]);

    flow.start("returned_to_draft");
    flow.type(`  ${REASON}\n`);
    expect(flow.lifecycle().reason).toBe(`  ${REASON}\n`);
    expect(flow.closures()).toEqual([]);
    await flow.submit();

    expect(flow.closures()).toEqual([
      { kind: "returned_to_draft", cycleNo: 1, roundNo: 1, reason: REASON },
    ]);
    expect(flow.lifecycle().reason).toBeNull();
    expect(flow.messages()).toEqual(["任務已退回草稿"]);
  });

  it("an empty reason as an empty string", async () => {
    const flow = await setup([waitingOverview(), SENT_BACK]);

    flow.start("returned_to_draft");
    flow.type("   ");
    await flow.submit();

    expect(flow.closures()).toMatchObject([{ reason: "" }]);
  });

  it("a completion at once", async () => {
    const flow = await setup([officialOverview(), COMPLETED], {
      closures: [closureData({ kind: "completed", status: "completed" })],
    });

    flow.start("completed");
    await flow.idle();

    expect(flow.closures()).toEqual([{ kind: "completed", cycleNo: 1, roundNo: 1, reason: "" }]);
    expect(flow.messages()).toEqual(["任務已標記完成"]);
  });

  it("a retry at once, and says nothing about a success", async () => {
    const flow = await setup([FAILED, PENDING]);

    flow.start("iaa_retry");
    await flow.idle();

    expect(flow.retries()).toEqual([{ cycleNo: 1, roundNo: 1 }]);
    expect(flow.messages()).toEqual([]);
  });
});

describe("one at a time", () => {
  it("連按兩次只送一次, and nothing else is sent with it", async () => {
    const flow = await setup([FAILED, PENDING]);

    act(() => {
      flow.lifecycle().start("iaa_retry");
      flow.lifecycle().start("iaa_retry");
      flow.lifecycle().start("returned_to_draft");
      flow.publish().start(officialOption());
    });
    expect(flow.lifecycle().reason).toBeNull();
    await flow.idle();

    expect(flow.retries()).toHaveLength(1);
    expect(flow.closures()).toEqual([]);
    expect(flow.publications()).toEqual([]);
  });

  it("confirming twice sends one return to draft", async () => {
    const flow = await setup([waitingOverview(), SENT_BACK]);
    flow.start("returned_to_draft");

    await act(() =>
      Promise.all([flow.lifecycle().submitReason(), flow.lifecycle().submitReason()]),
    );

    expect(flow.closures()).toHaveLength(1);
  });

  it("no action starts while a publication is out", async () => {
    const flow = await setup([draftOverview()]);

    act(() => {
      flow.publish().start(draftOption());
      flow.lifecycle().start("returned_to_draft");
      flow.lifecycle().start("completed");
    });
    await flow.idle();

    expect(flow.publications()).toHaveLength(1);
    expect(flow.closures()).toEqual([]);
  });
});

describe("回應弄丟後再按一次", () => {
  it.each<[LifecycleAction, TaskOverviewData, TaskOverviewData, string[]]>([
    ["completed", officialOverview(), COMPLETED, ["任務已標記完成"]],
    ["iaa_retry", FAILED, PENDING, []],
  ])(
    "%s that took effect is a success, and is not sent twice",
    async (action, before, after, messages) => {
      const flow = await setup([before, after], {
        closures: [HttpResponse.error()],
        retries: [HttpResponse.error()],
      });

      flow.start(action);
      await flow.idle();

      await waitFor(() => {
        expect(flow.view.result.current.overview).toEqual(after);
      });
      expect(flow.messages()).toEqual(messages);
      expect([...flow.closures(), ...flow.retries()]).toHaveLength(1);
    },
  );

  it("a return to draft, with the same reason", async () => {
    const flow = await setup([waitingOverview(), SENT_BACK], {
      closures: [overviewError(409, "TASK_LIFECYCLE_STATE_CHANGED")],
    });
    flow.start("returned_to_draft");
    flow.type(REASON);

    await flow.submit();

    expect(flow.messages()).toEqual(["任務已退回草稿"]);
    expect(flow.lifecycle().reason).toBeNull();
  });
});

describe("the open dialog", () => {
  it("沒有收到結果: keeps the reason, and pressing again sends the same", async () => {
    const flow = await setup([waitingOverview()], {
      closures: [HttpResponse.error(), closureData()],
    });
    flow.start("returned_to_draft");
    flow.type(REASON);

    await flow.submit();
    expect(flow.lifecycle().reason).toBe(REASON);
    expect(flow.messages()).toEqual(["沒有收到退回草稿的結果。請再按一次，不會重複退回。"]);
    await flow.submit();

    expect(flow.closures()).toHaveLength(2);
    expect(flow.closures()[1]).toEqual(flow.closures()[0]);
  });

  it("hands the platform's refusal of the reason back to the field", async () => {
    const flow = await setup([waitingOverview()], {
      closures: [
        overviewError(400, "TASK_CLOSURE_INVALID", [
          { location: "body", field: "reason", code: "too_long", message: "CANARY" },
        ]),
      ],
    });
    flow.start("returned_to_draft");
    flow.type(REASON);

    expect(await flow.submit()).toBe("tooLong");
    expect(flow.lifecycle().reason).toBe(REASON);
    expect(flow.messages()).toEqual([]);
  });

  it("取消 forgets the reason and sends nothing", async () => {
    const flow = await setup([waitingOverview()]);
    flow.start("returned_to_draft");
    flow.type(REASON);

    act(() => {
      flow.lifecycle().cancel();
    });

    expect(flow.lifecycle().reason).toBeNull();
    flow.start("returned_to_draft");
    expect(flow.lifecycle().reason).toBe("");
    expect(flow.closures()).toEqual([]);
  });

  it.each([
    ["the task moved on", SENT_BACK],
    ["the task waits in R1 of the next cycle", waitingOverview({ currentCycleNo: 2 })],
    ["this person may not any more", waitingOverview({ publications: null })],
  ])("closes by itself, and forgets the reason, once %s", async (_name, after) => {
    const flow = await setup([waitingOverview(), after]);
    flow.start("returned_to_draft");
    flow.type(REASON);

    const { view } = flow;
    view.unmount();
    const again = await setup([after]);

    expect(again.lifecycle().reason).toBeNull();
    expect(getPublishWork(KEY).backToDraft).toBeNull();
  });

  it("is still there after leaving and coming back", async () => {
    const flow = await setup([waitingOverview()]);
    flow.start("returned_to_draft");
    flow.type(REASON);

    flow.view.unmount();
    const again = await setup([waitingOverview()]);

    expect(again.lifecycle().reason).toBe(REASON);
  });
});
