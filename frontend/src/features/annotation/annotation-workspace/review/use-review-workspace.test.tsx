/**
 * The reviewer's reads and what follows from them (annotation-review-unit
 * api-contract §錯誤, §一個單位在畫面上是一份快照; spec review-workspace,
 * review-draft). How it looks is tested with the parts.
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigate, useNavigationType } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createQueryClient } from "@/app/query-client";
import { ANNOTATION_WORKSPACE_PATH } from "@/lib/annotation-address";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";

import { FREE_TEXT, SINGLE } from "../answering/answering-fixtures.test-helper";
import { decided } from "./review-decisions";
import {
  annotatorIdOf,
  itemIdOf,
  reviewBackend,
  reviewUrl,
  TASK_ID,
  unitIdOf,
  type ReviewBackend,
  type ReviewTrouble,
} from "./review-fixtures.test-helper";
import type { OpenReviewWorkspace } from "./review-model";
import { bodyOf } from "./review-snapshot";
import {
  changeCorrection,
  changeDecisions,
  getReview,
  hasLosableReviews,
  pruneUnsavedReviews,
  reviewKey,
} from "./unsaved-reviews";
import { useReviewWorkspace } from "./use-review-workspace";

let backend: ReviewBackend;
const notify = vi.fn();
const PAGE = { tabId: "tab-a", notify };
const keyOf = (n: number) =>
  reviewKey({ tabId: "tab-a", taskId: TASK_ID, runType: "dry_run", unitId: unitIdOf(n) });

beforeEach(async () => {
  await changeInterfaceLanguage("zh-TW");
  pruneUnsavedReviews([]);
  notify.mockClear();
  backend = reviewBackend(3, 2);
  server.use(...backend.handlers);
});

/** Runs the hook at `url`; the router says where it is and how it got there. */
function run(url = reviewUrl(1), client: QueryClient = createQueryClient()) {
  let search = "";
  let navigation = "";
  let navigate: (to: string) => void = () => undefined;
  function Where() {
    search = useLocation().search;
    navigation = useNavigationType();
    const go = useNavigate();
    navigate = (to) => void go(to, { replace: true });
    return null;
  }
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter
        useTransitions={false}
        initialEntries={[{ pathname: ANNOTATION_WORKSPACE_PATH, search: url.split("?")[1] }]}
      >
        <Where />
        {children}
      </MemoryRouter>
    </QueryClientProvider>
  );
  const hook = renderHook(() => useReviewWorkspace(PAGE), { wrapper });
  const screen = () => hook.result.current.screen;
  return {
    ...hook,
    client,
    screen,
    open: (): OpenReviewWorkspace => {
      const now = screen();
      if (now.kind !== "open") throw new Error(`the screen is ${now.kind}`);
      return now;
    },
    query: () => new URLSearchParams(search),
    navigation: () => navigation,
    goTo: (to: string) => {
      act(() => {
        navigate(to);
      });
    },
  };
}
type Running = ReturnType<typeof run>;

const kindOf = ({ screen }: Running) => screen().kind;
/** Waits until the n-th unit is drawn and nothing is under way. */
async function arrive(running: Running, n: number): Promise<void> {
  await waitFor(() => {
    expect(running.open().unitId).toBe(unitIdOf(n));
    expect(running.open().unit).toEqual({ kind: "ready", key: keyOf(n) });
    expect(running.open().queue.kind).toBe("rows");
    expect(running.client.isFetching()).toBe(0);
  });
}
async function started(url?: string, n = 1): Promise<Running> {
  const running = run(url);
  await arrive(running, n);
  return running;
}
/** Everything the query cache has, as one text. */
const cached = (client: QueryClient) =>
  JSON.stringify(
    client
      .getQueryCache()
      .getAll()
      .map(({ state }) => state.data ?? null),
  );
const accept = (n: number) => {
  act(() => {
    changeDecisions(keyOf(n), (now) => decided(now, SINGLE.key, "accept"));
  });
};

