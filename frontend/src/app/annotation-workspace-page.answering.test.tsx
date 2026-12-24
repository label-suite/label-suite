/**
 * Answering in the workspace on its real route (annotation-answering 9.4; spec
 * 04-02 §進不來的時候 第 5 條, §這一頁讀得到什麼; ui-design §答案放在哪裡; design
 * D5, D12): what an annotator has marked goes with the item and with new
 * settings, and with nothing else; and nothing of it leaves the page. MSW only
 * drives the screen states.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import {
  dragSelect,
  fingerSelects,
} from "@/components/answer-controls/answer-controls.test-helper";
import {
  itemData,
  itemsPageHandler,
  taskBody,
  taskData,
  taskHandler,
} from "@/features/annotation/annotation-list/annotation-fixtures.test-helper";
import {
  EIGHT,
  ENTITY,
  FREE_TEXT,
  SCORE,
  SINGLE,
  input,
} from "@/features/annotation/annotation-workspace/answering/answering-fixtures.test-helper";
import {
  idOf,
  workspaceBackend,
  workspaceUrl,
  type WorkspaceBackend,
} from "@/features/annotation/annotation-workspace/workspace-fixtures.test-helper";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { server } from "@/test/msw-server";
import { HttpResponse } from "msw";

import {
  DASHBOARD_PATH,
  currentRouter,
  currentUrl,
  openAt,
} from "./annotation-list-page.test-helper";

const NOT_SAVED = "目前可以試著作答，還不能儲存或送出；換到別筆、切到別的頁籤或重新整理就會清掉。";
const NOT_SAVED_EN =
  "You can try answering for now, but you can't save or submit yet. Moving to another sample, switching tabs or reloading the page clears it.";
const READ_ONLY = "目前只能閱讀題目，還不能作答。";
const INCOMPLETE = "任務設定不完整，沒有可作答的項目，暫時無法送出標記。請聯絡專案負責人。";

let backend: WorkspaceBackend;

beforeEach(() => {
  backend = workspaceBackend(10);
  backend.outputTypes = [SINGLE];
  backend.prefills = () => [
    { outputType: SINGLE.key, value: { shape: "label", value: "positive" } },
  ];
  server.use(
    ...backend.handlers,
    taskHandler(() => HttpResponse.json(taskBody(taskData()))),
    itemsPageHandler({ items: [itemData()] }),
  );
});

/** Opens the n-th item and waits for its answers and the left column. */
async function open(n = 1): Promise<void> {
  openAt(workspaceUrl(n));
  await screen.findByTestId("ws-annotation-card");
  await screen.findByTestId("ws-sample-list");
}

const card = () => screen.getByTestId("ws-annotation-card");
const choice = (name: string) => within(card()).getByRole("button", { name });
const chosen = () =>
  within(card())
    .getAllByRole("button", { pressed: true })
    .map((each) => each.textContent);
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

/** Changes the prefilled 「positive」 to 「negative」 and leaves the focus on it. */
async function answerNegative(): Promise<void> {
  await userEvent.click(choice("negative"));
  expect(chosen()).toEqual(["negative"]);
}

