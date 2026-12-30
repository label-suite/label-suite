/**
 * 「快速審核」 on a reviewer's list (reviewer-list-summary ui-design §快速審核; spec
 * 04-01 §沒有可處理的審核單位). Which unit is next is the platform's, asked anew at
 * every press; MSW only answers.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";
import { endSession } from "@/lib/session-signal";
import { server } from "@/test/msw-server";

import { RemainingUnits } from "../../annotation-workspace/review/remaining-units";
import {
  OTHER_TASK_ID,
  TASK_ID,
  denied,
  errorResponse,
  notFound,
  taskBody,
  taskHandler,
} from "../annotation-fixtures.test-helper";
import {
  LIST_PATH,
  renderAnnotationList,
  type ShowToast,
} from "../render-annotation-list.test-helper";
import {
  REVIEWER_ID,
  REVIEWER_TASK,
  itemId,
  nextUnitBody,
  nextUnitHandler,
  unit,
  unitsPageHandler,
} from "./review-fixtures.test-helper";

const at = (task = TASK_ID) => `${LIST_PATH}?task_id=${task}&role=reviewer&run_type=dry_run`;
const URL_DRY = at();
const TITLE = "這個任務沒有待你處理的審核";
const WORDS = "你在這個任務的審核工作都完成了。有新的標記送出或你取得仲裁資格時，這裡會再出現。";

/** Serves a reviewer's list with `rows` rows, and `answer` for the button. */
function serve(answer: Parameters<typeof nextUnitHandler>[0], rows = 1) {
  const next = nextUnitHandler(answer);
  server.use(
    taskHandler((_request, _n, { taskId = "" }) =>
      HttpResponse.json(taskBody({ ...REVIEWER_TASK, taskId, taskName: `CANARY-${taskId}` })),
    ),
    unitsPageHandler({
      items: Array.from({ length: rows }, () => unit({ sampleId: "absa-001", state: "finalized" })),
    }),
    next,
  );
  return next;
}