describe("打開", () => {
  it("reads the frame first, then the unit it says and his left column, once each", async () => {
    backend.submittedCount = 2;
    const running = await started(reviewUrl(2, 2), 4);

    expect(running.open()).toMatchObject({
      taskName: "CANARY-任務甲",
      roundNo: 2,
      unitCount: 6,
      submittedCount: 2,
      title: { sampleId: "s-2", annotator: { name: "標記員2" } },
      canGoBack: true,
      canGoOn: true,
    });
    expect(backend.count("frame")).toBe(1);
    expect(backend.count("unit")).toBe(1);
    expect(backend.count("queue")).toBe(1);
    expect(getReview(keyOf(4))?.position).toBe(4);
  });

  it("an address without an annotator opens the first unit of the item, by replacing", async () => {
    const running = await started(reviewUrl(2, null), 3);

    expect(running.query().get("annotator_id")).toBe(annotatorIdOf(1));
    expect(running.query().get("sample_id")).toBe(itemIdOf(2));
    expect(running.navigation()).toBe("REPLACE");
    expect(backend.count("frame")).toBe(1);
  });

  it("one that names nothing to open leads to his first unit, and nothing is said", async () => {
    const running = await started(reviewUrl(9), 1);

    expect(running.query().get("sample_id")).toBe(itemIdOf(1));
    expect(notify).not.toHaveBeenCalled();
  });

  it("without any unit, or without an item in the address, the page goes to the list", async () => {
    backend.units = [];
    const running = run();
    await waitFor(() => {
      expect(running.screen()).toEqual({ kind: "leave", notice: null });
    });
    const bare = run(`/x?task_id=${TASK_ID}&role=reviewer`);
    expect(bare.screen()).toEqual({ kind: "leave", notice: null });
  });

  it("a unit nobody submitted is said by the frame, and no unit is read", async () => {
    backend.empty = {
      unitId: null,
      branch: "empty",
      datasetItemId: itemIdOf(9),
      sampleId: "s-9",
      annotator: { annotatorId: annotatorIdOf(1), name: "標記員1", code: null },
      position: null,
    };
    const running = run(reviewUrl(9));
    await waitFor(() => {
      expect(running.open().unit).toEqual({ kind: "empty", branch: "empty" });
    });

    expect(running.open().title.sampleId).toBe("s-9");
    expect(backend.count("unit")).toBe(0);
  });

  it("a task without an output type says so and opens nothing", async () => {
    backend.outputTypes = [];
    const running = run();
    await waitFor(() => {
      expect(running.open().unit).toEqual({ kind: "incomplete" });
    });
  });
});

describe("換單位", () => {
  it("換審核單位時兩個值一起換, and the unit is read for each opening", async () => {
    const running = await started(`${reviewUrl(1)}&page=2`);
    act(() => {
      running.open().step(1);
    });
    expect(running.query().get("annotator_id")).toBe(annotatorIdOf(2));
    expect(running.query().get("sample_id")).toBe(itemIdOf(1));
    expect(running.open().unit).toEqual({ kind: "loading" });
    await arrive(running, 2);
    act(() => {
      running.open().pick(unitIdOf(3));
    });
    await arrive(running, 3);
    expect(running.query().get("sample_id")).toBe(itemIdOf(2));
    expect(running.query().get("page")).toBe("2");
    act(() => {
      running.open().pick(unitIdOf(1));
    });
    await arrive(running, 1);

    expect(backend.count("unit", unitIdOf(1))).toBe(2);
    expect(backend.count("frame")).toBe(1);
  });

  it("連續換單位只畫最後一個", async () => {
    const running = await started();
    const release = backend.hold(({ part, id }) => part === "unit" && id === unitIdOf(2));
    act(() => {
      running.open().step(1);
      running.open().step(1);
    });
    await arrive(running, 3);
    act(release);
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));

    expect(running.open().unit).toEqual({ kind: "ready", key: keyOf(3) });
    expect(running.open().title.sampleId).toBe("s-2");
    expect(getReview(keyOf(2))).toBeNull();
  });

  it("passes over the units of an item he has to annotate first", async () => {
    backend.owed = new Set([2]);
    const running = await started(reviewUrl(1, 2), 2);
    act(() => {
      running.open().pick(unitIdOf(3));
    });
    expect(running.open().unitId).toBe(unitIdOf(2));
    act(() => {
      running.open().step(1);
    });
    await arrive(running, 5);

    expect(running.open().unitCount).toBe(6);
  });

  it("reads more of a long column before he gets to its end", async () => {
    backend = reviewBackend(70);
    server.use(...backend.handlers);
    const running = await started(reviewUrl(48), 48);
    await waitFor(() => {
      const { queue } = running.open();
      expect(queue.kind === "rows" ? queue.rows.length : 0).toBe(70);
    });

    expect(
      backend.asked.filter(({ part }) => part === "queue").map(({ offset }) => offset),
    ).toEqual([0, 50]);
  });
});

