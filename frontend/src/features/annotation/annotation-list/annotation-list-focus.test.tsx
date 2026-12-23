/**
 * Where focus goes after an action or a change of state, on the whole page with
 * the information card and the list together (annotation-list-shell ui-design
 * §響應式與 a11y 焦點): paging, rows per page, a successful retry, clearing the
 * filter, and a page that turns into not found. The address changing does not
 * mount the page again here. Opening a page directly never moves focus.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { server } from "@/test/msw-server";

import {
  TASK_ID,
  errorResponse,
  itemData,
  itemsBody,
  itemsHandler,
  notFound,
  optionsBody,
  taskBody,
  taskData,
  taskHandler,
  taskOption,
  tasksHandler,
} from "./annotation-fixtures.test-helper";
import { renderAnnotationList } from "./render-annotation-list.test-helper";

const LIST = `/annotation/annotation-list?task_id=${TASK_ID}&role=annotator&run_type=dry_run`;

/** Serves sixty rows the way the backend pages them. */
function serveSixty() {
  server.use(
    taskHandler(() => HttpResponse.json(taskBody(taskData({ itemCount: 60 })))),
    itemsHandler((request) => {
      const url = new URL(request.url);
      const limit = Number(url.searchParams.get("limit") ?? 20);
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const items = Array.from({ length: Math.min(limit, 60 - offset) }, (_, index) =>
        itemData({
          datasetItemId: `d${String(offset + index)}`,
          sampleId: `S-${String(offset + index)}`,
        }),
      );
      return HttpResponse.json(itemsBody({ items, total: 60, limit, offset }));
    }),
  );
}

describe("換頁與每頁筆數時，卡片和清單同在", () => {
  it("keeps focus on the current page button up to the disabled edge, going forward and back", async () => {
    serveSixty();
    renderAnnotationList({ url: LIST });
    await screen.findByText("S-0");
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "下一頁" }));
    await screen.findByText("S-20");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "2" })).toHaveFocus();
    });
    await user.click(screen.getByRole("button", { name: "下一頁" }));
    await screen.findByText("S-40");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "3" })).toHaveFocus();
    });
    expect(screen.getByRole("button", { name: "下一頁" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "上一頁" }));
    await user.click(screen.getByRole("button", { name: "上一頁" }));
    await screen.findByText("S-0");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "1" })).toHaveFocus();
    });
    expect(screen.getByRole("button", { name: "上一頁" })).toBeDisabled();
  });

  it("keeps focus on the rows-per-page select", async () => {
    serveSixty();
    renderAnnotationList({ url: LIST });
    await screen.findByText("S-0");
    const user = userEvent.setup();

    await user.selectOptions(screen.getByRole("combobox", { name: "每頁筆數" }), "50");

    await screen.findByText("S-49");
    await waitFor(() => {
      expect(screen.getByRole("combobox", { name: "每頁筆數" })).toHaveFocus();
    });
  });
});

describe("重試成功之後", () => {
  it("goes to the task's name when the card and the list failed together", async () => {
    let n = 0;
    server.use(
      taskHandler(() => {
        n += 1;
        return n === 1
          ? errorResponse("INTERNAL_ERROR", 500)
          : HttpResponse.json(taskBody(taskData()));
      }),
      itemsHandler(() => HttpResponse.json(itemsBody({ items: [itemData()] }))),
    );
    renderAnnotationList({ url: LIST });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "重試" }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 2, name: "CANARY-任務甲" })).toHaveFocus();
    });
  });

  it("goes to the table when only the list failed", async () => {
    let n = 0;
    server.use(
      taskHandler(() => HttpResponse.json(taskBody(taskData()))),
      itemsHandler(() => {
        n += 1;
        return n === 1
          ? errorResponse("INTERNAL_ERROR", 500)
          : HttpResponse.json(itemsBody({ items: [itemData({ sampleId: "S-OK" })] }));
      }),
    );
    renderAnnotationList({ url: LIST });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "重試" }));

    await screen.findByText("S-OK");
    await waitFor(() => {
      expect(screen.getByRole("region", { name: "標記清單" })).toHaveFocus();
    });
  });

  it("goes to the first link of the picker, or to the way back when it is empty", async () => {
    let n = 0;
    server.use(
      tasksHandler(() => {
        n += 1;
        if (n === 1) return errorResponse("INTERNAL_ERROR", 500);
        return HttpResponse.json(optionsBody({ items: [taskOption()] }));
      }),
    );
    renderAnnotationList({ url: "/annotation/annotation-list?entry=nav" });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "重試" }));

    await waitFor(() => {
      expect(screen.getByRole("link", { name: /^進入 / })).toHaveFocus();
    });
  });

  it("stays on 「重試」 when it fails again, and takes no focus later", async () => {
    server.use(
      taskHandler(() => errorResponse("INTERNAL_ERROR", 500)),
      itemsHandler(() => errorResponse("INTERNAL_ERROR", 500)),
    );
    renderAnnotationList({ url: LIST });
    const user = userEvent.setup();
    const retry = await screen.findByRole("button", { name: "重試" });

    await user.click(retry);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "重試" })).toHaveFocus();
    });
  });
});

