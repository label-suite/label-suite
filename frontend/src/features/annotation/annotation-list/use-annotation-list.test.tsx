/**
 * What stays on screen while the list reads again (annotation-list-shell ui-design
 * §畫面狀態): another page of the same task, role and stage keeps its rows, no
 * other list does. Rendered without the shell, so the address changing does not
 * mount the page again, as it does not on the route either.
 */
import { act, screen } from "@testing-library/react";
import { HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { server } from "@/test/msw-server";

import {
  TASK_ID,
  itemData,
  itemsBody,
  itemsHandler,
  taskBody,
  taskData,
  taskHandler,
} from "./annotation-fixtures.test-helper";
import { renderAnnotationList } from "./render-annotation-list.test-helper";

const DRY = `/annotation/annotation-list?task_id=${TASK_ID}&role=annotator&run_type=dry_run`;
const OFFICIAL = `/annotation/annotation-list?task_id=${TASK_ID}&role=annotator&run_type=official_run`;

describe("清單重讀時留在畫面上的列", () => {
  it("do not stay when only the stage changes: the task information is back first, the list is late", async () => {
    server.use(
      taskHandler((request) =>
        HttpResponse.json(
          taskBody(
            taskData(
              new URL(request.url).searchParams.get("runType") === "official_run"
                ? { runType: "official_run" }
                : {},
            ),
          ),
        ),
      ),
      itemsHandler((request) =>
        new URL(request.url).searchParams.get("runType") === "official_run"
          ? new Promise<Response>(() => undefined)
          : HttpResponse.json(itemsBody({ items: [itemData({ sampleId: "S-DRY" })] })),
      ),
    );
    const view = renderAnnotationList({ url: DRY });
    await screen.findByText("S-DRY");

    act(() => {
      view.navigate(OFFICIAL);
    });

    await screen.findByText(/共 10 筆資料/);
    expect(screen.queryByText("S-DRY")).toBeNull();
    expect(screen.getByText("載入中")).toBeVisible();
  });

  it("stay when only the page changes", async () => {
    server.use(
      taskHandler(() => HttpResponse.json(taskBody(taskData()))),
      itemsHandler((request) =>
        new URL(request.url).searchParams.get("offset") === "20"
          ? new Promise<Response>(() => undefined)
          : HttpResponse.json(
              itemsBody({ items: [itemData({ sampleId: "S-P1" })], total: 45, limit: 20 }),
            ),
      ),
    );
    const view = renderAnnotationList({ url: DRY });
    await screen.findByText("S-P1");

    act(() => {
      view.navigate(`${DRY}&page=2`);
    });

    expect(screen.getByText("S-P1")).toBeVisible();
    expect(screen.getByRole("table", { name: "標記清單" })).toHaveAttribute("aria-busy", "true");
  });
});