describe("一份快照", () => {
  const TWO = [SINGLE, FREE_TEXT];
  const withText = () => {
    backend.outputTypes = TWO;
    for (const unit of backend.units) {
      unit.outputs.push({
        outputType: FREE_TEXT.key,
        value: { text: "CANARY-原來的回答" },
        bypassed: false,
        bypassReason: "",
      });
    }
  };
  const write = (n: number, text: string) => {
    act(() => {
      changeCorrection(keyOf(n), (outputs) =>
        outputs.map((each) =>
          each.key === FREE_TEXT.key ? { ...each, value: { kind: "text", text } } : each,
        ),
      );
    });
  };

  it("舊的決策不會配上新的記號: a background reading leaves every part of it as it was", async () => {
    withText();
    const client = createQueryClient();
    const running = run(reviewUrl(1), client);
    await arrive(running, 1);
    accept(1);
    write(1, "CANARY-改過的回答");
    const before = getReview(keyOf(1));
    if (before === null) throw new Error("not open");
    const body = bodyOf(before);

    backend.answerAnew(1, SINGLE.key, { paths: [["positive"]] });
    backend.saveElsewhere(1, [{ outputType: SINGLE.key, decision: "bypass" }]);
    backend.entities = [{ text: "新的" }];
    // Another workspace tab and back: the page is mounted anew and reads everything again.
    running.unmount();
    const again = run(reviewUrl(1), client);
    expect(again.open().unit).toEqual({ kind: "ready", key: keyOf(1) });
    await waitFor(() => {
      expect(backend.count("unit", unitIdOf(1))).toBe(2);
      expect(client.isFetching()).toBe(0);
    });

    expect(cached(client)).toContain("positive");
    const after = getReview(keyOf(1));
    expect(after?.unit).toBe(before.unit);
    expect(after?.outputs).toBe(before.outputs);
    expect(after?.decisions).toBe(before.decisions);
    expect(after?.revision).toBe(before.revision);
    expect(after === null ? null : bodyOf(after)).toEqual(body);
    expect(notify).not.toHaveBeenCalled();
  });

  it("換語言 does not read the unit again and changes nothing of it", async () => {
    const running = await started();
    accept(1);
    await waitFor(() => {
      expect(getReview(keyOf(1))?.sent).toBeNull();
    });
    const before = getReview(keyOf(1));
    await act(() => changeInterfaceLanguage("en"));
    await waitFor(() => {
      expect(backend.count("frame")).toBe(2);
      expect(running.client.isFetching()).toBe(0);
    });

    expect(getReview(keyOf(1))).toBe(before);
    expect(backend.count("unit")).toBe(1);
  });

  it("換回來時答案已經改過: the whole is the new one, the other output type stays, and he is told once", async () => {
    withText();
    const running = await started();
    accept(1);
    act(() => {
      changeDecisions(keyOf(1), (now) => decided(now, FREE_TEXT.key, "modify"));
    });
    write(1, "CANARY-改過的回答");
    act(() => {
      running.open().step(1);
    });
    await arrive(running, 2);
    backend.answerAnew(1, SINGLE.key, { paths: [["positive"]] });
    act(() => {
      running.open().step(-1);
    });
    await arrive(running, 1);

    const now = getReview(keyOf(1));
    expect(now?.unit.answer.outputs[0]?.value).toEqual({ paths: [["positive"]] });
    expect(now?.decisions[SINGLE.key]).toBeUndefined();
    expect(now?.decisions[FREE_TEXT.key]?.decision).toBe("modify");
    expect(now?.content[1]?.value).toEqual({ text: "CANARY-改過的回答" });
    expect(notify).toHaveBeenCalledExactlyOnceWith({
      variant: "info",
      message: "標記員改過答案，有 1 項決策要重新做。",
    });
  });

  it("another branch in a later reading takes everything of it away", async () => {
    const running = await started();
    accept(1);
    backend.unit(1).branch = "not_assigned";
    act(() => {
      running.result.current.outcomes.taken(keyOf(1));
    });
    await waitFor(() => {
      expect(getReview(keyOf(1))?.unit.branch).toBe("not_assigned");
    });

    expect(getReview(keyOf(1))?.decisions).toEqual({});
    expect(running.open().unit).toEqual({ kind: "ready", key: keyOf(1) });
  });

  it("a refused save of a unit that is his after all still drops what he held, and shows it anew", async () => {
    const running = await started();
    accept(1);
    act(() => {
      running.result.current.outcomes.taken(keyOf(1));
    });
    await waitFor(() => {
      expect(getReview(keyOf(1))?.decisions).toEqual({});
    });
    await arrive(running, 1);

    expect(getReview(keyOf(1))?.unit.branch).toBe("reviewable");
  });
});