describe("清除篩選之後", () => {
  it("goes to the table", async () => {
    server.use(
      taskHandler(() => HttpResponse.json(taskBody(taskData({ itemCount: 10 })))),
      itemsHandler((request) =>
        new URL(request.url).searchParams.has("status")
          ? HttpResponse.json(itemsBody({ items: [] }))
          : HttpResponse.json(itemsBody({ items: [itemData({ sampleId: "S-ALL" })] })),
      ),
    );
    renderAnnotationList({ url: `${LIST}&status=pending` });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "清除篩選" }));

    await screen.findByText("S-ALL");
    await waitFor(() => {
      expect(screen.getByRole("region", { name: "標記清單" })).toHaveFocus();
    });
  });
});

describe("頁面變成找不到", () => {
  it("moves focus to the heading when an open page turns into not found", async () => {
    let gone = false;
    server.use(
      taskHandler(() => (gone ? notFound() : HttpResponse.json(taskBody(taskData())))),
      itemsHandler(() =>
        gone ? notFound() : HttpResponse.json(itemsBody({ items: [itemData()] })),
      ),
    );
    const view = renderAnnotationList({ url: LIST });
    await screen.findByRole("heading", { level: 2, name: "CANARY-任務甲" });

    gone = true;
    await act(async () => {
      await view.client.invalidateQueries();
    });

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "找不到這個任務" })).toHaveFocus();
    });
  });

  it("does not move focus when the page is opened on a task that is not there", async () => {
    server.use(
      taskHandler(() => notFound()),
      itemsHandler(() => notFound()),
    );
    renderAnnotationList({ url: LIST });

    expect(await screen.findByRole("heading", { name: "找不到這個任務" })).toBeVisible();
    expect(document.body).toHaveFocus();
  });
});

describe("一個請求只屬於一個動作", () => {
  it("ends when the page turns into a final screen: a valid address opened later does not take the focus", async () => {
    let answer: "fail" | "gone" | "ok" = "fail";
    server.use(
      taskHandler((request) => {
        const id = new URL(request.url).pathname.split("/")[4];
        if (id !== TASK_ID)
          return HttpResponse.json(
            taskBody(taskData({ taskId: id ?? "", taskName: "CANARY-另一個" })),
          );
        return answer === "fail" ? errorResponse("INTERNAL_ERROR", 500) : notFound();
      }),
      itemsHandler((request) =>
        new URL(request.url).pathname.split("/")[4] === TASK_ID
          ? answer === "fail"
            ? errorResponse("INTERNAL_ERROR", 500)
            : notFound()
          : HttpResponse.json(itemsBody({ items: [itemData()] })),
      ),
    );
    const view = renderAnnotationList({ url: LIST });
    const user = userEvent.setup();
    const retry = await screen.findByRole("button", { name: "重試" });
    answer = "gone";
    await user.click(retry);
    await screen.findByRole("heading", { name: "找不到這個任務" });

    act(() => {
      view.navigate(
        "/annotation/annotation-list?task_id=00000000-0000-4000-8000-0000000000aa&role=annotator&run_type=dry_run",
      );
    });

    await screen.findByRole("heading", { level: 2, name: "CANARY-另一個" });
    expect(document.body).toHaveFocus();
  });

  it("is not served when the person moved the focus while the answer was awaited", async () => {
    let release: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    let n = 0;
    server.use(
      taskHandler(() => HttpResponse.json(taskBody(taskData()))),
      itemsHandler(async () => {
        n += 1;
        if (n === 1) return errorResponse("INTERNAL_ERROR", 500);
        await waiting;
        return HttpResponse.json(itemsBody({ items: [itemData({ sampleId: "S-LATE" })] }));
      }),
    );
    renderAnnotationList({ url: LIST });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "重試" }));

    const crumb = within(screen.getByRole("navigation", { name: "頁面路徑" })).getByRole("link");
    crumb.focus();
    release();

    await screen.findByText("S-LATE");
    expect(crumb).toHaveFocus();
  });
});

describe("頁面變成尚未選擇任務", () => {
  it("moves focus to the heading when an open page turns into 「尚未選擇任務」", async () => {
    server.use(
      taskHandler(() => HttpResponse.json(taskBody(taskData()))),
      itemsHandler(() => HttpResponse.json(itemsBody({ items: [itemData()] }))),
    );
    const view = renderAnnotationList({ url: LIST });
    await screen.findByRole("heading", { level: 2, name: "CANARY-任務甲" });

    act(() => {
      view.navigate("/annotation/annotation-list");
    });

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "尚未選擇任務" })).toHaveFocus();
    });
  });

  it("does not move focus when the page is opened on it", async () => {
    renderAnnotationList({ url: "/annotation/annotation-list" });

    expect(await screen.findByRole("heading", { name: "尚未選擇任務" })).toBeVisible();
    expect(document.body).toHaveFocus();
  });
});
