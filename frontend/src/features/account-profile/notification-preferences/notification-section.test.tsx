/**
 * The notification section (spec notification-preferences, the screen half
 * of every Scenario; spec account-profile 「平台沒有回應時顯示可重試的說明」 for
 * the switches; profile-settings task 11.2). The rows come from the answer, so
 * one test answers with five rows to show nothing is hard-coded (Hard Rule 5).
 */
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getGetNotificationPreferencesQueryKey } from "@/api/generated/label-suite";
import type { NotificationPreferenceItem } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { isRecord } from "@/lib/type-guards";
import { server } from "@/test/msw-server";
import {
  EVENT_KEYS,
  NOTIFICATION_PREFERENCES_URL,
  allOn,
  preferencesBody,
  profileErrorBody,
  profileErrorResponse,
} from "@/test/profile-fixtures";

import type { ProfileNotice } from "../notice";
import { NotificationSection } from "./notification-section";
import type { PreferencesState } from "../use-profile-data";

const EVENT_NAMES = [
  "標記員完成標記作業",
  "審核員完成審核",
  "試標完成",
  "正式標記全員完成",
  "你被分配標記清單",
  "你被分配審核清單",
];
const UNAVAILABLE = "平台暫時沒有回應，請稍後再試。";

let notices: ProfileNotice[] = [];
let puts: unknown[] = [];

/** Answers PUT by storing and echoing the events, or with `failure`. */
function answerPuts(failure?: () => Response): void {
  server.use(
    http.put(NOTIFICATION_PREFERENCES_URL, async ({ request }) => {
      const body: unknown = await request.json();
      puts.push(body);
      if (failure !== undefined) return failure();
      const events = isRecord(body) && Array.isArray(body.events) ? body.events : [];
      return HttpResponse.json({ ...preferencesBody(), data: { events } });
    }),
  );
}

/** Renders the section with `state`, sharing `client` so a re-render reads the cache. */
function renderSection(
  state: PreferencesState,
  client: QueryClient = createQueryClient(),
): { client: QueryClient; unmount: () => void } {
  const view = render(
    <QueryClientProvider client={client}>
      <NotificationSection
        preferences={state}
        notify={(notice) => {
          notices.push(notice);
        }}
      />
    </QueryClientProvider>,
  );
  return { client, unmount: view.unmount };
}

function ready(events: NotificationPreferenceItem[] = allOn()): PreferencesState {
  return { status: "ready", events };
}

function toggle(name: string): HTMLElement {
  return screen.getByRole("switch", { name });
}

beforeEach(() => {
  notices = [];
  puts = [];
});