describe("外框的每一種錯誤", () => {
  it.each([
    ["notFound", { kind: "notFound" }],
    ["denied", { kind: "denied" }],
    ["REVIEW_OWN_ITEM_PENDING", { kind: "leave", notice: "own_annotation_first" }],
    ["broken", { kind: "failed" }],
    ["invalid", { kind: "failed" }],
    ["signedOut", { kind: "failed" }],
    ["offline", { kind: "failed" }],
  ] satisfies [ReviewTrouble, object][])("%s", async (trouble, expected) => {
    backend.trouble.set("frame", trouble);
    const running = run();
    await waitFor(() => {
      expect(running.screen()).toMatchObject(expected);
    });

    expect(backend.count("unit")).toBe(0);
    expect(cached(running.client)).not.toContain("CANARY");
  });

  it("重試 reads it again and goes on", async () => {
    backend.trouble.set("frame", "broken");
    const running = run();
    await waitFor(() => {
      expect(kindOf(running)).toBe("failed");
    });
    backend.trouble.clear();
    act(() => {
      const now = running.screen();
      if (now.kind === "failed") now.retry();
    });

    await arrive(running, 1);
  });
});

describe("開著的時候情況變了", () => {
  it.each([
    ["denied", { kind: "denied" }],
    ["REVIEW_OWN_ITEM_PENDING", { kind: "leave", notice: "own_annotation_first" }],
  ] satisfies [ReviewTrouble, object][])(
    "失去角色與先送出自己的之後快取裡什麼都沒有: %s of the next unit",
    async (trouble, expected) => {
      const running = await started();
      accept(1);
      await act(() => changeInterfaceLanguage("en"));
      expect(cached(running.client)).toContain("CANARY");
      backend.trouble.set("unit", trouble);
      act(() => {
        running.open().step(1);
      });
      await waitFor(() => {
        expect(running.screen()).toEqual(expected);
      });

      expect(cached(running.client)).not.toContain("CANARY");
      expect(getReview(keyOf(1))).toBeNull();
      expect(hasLosableReviews()).toBe(false);
      const asked = backend.asked.length;
      await act(() => new Promise((resolve) => setTimeout(resolve, 30)));
      expect(backend.asked).toHaveLength(asked);
    },
  );

  it("the same for a save that says so", async () => {
    const running = await started();
    accept(1);
    act(() => {
      running.result.current.outcomes.owed();
    });

    expect(running.screen()).toEqual({ kind: "leave", notice: "own_annotation_first" });
    expect(cached(running.client)).not.toContain("CANARY");
    expect(getReview(keyOf(1))).toBeNull();
  });

  it("a unit that is gone: the frame is read again, once, and leads to his first one", async () => {
    const running = await started(reviewUrl(3, 2), 6);
    backend.units = backend.units.filter(({ n }) => n !== 5);
    act(() => {
      running.open().step(-1);
    });
    await arrive(running, 1);

    expect(backend.count("unit", unitIdOf(5))).toBe(1);
    expect(running.query().get("sample_id")).toBe(itemIdOf(1));
    expect(running.open().unitCount).toBe(5);
    expect(notify).not.toHaveBeenCalled();
  });

  it("what he held of a unit that is gone goes with it, and so do the tries to save it", async () => {
    const running = await started(reviewUrl(3, 2), 6);
    backend.units = backend.units.filter(({ n }) => n !== 6);
    accept(6);
    await arrive(running, 1);

    expect(getReview(keyOf(6))).toBeNull();
    expect(hasLosableReviews()).toBe(false);
    expect(backend.count("draft")).toBe(1);
  });

  it("重讀只有一次: a unit the frame still opens and that is still refused is a failure", async () => {
    backend.trouble.set(unitIdOf(1), "notFound");
    const running = run();
    await waitFor(() => {
      expect(running.open().unit.kind).toBe("failed");
    });

    expect(backend.count("unit")).toBe(2);
    expect(backend.count("frame")).toBe(2);
    backend.trouble.clear();
    act(() => {
      const { unit } = running.open();
      if (unit.kind === "failed") unit.retry();
    });
    await arrive(running, 1);
  });

  it("a unit that could not be read leaves the column in use, and one that is open stays", async () => {
    backend.trouble.set(unitIdOf(1), "broken");
    const client = createQueryClient();
    const running = run(reviewUrl(1), client);
    await waitFor(() => {
      expect(running.open().unit.kind).toBe("failed");
      expect(running.open().queue.kind).toBe("rows");
    });
    act(() => {
      running.open().step(1);
    });
    await arrive(running, 2);
    backend.trouble.set(unitIdOf(2), "broken");
    running.unmount();
    const again = run(reviewUrl(1, 2), client);
    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
    });

    expect(again.open().unit).toEqual({ kind: "ready", key: keyOf(2) });
  });
});