/** An answer the test lets go of when it wants to. */
function held(): { wait: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

const button = (name = "快速審核") => screen.findByRole("button", { name });
/** Lets a late answer do whatever it would do. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));

afterEach(async () => {
  await changeInterfaceLanguage("zh-TW");
});

describe("快速審核開下一個可處理的單位", () => {
  it("[04-01-S184] 快速審核帶出五項, with the view and whatever filter is on", async () => {
    const next = serve(() => HttpResponse.json(nextUnitBody(9)));
    const view = renderAnnotationList({ url: `${URL_DRY}&status=finalized&limit=50` });
    const user = userEvent.setup();

    await user.click(await button());

    await waitFor(() => {
      expect(view.location()).toContain("/annotation/annotation-workspace?");
    });
    expect(Object.fromEntries(new URL(view.location(), "http://x").searchParams)).toEqual({
      task_id: TASK_ID,
      sample_id: itemId(9),
      annotator_id: "a-7",
      reviewer_id: REVIEWER_ID,
      role: "reviewer",
      run_type: "dry_run",
      status: "finalized",
      limit: "50",
    });
    // The way back leads to the list, and the filter is not sent: it says nothing of what is next.
    expect(view.navigation()).toBe("PUSH");
    expect(Object.fromEntries(next.urls()[0]?.searchParams ?? [])).toEqual({ runType: "dry_run" });
  });

  it("is asked only when it is pressed, and shows that it is busy meanwhile", async () => {
    const slow = held();
    const next = serve(async () => {
      await slow.wait;
      return HttpResponse.json(nextUnitBody(null));
    });
    renderAnnotationList({ url: URL_DRY });
    const user = userEvent.setup();
    await screen.findByText("absa-001");
    expect(next.count()).toBe(0);

    await user.click(await button());

    expect(await button()).toHaveAttribute("aria-busy", "true");
    expect(await button()).toHaveFocus();
    expect(screen.getByText("absa-001")).toBeVisible();
    slow.release();
    await screen.findByText(TITLE);
    expect(await button()).not.toHaveAttribute("aria-busy");
  });

  it("連按只讀一次, and the workspace is opened once", async () => {
    const next = serve(() => HttpResponse.json(nextUnitBody(9)));
    const view = renderAnnotationList({ url: URL_DRY });
    const quick = await button();

    act(() => {
      fireEvent.click(quick);
      fireEvent.click(quick);
    });

    await waitFor(() => {
      expect(view.location()).toContain("annotation-workspace");
    });
    expect(next.count()).toBe(1);
  });
});

describe("沒有可處理的單位", () => {
  it.each([
    [
      "zh-TW",
      "快速審核",
      false,
      "no_actionable_review",
      [TITLE, WORDS],
      "先送出自己的標記，才能審核這一筆",
    ],
    [
      "zh-TW",
      "快速審核",
      true,
      "own_annotation_first",
      ["先送出自己的標記，才能審核這一筆"],
      TITLE,
    ],
    [
      "en",
      "Quick Review",
      false,
      "no_actionable_review",
      [
        "No reviews waiting for you in this task",
        "You've finished all review work in this task. Items will appear here when there are new submissions or when you become eligible to arbitrate.",
      ],
      "Submit your own annotation before reviewing this item",
    ],
    [
      "en",
      "Quick Review",
      true,
      "own_annotation_first",
      ["Submit your own annotation before reviewing this item"],
      "No reviews waiting for you in this task",
    ],
  ] as const)(
    "[04-01-S160][04-01-S161] 沒有可處理就導回清單, 沒有可處理時不開唯讀單位 (%s, %s, blocked: %s)",
    async (language, name, hasBlocked, notice, words, absent) => {
      await changeInterfaceLanguage(language);
      serve(() => HttpResponse.json(nextUnitBody(null, hasBlocked)));
      const view = renderAnnotationList({ url: `${URL_DRY}&page=1&status=finalized` });
      const user = userEvent.setup();
      await screen.findByText("absa-001");

      await user.click(await button(name));

      await waitFor(() => {
        expect(view.location()).toContain("notice=");
      });
      const { pathname, searchParams } = new URL(view.location(), "http://x");
      expect(pathname).toBe(LIST_PATH);
      expect(searchParams.get("notice")).toBe(notice);
      expect(searchParams.has("sample_id")).toBe(false);
      expect(searchParams.get("status")).toBe("finalized");
      expect(view.navigation()).toBe("REPLACE");
      for (const each of words) expect(screen.getAllByText(each)).not.toHaveLength(0);
      expect(screen.queryByText(absent)).toBeNull();
      // His list stays as it was, and the button can be pressed again.
      expect(screen.getByText("absa-001")).toBeVisible();
      expect(await button(name)).toHaveFocus();
    },
  );

  it.each(["zh-TW", "en"] as const)(
    "[04-01-S162] 兩處空狀態文案逐字相同 (%s)",
    async (language) => {
      await changeInterfaceLanguage(language);
      const { unmount } = render(
        <MemoryRouter initialEntries={[URL_DRY]}>
          <RemainingUnits remaining={{ count: 0, hasBlocked: false }} />
        </MemoryRouter>,
      );
      const title = screen.getByTestId("ws-finalized-remaining-title").textContent;
      const message = screen.getByTestId("ws-finalized-remaining-message").textContent;
      unmount();
      serve(() => HttpResponse.json(nextUnitBody(null)));
      renderAnnotationList({ url: URL_DRY });
      const user = userEvent.setup();

      await user.click(await button(language === "en" ? "Quick Review" : "快速審核"));

      const notice = await screen.findByTestId("list-no-actionable-notice");
      expect(within(notice).getByText(title)).toBeVisible();
      expect(within(notice).getByText(message)).toBeVisible();
      expect(notice.textContent).toBe(`${title}${message}`);
    },
  );

  it("再按一次再讀螢幕一次, asks again, and says what is true then", async () => {
    const answers = [nextUnitBody(null), nextUnitBody(null), nextUnitBody(null, true)];
    const next = serve((_request, n) => HttpResponse.json(answers[n - 1]));
    const view = renderAnnotationList({ url: URL_DRY });
    const user = userEvent.setup();
    const said = () =>
      screen.getAllByRole("status").find((region) => region.textContent.startsWith(TITLE))
        ?.firstChild;

    await user.click(await button());
    await waitFor(() => {
      expect(said()).toBeTruthy();
    });
    const first = said();
    await user.click(await button());
    await waitFor(() => {
      expect(said()).not.toBe(first);
    });
    expect(said()).toBeTruthy();

    await user.click(await button());
    expect(await screen.findByTestId("list-own-annotation-first")).toBeVisible();
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(view.location()).toBe(`${URL_DRY}&notice=own_annotation_first`);
    expect(next.count()).toBe(3);
  });
});

describe("上一次的說明", () => {
  it("開了單位之後不留著: the way back leads to the list with its view and without the old words", async () => {
    const answers = [nextUnitBody(null), nextUnitBody(9)];
    serve((_request, n) => HttpResponse.json(answers[n - 1]));
    const view = renderAnnotationList({ url: `${URL_DRY}&status=finalized&limit=50` });
    const user = userEvent.setup();
    await user.click(await button());
    await screen.findByTestId("list-no-actionable-notice");

    await user.click(await button());
    await waitFor(() => {
      expect(view.location()).toContain(`sample_id=${itemId(9)}`);
    });
    expect(view.location()).toContain("&status=finalized&limit=50");
    expect(view.navigation()).toBe("PUSH");

    act(() => {
      view.navigate(-1);
    });

    expect(await screen.findByText("absa-001")).toBeVisible();
    expect(view.location()).toBe(`${URL_DRY}&status=finalized&limit=50`);
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(await button()).not.toHaveAttribute("aria-busy");
  });
});

describe("快速審核讀取失敗", () => {
  it.each([
    ["zh-TW", "快速審核", "找不到下一個審核單位，請再試一次。"],
    ["en", "Quick Review", "Couldn't find the next review unit. Please try again."],
  ] as const)(
    "快速審核讀取失敗 (%s), and the next press opens the unit",
    async (language, name, message) => {
      await changeInterfaceLanguage(language);
      serve((_request, n) =>
        n === 1 ? errorResponse("INTERNAL_ERROR", 500) : HttpResponse.json(nextUnitBody(9)),
      );
      const showToast = vi.fn<ShowToast>(() => () => undefined);
      const view = renderAnnotationList({ url: URL_DRY, showToast });
      const user = userEvent.setup();

      await user.click(await button(name));

      await waitFor(() => {
        expect(showToast).toHaveBeenCalledTimes(1);
      });
      expect(showToast.mock.calls[0]?.[0]).toMatchObject({
        variant: "error",
        message,
        placement: "top-center",
      });
      expect(view.location()).toBe(URL_DRY);
      expect(await button(name)).toHaveFocus();
      expect(screen.queryByTestId("list-no-actionable-notice")).toBeNull();

      await user.click(await button(name));
      await waitFor(() => {
        expect(view.location()).toContain(`sample_id=${itemId(9)}`);
      });
    },
  );

  it.each([
    ["denied", denied, "無法開啟標記清單"],
    ["gone", notFound, "找不到這個任務"],
  ])(
    "when he may not see the task any more (%s) the page says so, not a notice",
    async (_what, refusal, title) => {
      serve(refusal);
      const showToast = vi.fn<ShowToast>(() => () => undefined);
      renderAnnotationList({ url: URL_DRY, showToast });
      const user = userEvent.setup();
      const quick = await button();
      server.use(taskHandler(refusal));

      await user.click(quick);

      expect(await screen.findByText(title)).toBeVisible();
      expect(showToast).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["a unit", nextUnitBody(9)],
    ["none", nextUnitBody(null)],
  ])("closes its own notice once a press finds %s, not before", async (_what, body) => {
    const slow = held();
    serve(async (_request, n) => {
      if (n === 1) return errorResponse("INTERNAL_ERROR", 500);
      await slow.wait;
      return HttpResponse.json(body);
    });
    const close = vi.fn();
    const showToast = vi.fn(() => close);
    renderAnnotationList({ url: URL_DRY, showToast });
    const user = userEvent.setup();
    await user.click(await button());
    await waitFor(() => {
      expect(showToast).toHaveBeenCalledTimes(1);
    });

    await user.click(await button());
    expect(close).not.toHaveBeenCalled();
    slow.release();

    await waitFor(() => {
      expect(close).toHaveBeenCalledTimes(1);
    });
  });

  it("a refusal the page cannot confirm is told as a failure", async () => {
    serve(notFound);
    const showToast = vi.fn<ShowToast>(() => () => undefined);
    renderAnnotationList({ url: URL_DRY, showToast });
    const user = userEvent.setup();

    await user.click(await button());

    await waitFor(() => {
      expect(showToast).toHaveBeenCalledTimes(1);
    });
  });
});

describe("過期的回應", () => {
  it.each([
    ["a unit", () => HttpResponse.json(nextUnitBody(9))],
    ["none", () => HttpResponse.json(nextUnitBody(null))],
    ["a failure", () => errorResponse("INTERNAL_ERROR", 500)],
  ])("another task, stage or page by now: %s changes nothing there", async (_what, answer) => {
    for (const next of [
      at(OTHER_TASK_ID),
      URL_DRY.replace("dry_run", "official_run"),
      "/elsewhere",
    ]) {
      const slow = held();
      serve(async () => {
        await slow.wait;
        return answer();
      });
      const showToast = vi.fn<ShowToast>(() => () => undefined);
      const view = renderAnnotationList({ url: URL_DRY, showToast });
      fireEvent.click(await button());

      act(() => {
        view.navigate(next);
      });
      if (next !== "/elsewhere") {
        await waitFor(async () => {
          expect(await button()).not.toHaveAttribute("aria-busy");
        });
      }
      slow.release();
      await settle();

      expect(view.location()).toBe(next);
      expect(showToast).not.toHaveBeenCalled();
      view.unmount();
    }
  });

  it("the sign-in has ended by now: nothing is opened and nothing is told", async () => {
    const slow = held();
    serve(async () => {
      await slow.wait;
      return HttpResponse.json(nextUnitBody(9));
    });
    const showToast = vi.fn<ShowToast>(() => () => undefined);
    const view = renderAnnotationList({ url: URL_DRY, showToast });
    fireEvent.click(await button());

    endSession(view.client);
    slow.release();
    await settle();

    expect(view.location()).toBe(URL_DRY);
    expect(showToast).not.toHaveBeenCalled();
  });

  it("a filter chosen while it was asked goes along", async () => {
    const slow = held();
    serve(async () => {
      await slow.wait;
      return HttpResponse.json(nextUnitBody(9));
    });
    const view = renderAnnotationList({ url: URL_DRY });
    fireEvent.click(await button());

    act(() => {
      view.navigate(`${URL_DRY}&status=pending`);
    });
    slow.release();

    await waitFor(() => {
      expect(view.location()).toContain(`sample_id=${itemId(9)}`);
    });
    expect(view.location()).toContain("status=pending");
  });
});