describe("通知設定的事件來自平台的事件清單", () => {
  it("[01-04-S50] 通知設定顯示六個事件: title, columns, six rows in order with triggers and two switches", () => {
    renderSection(ready());

    const region = screen.getByRole("region", { name: "通知設定" });
    expect(region).toHaveTextContent("為每個事件選擇接收通知的方式");
    const table = within(region).getByRole("table", { name: "通知設定" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((cell) => cell.textContent),
    ).toEqual(["事件", "站內通知", "電子郵件"]);
    const rows = within(table).getAllByRole("rowheader");
    expect(rows.map((cell) => within(cell).getByRole("paragraph").textContent)).toEqual(
      EVENT_NAMES,
    );
    expect(rows[0]).toHaveTextContent("有人完成所有標記項目時通知我");
    expect(rows[5]).toHaveTextContent("有新的審核清單指派給我時通知我");
    expect(within(table).getAllByRole("switch")).toHaveLength(12);
  });

  it("開關的可存取名稱帶出事件與方式", () => {
    renderSection(ready());

    expect(toggle("標記員完成標記作業 — 站內通知")).toBeInTheDocument();
    expect(toggle("標記員完成標記作業 — 電子郵件")).toBeInTheDocument();
  });

  it("draws one row per answered event: five rows for a five-row answer", () => {
    renderSection(ready(allOn(EVENT_KEYS.slice(0, 5))));

    expect(screen.getAllByRole("rowheader")).toHaveLength(5);
    expect(screen.getAllByRole("switch")).toHaveLength(10);
    expect(screen.queryByText("你被分配審核清單")).not.toBeInTheDocument();
  });
});

describe("主按鈕的版面", () => {
  it("puts 儲存設定 at the right of the card on desktop widths, full width on phones", () => {
    renderSection(ready());

    const button = within(screen.getByRole("region", { name: "通知設定" })).getByRole("button", {
      name: "儲存設定",
    });
    expect(button.parentElement).toHaveClass("md:justify-end");
    expect(button).toHaveClass("w-full", "md:w-auto");
  });
});

describe("從來沒存過時通知偏好全部開啟", () => {
  it("[01-04-S49] 通知設定預設全開: all twelve switches on", () => {
    renderSection(ready());

    for (const control of screen.getAllByRole("switch")) {
      expect(control).toBeChecked();
    }
  });
});

describe("儲存通知偏好且跨裝置一致", () => {
  it("[01-04-S51] 儲存通知設定: the whole set is sent, 通知設定已儲存, the switch stays off", async () => {
    const user = userEvent.setup();
    answerPuts();
    const { client } = renderSection(ready());

    await user.click(toggle("審核員完成審核 — 電子郵件"));
    await user.click(screen.getByRole("button", { name: "儲存設定" }));

    await waitFor(() => {
      expect(notices).toEqual([{ variant: "success", message: "通知設定已儲存" }]);
    });
    expect(puts).toEqual([
      {
        events: allOn().map((row) =>
          row.eventKey === "review_completed" ? { ...row, emailEnabled: false } : row,
        ),
      },
    ]);
    expect(toggle("審核員完成審核 — 電子郵件")).not.toBeChecked();
    expect(
      client
        .getQueryData<{ data: { events: NotificationPreferenceItem[] } }>(
          getGetNotificationPreferencesQueryKey(),
        )
        ?.data.events.find((row) => row.eventKey === "review_completed")?.emailEnabled,
    ).toBe(false);
  });

  it("[01-04-S52] 換裝置看到同一份通知設定: the stored answer draws that switch off", () => {
    renderSection(
      ready(
        allOn().map((row) =>
          row.eventKey === "formal_annotation_completed" ? { ...row, inAppEnabled: false } : row,
        ),
      ),
    );

    expect(toggle("正式標記全員完成 — 站內通知")).not.toBeChecked();
    expect(toggle("正式標記全員完成 — 電子郵件")).toBeChecked();
  });

  it("[01-04-S90] 沒有寄信服務時電子郵件的通知開關照常: saved off, the same after a re-render", async () => {
    const user = userEvent.setup();
    answerPuts();
    const first = renderSection(ready());

    await user.click(toggle("試標完成 — 電子郵件"));
    await user.click(screen.getByRole("button", { name: "儲存設定" }));
    await waitFor(() => {
      expect(notices).toHaveLength(1);
    });
    const saved = first.client.getQueryData<{ data: { events: NotificationPreferenceItem[] } }>(
      getGetNotificationPreferencesQueryKey(),
    );
    first.unmount();
    renderSection(ready(saved?.data.events ?? []), first.client);

    expect(screen.getByRole("columnheader", { name: "電子郵件" })).toBeInTheDocument();
    expect(toggle("試標完成 — 電子郵件")).not.toBeChecked();
    expect(toggle("試標完成 — 站內通知")).toBeEnabled();
  });
});

describe("編輯個人資料與密碼被關掉時通知設定照常可存", () => {
  it("[01-04-S185] 編輯權限關掉時照常儲存通知設定: 通知設定已儲存, and the switch stays as saved when the section is opened again", async () => {
    const user = userEvent.setup();
    answerPuts();
    const first = renderSection(ready());

    await user.click(toggle("標記員完成標記作業 — 站內通知"));
    await user.click(screen.getByRole("button", { name: "儲存設定" }));

    await waitFor(() => {
      expect(notices).toEqual([{ variant: "success", message: "通知設定已儲存" }]);
    });
    const saved = first.client.getQueryData<{ data: { events: NotificationPreferenceItem[] } }>(
      getGetNotificationPreferencesQueryKey(),
    );
    first.unmount();
    renderSection(ready(saved?.data.events ?? []), first.client);
    expect(toggle("標記員完成標記作業 — 站內通知")).not.toBeChecked();
    expect(toggle("標記員完成標記作業 — 電子郵件")).toBeChecked();
  });
});

describe("通知設定不提供另一頁的入口", () => {
  it("[01-04-S53] 通知設定不提供另一頁的入口: no link, one button", () => {
    renderSection(ready());

    const region = screen.getByRole("region", { name: "通知設定" });
    expect(within(region).queryAllByRole("link")).toHaveLength(0);
    expect(
      within(region)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["儲存設定"]);
  });
});

describe("通知設定的讀取與儲存失敗", () => {
  it.each([
    ["503", () => profileErrorResponse("DATABASE_UNAVAILABLE", 503)],
    ["a failed connection", () => HttpResponse.error()],
  ])(
    "[01-04-S59] 送出後平台沒有回應 (%s): the sentence in the section, the switched values kept",
    async (_label, failure) => {
      const user = userEvent.setup();
      answerPuts(failure);
      renderSection(ready());

      await user.click(toggle("試標完成 — 站內通知"));
      await user.click(screen.getByRole("button", { name: "儲存設定" }));

      const region = screen.getByRole("region", { name: "通知設定" });
      expect(await within(region).findByRole("alert")).toHaveTextContent(UNAVAILABLE);
      expect(toggle("試標完成 — 站內通知")).not.toBeChecked();
      expect(screen.getByRole("button", { name: "儲存設定" })).toBeEnabled();
      expect(notices).toEqual([]);
    },
  );

  it("shows a retry sentence and no switch when the preferences could not be read", async () => {
    const user = userEvent.setup();
    const retry = vi.fn();
    renderSection({ status: "error", retry, traceId: null });

    const region = screen.getByRole("region", { name: "通知設定" });
    expect(within(region).getByRole("alert")).toHaveTextContent(UNAVAILABLE);
    expect(within(region).queryByRole("switch")).not.toBeInTheDocument();
    expect(within(region).queryByRole("button", { name: "儲存設定" })).not.toBeInTheDocument();

    await user.click(within(region).getByRole("button", { name: "重試" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("disables every switch and Save while saving, and sends once on a double click", async () => {
    const user = userEvent.setup();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.put(NOTIFICATION_PREFERENCES_URL, async ({ request }) => {
        puts.push(await request.json());
        await held;
        return HttpResponse.json(preferencesBody());
      }),
    );
    renderSection(ready());

    await user.dblClick(screen.getByRole("button", { name: "儲存設定" }));

    expect(await screen.findByRole("button", { name: "載入中" })).toBeDisabled();
    for (const control of screen.getAllByRole("switch")) {
      expect(control).toBeDisabled();
    }
    release();
    await waitFor(() => {
      expect(notices).toHaveLength(1);
    });
    expect(puts).toHaveLength(1);
  });
});

describe("通知設定區塊的追蹤碼 (error-trace-id)", () => {
  it("[07-01-S80] 讀取失敗附上追蹤碼: sentence, trace id line, then 重試", () => {
    renderSection({ status: "error", retry: vi.fn(), traceId: "9c1d7e2a" });

    const region = screen.getByRole("region", { name: "通知設定" });
    const alert = within(region).getByRole("alert");
    expect(alert).toHaveTextContent(new RegExp(`^${UNAVAILABLE}追蹤碼：9c1d7e2a複製$`));
    const copy = within(alert).getByRole("button", { name: "複製追蹤碼" });
    const retry = within(region).getByRole("button", { name: "重試" });
    expect(copy.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("[07-01-S75] 讀取失敗沒有追蹤碼時只有說明", () => {
    renderSection({ status: "error", retry: vi.fn(), traceId: null });

    const alert = within(screen.getByRole("region", { name: "通知設定" })).getByRole("alert");
    expect(alert).toHaveTextContent(new RegExp(`^${UNAVAILABLE}$`));
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });

  it("[07-01-S80] 儲存失敗附上追蹤碼 and keeps the switched values", async () => {
    const user = userEvent.setup();
    answerPuts(() =>
      HttpResponse.json(
        { ...profileErrorBody("INTERNAL_ERROR"), traceId: "9c1d7e2a" },
        {
          status: 500,
        },
      ),
    );
    renderSection(ready());

    await user.click(toggle("試標完成 — 站內通知"));
    await user.click(screen.getByRole("button", { name: "儲存設定" }));

    const region = screen.getByRole("region", { name: "通知設定" });
    expect(await within(region).findByRole("alert")).toHaveTextContent(
      new RegExp(`^${UNAVAILABLE}追蹤碼：9c1d7e2a複製$`),
    );
    expect(toggle("試標完成 — 站內通知")).not.toBeChecked();
  });

  it("[07-01-S75] 儲存斷線不附追蹤碼", async () => {
    const user = userEvent.setup();
    answerPuts(() => HttpResponse.error());
    renderSection(ready());

    await user.click(screen.getByRole("button", { name: "儲存設定" }));

    const region = screen.getByRole("region", { name: "通知設定" });
    expect(await within(region).findByRole("alert")).toHaveTextContent(
      new RegExp(`^${UNAVAILABLE}$`),
    );
    expect(screen.queryByRole("button", { name: "複製追蹤碼" })).toBeNull();
  });
});