describe("左欄", () => {
  it.each([
    ["broken", 1],
    ["notFound", 2],
  ] satisfies [ReviewTrouble, number][])(
    "%s: the unit stays, there is no way on, and 重試 brings it back",
    async (trouble, reads) => {
      backend.trouble.set("queue", trouble);
      const running = run();
      await waitFor(() => {
        expect(running.open().queue.kind).toBe("failed");
        expect(running.client.isFetching()).toBe(0);
      });
      expect(backend.count("queue")).toBe(reads);
      expect(running.open().unit.kind).toBe("ready");
      expect(running.open().canGoOn).toBe(false);
      backend.trouble.clear();
      act(() => {
        const { queue } = running.open();
        if (queue.kind === "failed") queue.retry();
      });

      await arrive(running, 1);
    },
  );

  it("a count that does not agree with the frame is read again once, and is a failure then", async () => {
    backend.total = 99;
    const running = run();
    await waitFor(() => {
      expect(running.open().queue.kind).toBe("failed");
      expect(running.client.isFetching()).toBe(0);
    });

    expect(backend.count("queue")).toBe(2);
    expect(backend.count("frame")).toBe(2);
  });

  it("one more unit since the frame was read: both are read again and agree", async () => {
    const release = backend.hold(({ part }) => part === "queue" && backend.count("queue") === 1);
    const running = run();
    await waitFor(() => {
      expect(running.open().unit.kind).toBe("ready");
    });
    backend.units = backend.units.slice(0, 5);
    release();
    await waitFor(() => {
      expect(running.client.isFetching()).toBe(0);
    });

    expect(running.open().queue.kind).toBe("rows");
  });
});