/** Waits until every read is over. */
async function settled(reads: number): Promise<void> {
  await waitFor(() => {
    expect(backend.asked.length).toBeGreaterThanOrEqual(reads);
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
}

function expectNegativeKept(): void {
  expect(chosen()).toEqual(["negative"]);
  expect(choice("negative")).toHaveFocus();
  expect(screen.queryByTestId("ws-question-skeleton")).toBeNull();
  expect(screen.queryByText(/載入失敗|Couldn't load/)).toBeNull();
}

describe("還不能作答的說明", () => {
  it("stands between the question and the answers, in both languages, with nothing like saving", async () => {
    await open();

    const note = within(screen.getByTestId("ws-content-scroll")).getByRole("note");
    expect(note).toHaveTextContent(NOT_SAVED);
    const question = screen.getByTestId("ws-question-card");
    expect(question.compareDocumentPosition(note)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(note.compareDocumentPosition(card())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.queryByText(/儲存草稿|送出標記|自動儲存/)).toBeNull();

    await act(() => changeInterfaceLanguage("en"));
    expect(await screen.findByText(NOT_SAVED_EN)).toBeVisible();
  });

  it("對話串的任務: says that it can only be read when everything is marked in it, without a card", async () => {
    backend.outputTypes = [ENTITY];
    backend.fields = () => [input("turns", '[{"text": "CANARY-嗨"}]', "json")];
    openAt(workspaceUrl(1));

    expect(await screen.findByText(READ_ONLY)).toBeVisible();
    expect(screen.getByTestId("ws-question-card")).toHaveTextContent("CANARY-嗨");
    expect(screen.queryByTestId("ws-annotation-card")).toBeNull();
    expect(screen.queryByText(NOT_SAVED)).toBeNull();
  });

  it("讀題目途中沒有標記卡: neither the answers nor the sentence before the question is there", async () => {
    await open();
    await waitFor(() => {
      expect(backend.count("item", idOf(2))).toBe(1);
    });
    const release = backend.hold(({ part, id }) => part === "item" && id === idOf(3));
    await userEvent.click(screen.getByRole("link", { name: /^3/ }));

    expect(await screen.findByTestId("ws-question-skeleton")).toBeInTheDocument();
    expect(screen.queryByTestId("ws-annotation-card")).toBeNull();
    expect(screen.queryByRole("note")).toBeNull();
    act(release);
    expect(await screen.findByTestId("ws-annotation-card")).toBeVisible();
  });
});

describe("[04-02-S05] 輸出類型是空的要擋", () => {
  it("has only the one sentence, also when a setting is missing, and moving on still works", async () => {
    // The platform answers an incomplete setting the same way, and does not say what is missing.
    backend.outputTypes = [];
    openAt(workspaceUrl(1));

    const alert = await screen.findByTestId("ws-task-incomplete");
    expect(alert).toHaveTextContent(INCOMPLETE);
    expect(screen.queryByTestId("ws-question-card")).toBeNull();
    expect(screen.queryByTestId("ws-annotation-card")).toBeNull();
    expect(screen.queryByRole("note")).toBeNull();
    await screen.findByTestId("ws-sample-list");
    await press("下一筆");
    expect(currentUrl()).toContain(idOf(2));
    expect(screen.getByTestId("ws-task-incomplete")).toBeVisible();
  });
});

describe("會清掉的", () => {
  it("another item and back", async () => {
    await open();
    await answerNegative();
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    expect(chosen()).toEqual(["positive"]);
    await press("上一筆");
    await screen.findByText("CANARY-題目 1");

    expect(chosen()).toEqual(["positive"]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("another tab and back", async () => {
    await open();
    await answerNegative();
    await act(() => currentRouter().navigate(DASHBOARD_PATH));
    await waitFor(() => {
      expect(screen.queryByTestId("ws-root")).toBeNull();
    });
    await userEvent.click(await screen.findByRole("tab", { name: /CANARY-任務甲/ }));

    await screen.findByTestId("ws-annotation-card");
    expect(chosen()).toEqual(["positive"]);
  });
});

describe("設定改了就重新開始", () => {
  const renamed = {
    ...SINGLE,
    settings: {
      label_options: [
        { name: "positive", color: "#10B981" },
        { name: "很差", color: "#EC4899" },
      ],
    },
  };

  it("the same item with a renamed label starts over from the prefill, without the old label", async () => {
    await open();
    await answerNegative();
    backend.outputTypes = [renamed];
    await act(() => changeInterfaceLanguage("en"));

    await waitFor(() => {
      expect(within(card()).getByRole("button", { name: "很差" })).toBeInTheDocument();
    });
    expect(chosen()).toEqual(["positive"]);
    expect(within(card()).queryByRole("button", { name: "negative" })).toBeNull();
  });

  it("settings that only have other names in another language change nothing", async () => {
    await open();
    await answerNegative();
    backend.outputTypes = [{ ...SINGLE, name: "Single Label" }];
    await act(() => changeInterfaceLanguage("en"));

    expect(await screen.findByRole("heading", { name: "Single Label" })).toBeVisible();
    expectNegativeKept();
  });
});

describe("不會清掉的", () => {
  it("hiding the guidelines", async () => {
    await open();
    await answerNegative();
    await press("收合說明區");

    expect(chosen()).toEqual(["negative"]);
  });

  it("another window size: the answers are not mounted again", async () => {
    await open();
    await answerNegative();
    const before = card();
    act(() => {
      window.innerWidth = 375;
      window.dispatchEvent(new Event("resize"));
    });
    act(() => {
      window.innerWidth = 1440;
      window.dispatchEvent(new Event("resize"));
    });

    expect(card()).toBe(before);
    expectNegativeKept();
  });

  it("換語言後外框讀取失敗: the answers, the focus and the question stay", async () => {
    await open();
    await answerNegative();
    const reads = backend.asked.length;
    backend.trouble.set("frame", "broken");
    await act(() => changeInterfaceLanguage("en"));
    await settled(reads + 1);

    expect(backend.count("frame")).toBe(2);
    expectNegativeKept();
  });

  it("先讀好的下一筆自己的讀取失敗: what was answered meanwhile stays", async () => {
    await open();
    await waitFor(() => {
      expect(backend.count("item", idOf(2))).toBe(1);
    });
    await settled(0);
    backend.trouble.set(idOf(2), "broken");
    const release = backend.hold(({ part, id }) => part === "item" && id === idOf(2));
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    await answerNegative();
    act(release);
    await settled(0);

    expect(backend.count("item", idOf(2))).toBe(2);
    expectNegativeKept();
  });

  it("重新讀取的預填不再帶入: its own read brings the prefill again and changes nothing", async () => {
    await open();
    await waitFor(() => {
      expect(backend.count("item", idOf(2))).toBe(1);
    });
    const release = backend.hold(({ part, id }) => part === "item" && id === idOf(2));
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    await answerNegative();
    act(release);
    await settled(0);

    expectNegativeKept();
  });

  it.each([
    ["denied", "ws-annotation-card"],
    ["notFound", "ws-annotation-card"],
  ] as const)(
    "失去角色時整塊換掉: %s after a change of language leaves nothing",
    async (trouble, id) => {
      await open();
      await answerNegative();
      backend.access = trouble;
      await act(() => changeInterfaceLanguage("en"));

      await waitFor(() => {
        expect(screen.queryByTestId(id)).toBeNull();
      });
      expect(screen.getByTestId("ws-root")).not.toHaveTextContent("CANARY");
    },
  );
});

describe("沒有任何寫入", () => {
  it("answering sends nothing, and leaves nothing in the address or the browser's storage", async () => {
    backend.outputTypes = [...EIGHT];
    backend.fields = () => [input("text", "台積電董事長魏哲家")];
    backend.prefills = () => [];
    await open();
    await settled(0);
    const sent: string[] = [];
    server.events.on("request:start", ({ request }) =>
      sent.push(`${request.method} ${request.url}`),
    );
    const url = currentUrl();
    const kept = () => JSON.stringify([localStorage, sessionStorage]);

    await userEvent.click(choice("negative"));
    await userEvent.type(
      within(card()).getByRole("textbox", { name: "請輸入回答" }),
      "CANARY-answer",
    );
    const [text] = within(card()).getAllByTestId("sequence-source-text");
    if (text === undefined) throw new Error("no text");
    dragSelect(text, 0, 3);
    await userEvent.click(within(card()).getAllByRole("button", { name: "ORG" })[0] as HTMLElement);

    expect(sent.filter((each) => !each.startsWith("GET "))).toEqual([]);
    expect(currentUrl()).toBe(url);
    expect(kept()).not.toMatch(/CANARY-answer|negative/);
    server.events.removeAllListeners();
  });
});

describe("手指的選取還在時換筆", () => {
  it("cancels the count, and takes neither the selection nor a mark to the next item", async () => {
    backend.outputTypes = [ENTITY];
    backend.prefills = () => [];
    backend.fields = (n) => [input("text", `台積電董事長第 ${String(n)} 句`)];
    await open();
    const text = within(card()).getByTestId("sequence-source-text");
    await userEvent.click(choice("ORG"));
    fingerSelects(text, 0, 3);
    await press("下一筆");
    await waitFor(() => {
      expect(within(card()).getByTestId("sequence-source-text")).toHaveTextContent("第 2 句");
    });
    // Longer than a selection has to rest until it counts.
    await act(() => new Promise((resolve) => setTimeout(resolve, 1000)));

    expect(screen.queryAllByTestId("sequence-span")).toHaveLength(0);
    expect(within(card()).queryAllByRole("button", { pressed: true })).toHaveLength(0);
    await press("上一筆");
    await waitFor(() => {
      expect(within(card()).getByTestId("sequence-source-text")).toHaveTextContent("第 1 句");
    });
    expect(screen.queryAllByTestId("sequence-span")).toHaveLength(0);
  });
});

describe("朗讀", () => {
  it("tells what was marked in a line of its own, apart from the place in the list", async () => {
    backend.outputTypes = [ENTITY];
    backend.prefills = () => [];
    backend.fields = () => [input("text", "台積電董事長")];
    await open();
    await userEvent.click(choice("ORG"));
    dragSelect(within(card()).getByTestId("sequence-source-text"), 0, 3);

    expect(screen.getByTestId("ws-answer-status")).toHaveTextContent(
      "已新增 ORG「台積電」，共 1 筆",
    );
    expect(screen.getByTestId("ws-status")).toHaveTextContent(/^$/);
  });
});

describe("外框與題目對不上", () => {
  it("ignores a prefill of an output type the task does not have", async () => {
    backend.prefills = () => [
      { outputType: "gone", value: { shape: "label", value: "CANARY-gone" } },
    ];
    await open();

    expect(within(card()).queryAllByRole("button", { pressed: true })).toHaveLength(0);
    expect(document.body).not.toHaveTextContent("CANARY-gone");
  });
});

describe("題目「重試」成功之後的焦點", () => {
  it("goes to the first heading of the answers when there is no question card", async () => {
    backend.outputTypes = [FREE_TEXT, SCORE];
    backend.trouble.set(idOf(1), "broken");
    openAt(workspaceUrl(1));
    const retry = await within(await screen.findByTestId("ws-question-card")).findByRole("button", {
      name: "重試",
    });
    backend.trouble.clear();
    await userEvent.click(retry);

    await screen.findByTestId("ws-annotation-card");
    expect(screen.queryByTestId("ws-question-card")).toBeNull();
    await waitFor(() => {
      expect(within(card()).getAllByRole("heading")[0]).toHaveFocus();
    });
  });
});
