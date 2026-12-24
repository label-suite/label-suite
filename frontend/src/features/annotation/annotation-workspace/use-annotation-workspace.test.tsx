/**
 * What the workspace shows while it reads, while the reader moves on, and when
 * his own share changes under him (annotation-workspace-open spec
 * annotation-workspace; ui-design §資料來源; api-contract §畫面怎麼處理每一種回應).
 * The stand-in keeps one annotator's share, and a test holds an answer back to
 * put the reads in the order it needs.
 */
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";
import { endSession } from "@/lib/session-signal";
import { server } from "@/test/msw-server";

import {
  column,
  question,
  renderWorkspaceHook,
  rows,
  type RenderedWorkspaceHook,
} from "./render-workspace-hook.test-helper";
import {
  idOf,
  workspaceBackend,
  workspaceUrl,
  type WorkspaceBackend,
} from "./workspace-fixtures.test-helper";

/** Opens the n-th item and waits until its question, the left column and the count are there. */
async function opened(
  backend: WorkspaceBackend,
  n: number,
  more = "",
): Promise<RenderedWorkspaceHook> {
  server.use(...backend.handlers);
  const view = renderWorkspaceHook(workspaceUrl(n, more));
  await screen.findByText(`CANARY-題目 ${String(n)}`);
  await within(column()).findAllByRole("listitem");
  return view;
}

/** Waits until no read is under way, so a count of requests is final. */
async function quiet(view: RenderedWorkspaceHook): Promise<void> {
  await waitFor(() => {
    expect(view.client.isFetching()).toBe(0);
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  await waitFor(() => {
    expect(view.client.isFetching()).toBe(0);
  });
}

/** The item in the address. */
function inAddress(view: RenderedWorkspaceHook): string | null {
  return view.search().get("sample_id");
}

async function press(name: string): Promise<void> {
  await userEvent.click(screen.getByRole("button", { name }));
}

/** Everything the cache holds, as text. */
function cached(view: RenderedWorkspaceHook): string {
  return JSON.stringify(
    view.client
      .getQueryCache()
      .getAll()
      .map((query) => query.state.data ?? null),
  );
}

describe("進來", () => {
  it("shows the skeleton only, with no name, no count and no question, until the frame is back", async () => {
    const backend = workspaceBackend(3);
    const release = backend.hold(({ part }) => part === "frame");
    server.use(...backend.handlers);
    renderWorkspaceHook(workspaceUrl(2));

    expect(await screen.findByText("loading")).toBeVisible();
    await waitFor(() => {
      expect(backend.count("frame")).toBe(1);
    });
    expect(document.body.textContent).not.toMatch(/CANARY|\d/);

    release();
    expect(await screen.findByText("CANARY-題目 2")).toBeVisible();
    expect(screen.getByTestId("place")).toHaveTextContent("2 / 3");
  });

  it("asks with the item of the address, only for the person signed in", async () => {
    const backend = workspaceBackend(3);
    await opened(backend, 2, "&annotator_id=someone-else&reviewer_id=another");

    const frame = backend.asked.find(({ part }) => part === "frame");
    expect(frame?.id).toBe(idOf(2));
    expect(backend.asked.map(({ url }) => url).join()).not.toMatch(/someone-else|another/);
  });

  it.each([
    ["no task", "/annotation/annotation-workspace?sample_id=x&role=annotator"],
    ["no item", workspaceUrl(1).replace(/&sample_id=[^&]+/, "")],
    ["an empty item", workspaceUrl(1).replace(/sample_id=[^&]+/, "sample_id=")],
  ])("goes to the list without reading anything when the address has %s", async (_what, url) => {
    const backend = workspaceBackend(3);
    server.use(...backend.handlers);
    renderWorkspaceHook(url);

    expect(await screen.findByText("leave")).toBeVisible();
    expect(backend.asked).toEqual([]);
  });

  it("goes to the list when nothing of the stage is his", async () => {
    const backend = workspaceBackend(0);
    server.use(...backend.handlers);
    renderWorkspaceHook(workspaceUrl(1));

    expect(await screen.findByText("leave")).toBeVisible();
    expect(backend.count("item")).toBe(0);
  });

  it("does not take a reviewer in, and reads nothing for him", async () => {
    const backend = workspaceBackend(3);
    server.use(...backend.handlers);
    renderWorkspaceHook(workspaceUrl(1).replace("role=annotator", "role=reviewer"));

    expect(await screen.findByText("notFound")).toBeVisible();
    expect(backend.asked).toEqual([]);
  });

  it("writes a missing or unknown role and stage in full, by replacing, and keeps the rest", async () => {
    const backend = workspaceBackend(3);
    server.use(...backend.handlers);
    const view = renderWorkspaceHook(
      workspaceUrl(1).replace("&role=annotator&run_type=dry_run", "&run_type=x&from=mail"),
    );
    await screen.findByText("CANARY-題目 1");

    expect(view.search().get("role")).toBe("annotator");
    expect(view.search().get("run_type")).toBe("dry_run");
    expect(view.search().get("from")).toBe("mail");
    expect(view.navigation()).toBe("REPLACE");
  });

  it("opens his first item when the one in the address is not his, without asking for that one", async () => {
    const backend = workspaceBackend(3);
    server.use(...backend.handlers);
    const view = renderWorkspaceHook(workspaceUrl(99));

    expect(await screen.findByText("CANARY-題目 1")).toBeVisible();
    expect(inAddress(view)).toBe(idOf(1));
    expect(view.navigation()).toBe("REPLACE");
    expect(backend.count("item", idOf(99))).toBe(0);
  });

  it("loads the page of the left column his item is on, 50 rows at a time", async () => {
    const backend = workspaceBackend(200);
    await opened(backend, 120);

    expect(rows()).toHaveLength(50);
    expect(rows()[0]).toMatch(/^101:/);
    expect(backend.asked.find(({ part }) => part === "queue")?.url).toMatch(/limit=50&offset=100/);
  });
});

describe("換一筆", () => {
  it("讀取中看不到舊的題目: the address, the place and the row are the new ones, the question is a skeleton", async () => {
    const backend = workspaceBackend(10);
    const release = backend.hold(({ part, id }) => part === "item" && id === idOf(2));
    const view = await opened(backend, 1);

    await press("下一筆");

    expect(inAddress(view)).toBe(idOf(2));
    expect(screen.getByTestId("place")).toHaveTextContent("2 / 10");
    expect(screen.getByRole("button", { name: /^2:/ })).toHaveAttribute("aria-current", "true");
    expect(question()).toHaveTextContent(/^loading$/);
    expect(document.body.textContent).not.toContain("CANARY-題目 1");

    release();
    expect(await screen.findByText("CANARY-題目 2")).toBeVisible();
  });

  it("does not read the frame again, nor the left column", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 1);
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    await quiet(view);

    expect(backend.count("frame")).toBe(1);
    expect(backend.count("queue")).toBe(1);
  });

  it("連續換筆只顯示最後一筆: five reads are out, the answers come in reverse, the last item stays", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 1);
    await quiet(view);
    const before = backend.count("item");
    const releases: (() => void)[] = [];
    for (const n of [2, 3, 4, 5, 6]) {
      const id = idOf(n);
      const sent = backend.count("item", id);
      releases.push(backend.hold((asked) => asked.part === "item" && asked.id === id));
      await press("下一筆");
      await waitFor(() => {
        expect(backend.count("item", id)).toBe(sent + 1);
      });
    }
    expect(backend.count("item")).toBe(before + 5);
    expect(inAddress(view)).toBe(idOf(6));
    expect(question()).toHaveTextContent(/^loading$/);

    const [last, ...late] = releases.reverse();
    act(() => {
      last?.();
    });
    expect(await screen.findByText("CANARY-題目 6")).toBeVisible();
    for (const release of late) {
      await act(async () => {
        release();
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
      expect(question()).toHaveTextContent(/^CANARY-題目 6$/);
    }
    await quiet(view);
    expect(question()).toHaveTextContent(/^CANARY-題目 6$/);
    expect(inAddress(view)).toBe(idOf(6));
    // The five he asked for and the one read ahead of the last.
    expect(backend.count("item")).toBe(before + 6);
  });

  it("五下連在一起、中間沒有重畫: he is at the sixth, and the ones he passed are not asked for", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 1);
    await quiet(view);
    const next = screen.getByRole("button", { name: "下一筆" });

    act(() => {
      for (let press = 0; press < 5; press += 1) next.click();
    });

    expect(inAddress(view)).toBe(idOf(6));
    expect(await screen.findByText("CANARY-題目 6")).toBeVisible();
    for (const n of [3, 4, 5]) expect(backend.count("item", idOf(n))).toBe(0);
  });

  it("stops at both ends and does not go round", async () => {
    const backend = workspaceBackend(2);
    const view = await opened(backend, 1);

    expect(screen.getByRole("button", { name: "上一筆" })).toBeDisabled();
    await press("下一筆");
    await screen.findByText("CANARY-題目 2");
    expect(screen.getByRole("button", { name: "下一筆" })).toBeDisabled();
    expect(inAddress(view)).toBe(idOf(2));
  });

  it("a row of the left column does the same", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 1);

    await userEvent.click(screen.getByRole("button", { name: /^7:/ }));

    expect(await screen.findByText("CANARY-題目 7")).toBeVisible();
    expect(inAddress(view)).toBe(idOf(7));
    expect(screen.getByTestId("place")).toHaveTextContent("7 / 10");
  });

  it("an item typed into the address is found, also on a page not loaded yet", async () => {
    const backend = workspaceBackend(200);
    const view = await opened(backend, 1);

    view.goTo(workspaceUrl(130));

    expect(await screen.findByText("CANARY-題目 130")).toBeVisible();
    expect(await screen.findByRole("button", { name: /^130:/ })).toBeVisible();
    expect(screen.getByTestId("place")).toHaveTextContent("130 / 200");
  });

  it("loads the neighbouring page before he reaches the edge, and on demand", async () => {
    const backend = workspaceBackend(200);
    const view = await opened(backend, 49);
    await waitFor(() => {
      expect(rows()).toHaveLength(100);
    });
    expect(rows().at(-1)).toMatch(/^100:/);

    await press("往下補");
    await waitFor(() => {
      expect(rows()).toHaveLength(150);
    });
    await quiet(view);
    expect(backend.count("queue")).toBe(3);
  });
});

describe("先讀一筆", () => {
  it("reads the next one ahead, in the direction he moves, so no skeleton is seen", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 5);
    await waitFor(() => {
      expect(backend.count("item", idOf(6))).toBe(1);
    });
    await press("上一筆");
    await screen.findByText("CANARY-題目 4");
    await waitFor(() => {
      expect(backend.count("item", idOf(3))).toBe(1);
    });
    await quiet(view);
    const release = backend.hold(({ part, id }) => part === "item" && id === idOf(3));

    await press("上一筆");

    expect(question()).toHaveTextContent(/^CANARY-題目 3$/);
    release();
  });

  it("先讀好的題目仍要再確認: it was drawn, then taken away and his first item shown, with no reason", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 1);
    await waitFor(() => {
      expect(cached(view)).toContain("CANARY-題目 2");
    });
    backend.share = backend.share.filter((n) => n !== 2);
    const release = backend.hold(({ part, id }) => part === "item" && id === idOf(2));

    await press("下一筆");
    expect(question()).toHaveTextContent("CANARY-題目 2");
    act(release);

    expect(await screen.findByText("CANARY-題目 1")).toBeVisible();
    expect(inAddress(view)).toBe(idOf(1));
    await waitFor(() => {
      expect(screen.getByTestId("place")).toHaveTextContent("1 / 9");
    });
    expect(document.body.textContent).not.toContain("CANARY-題目 2");
  });

  it("先讀的那一筆不能讀: only that copy goes, the page does not move and the frame is not read again", async () => {
    const backend = workspaceBackend(10);
    backend.trouble.set(idOf(2), "notFound");
    const view = await opened(backend, 1);
    await waitFor(() => {
      expect(backend.count("item", idOf(2))).toBe(1);
    });
    await quiet(view);

    expect(question()).toHaveTextContent(/^CANARY-題目 1$/);
    expect(inAddress(view)).toBe(idOf(1));
    expect(rows()).toHaveLength(10);
    expect(backend.count("frame")).toBe(1);
  });

  it("keeps three items in memory at most, however far he goes", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 1);
    for (const n of [2, 3, 4, 5]) {
      await press("下一筆");
      await screen.findByText(`CANARY-題目 ${String(n)}`);
      await quiet(view);
    }

    const kept = [...cached(view).matchAll(/CANARY-題目 (\d+)/g)].map(([, n]) => n);
    expect([...new Set(kept)].sort()).toEqual(["4", "5", "6"]);
  });
});

describe("外框的回應怎麼用", () => {
  it("外框還沒回來就換筆: he stays at the third, the counts are new, and the address does not move", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 2);
    await quiet(view);
    const release = backend.hold(({ part, id }) => part === "frame" && id === idOf(2));
    backend.submitted.add(1);
    backend.guidelineText = "CANARY-指引 新版";
    view.unmount();
    const again = renderWorkspaceHook(workspaceUrl(2), view.client);
    await screen.findByText("CANARY-題目 2");
    expect(screen.getByTestId("submitted")).toHaveTextContent("0");

    await press("下一筆");
    await screen.findByText("CANARY-題目 3");
    act(release);

    await waitFor(() => {
      expect(screen.getByTestId("submitted")).toHaveTextContent("1");
    });
    expect(screen.getByTestId("guideline")).toHaveTextContent("CANARY-指引 新版");
    await quiet(again);
    expect(inAddress(again)).toBe(idOf(3));
    expect(question()).toHaveTextContent(/^CANARY-題目 3$/);
    // The late answer was about the second item, so the third is asked for, once.
    expect(backend.count("frame", idOf(3))).toBe(1);
  });

  it("目前那一筆改派給別人: back on the tab he is at his first item, one item less, without a word", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 3);
    await quiet(view);
    view.unmount();
    backend.share = backend.share.filter((n) => n !== 3);

    const again = renderWorkspaceHook(workspaceUrl(3), view.client);

    expect(await screen.findByText("CANARY-題目 1")).toBeVisible();
    await waitFor(() => {
      expect(screen.getByTestId("place")).toHaveTextContent("1 / 9");
    });
    expect(inAddress(again)).toBe(idOf(1));
    await waitFor(() => {
      expect(rows()).toHaveLength(9);
    });
  });

  it("後面的一筆改派之後仍走得過去: first, second, third, then what was the fifth", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 3);
    await quiet(view);
    backend.share = backend.share.filter((n) => n !== 4);

    await press("下一筆");
    expect(await screen.findByText("CANARY-題目 1")).toBeVisible();
    await waitFor(() => {
      expect(rows()).toHaveLength(9);
    });
    expect(rows().join()).not.toContain("摘要 4");

    for (const n of [2, 3, 5]) {
      await press("下一筆");
      expect(await screen.findByText(`CANARY-題目 ${String(n)}`)).toBeVisible();
      await quiet(view);
      expect(inAddress(view)).toBe(idOf(n));
    }
    expect(screen.getByTestId("place")).toHaveTextContent("4 / 9");
  });

  it("很長的清單在重讀途中換筆: the column is loaded around the item he is at now", async () => {
    const backend = workspaceBackend(200);
    const view = await opened(backend, 120);
    await quiet(view);
    backend.share = backend.share.filter((n) => n !== 121);
    const frames = backend.count("frame");
    const release = backend.hold(({ part, id }) => part === "frame" && id === idOf(121));

    await press("下一筆");
    await waitFor(() => {
      expect(backend.count("frame", idOf(121))).toBe(1);
    });
    view.goTo(workspaceUrl(122));
    act(release);

    expect(await screen.findByText("CANARY-題目 122")).toBeVisible();
    await waitFor(() => {
      expect(screen.getByTestId("place")).toHaveTextContent("121 / 199");
    });
    expect(await screen.findByRole("button", { name: /^121:.*摘要 122$/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(screen.getByRole("button", { name: "上一筆" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "下一筆" })).toBeEnabled();
    await quiet(view);
    expect(inAddress(view)).toBe(idOf(122));
    expect(backend.count("frame", idOf(122))).toBe(1);
    expect(backend.count("frame")).toBe(frames + 2);
  });

  it("keeps 「下一筆」 usable while the frame is asked again, from the rows he already has", async () => {
    const backend = workspaceBackend(200);
    const view = await opened(backend, 120);
    await quiet(view);
    backend.share = backend.share.filter((n) => n !== 121);
    const release = backend.hold(({ part, id }) => part === "frame" && id === idOf(121));

    await press("下一筆");
    await waitFor(() => {
      expect(backend.count("frame", idOf(121))).toBe(1);
    });
    await press("下一筆");
    expect(inAddress(view)).toBe(idOf(122));
    act(release);

    await waitFor(() => {
      expect(screen.getByTestId("place")).toHaveTextContent("121 / 199");
    });
    expect(inAddress(view)).toBe(idOf(122));
  });

  it("goes to the list when the share is empty now", async () => {
    const backend = workspaceBackend(3);
    await opened(backend, 1);
    backend.share = [];

    await press("下一筆");

    expect(await screen.findByText("leave")).toBeVisible();
  });
});

describe("自動重讀有上限", () => {
  it("the question: the frame says it is his, it is read once more, then it is a failure with Retry", async () => {
    const backend = workspaceBackend(3);
    const view = await opened(backend, 1);
    await quiet(view);
    backend.trouble.set(idOf(2), "notFound");
    const ahead = backend.count("item", idOf(2));

    await press("下一筆");

    expect(await screen.findByRole("button", { name: "重試題目" })).toBeVisible();
    await quiet(view);
    expect(backend.count("item", idOf(2)) - ahead).toBe(2);
    expect(backend.count("frame")).toBe(2);
    expect(rows()).toHaveLength(3);
    expect(inAddress(view)).toBe(idOf(2));

    backend.trouble.clear();
    await press("重試題目");
    expect(await screen.findByText("CANARY-題目 2")).toBeVisible();
  });

  it("the left column: the total and the count disagree, both are read once more, then it is a failure", async () => {
    const backend = workspaceBackend(3);
    backend.total = 7;
    server.use(...backend.handlers);
    const view = renderWorkspaceHook(workspaceUrl(1));

    expect(await screen.findByRole("button", { name: "重試左欄" })).toBeVisible();
    await quiet(view);
    expect(backend.count("queue")).toBe(2);
    expect(backend.count("frame")).toBe(2);
    // The question, the count and the place do not need the column.
    expect(question()).toHaveTextContent("CANARY-題目 1");
    expect(screen.getByTestId("place")).toHaveTextContent("1 / 3");
    expect(screen.getByRole("button", { name: "下一筆" })).toBeDisabled();

    backend.total = null;
    await press("重試左欄");
    await waitFor(() => {
      expect(rows()).toHaveLength(3);
    });
  });

  it("the left column: the row at his place is another item", async () => {
    const backend = workspaceBackend(3);
    server.use(...backend.handlers);
    // The frame is worded before the change and given after it.
    const release = backend.hold(({ part }) => part === "frame");
    const view = renderWorkspaceHook(workspaceUrl(2));
    await waitFor(() => {
      expect(backend.count("frame")).toBe(1);
    });
    backend.share = [2, 1, 3];
    release();

    await screen.findByText("CANARY-題目 2");
    await waitFor(() => {
      expect(rows()[0]).toBe("1:CANARY-摘要 2");
    });
    await quiet(view);
    expect(screen.getByTestId("place")).toHaveTextContent("1 / 3");
    expect(backend.count("frame")).toBe(2);
    expect(backend.count("queue")).toBe(2);
  });

  it("a refused page of the left column asks the frame once, then it is a failure of that column", async () => {
    const backend = workspaceBackend(3);
    backend.trouble.set("queue", "notFound");
    server.use(...backend.handlers);
    const view = renderWorkspaceHook(workspaceUrl(1));

    expect(await screen.findByRole("button", { name: "重試左欄" })).toBeVisible();
    await quiet(view);
    expect(backend.count("frame")).toBe(2);
    expect(backend.count("queue")).toBe(2);
    expect(question()).toHaveTextContent("CANARY-題目 1");
  });
});

describe("失去角色、權限關掉與失敗", () => {
  it("連按三次之後才發現失去角色: the address is the last item that was confirmed", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 1);
    await quiet(view);
    const releases = [2, 3].map((n) =>
      backend.hold(({ part, id }) => part === "item" && id === idOf(n)),
    );
    backend.access = "notFound";

    for (let time = 0; time < 3; time += 1) await press("下一筆");

    expect(await screen.findByText("notFound")).toBeVisible();
    for (const release of releases) act(release);
    await quiet(view);
    expect(inAddress(view)).toBe(idOf(1));
    expect(screen.getByText("notFound")).toBeVisible();
    expect(cached(view)).not.toContain("CANARY");
  });

  it("does not come back by itself, reads nothing more, and opens again once the page is entered again", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 1);
    backend.access = "notFound";
    await press("下一筆");
    await screen.findByText("notFound");
    await quiet(view);
    const asked = backend.asked.length;

    backend.access = null;
    await quiet(view);
    expect(screen.getByText("notFound")).toBeVisible();
    expect(backend.asked).toHaveLength(asked);

    view.unmount();
    renderWorkspaceHook(workspaceUrl(1), view.client);
    expect(await screen.findByText("CANARY-題目 1")).toBeVisible();
  });

  it("shows nothing of before while it is found out on the way back to the tab, once it is known", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 2);
    await quiet(view);
    view.unmount();
    backend.access = "notFound";

    const again = renderWorkspaceHook(workspaceUrl(2), view.client);
    expect(question()).toHaveTextContent("CANARY-題目 2");

    expect(await screen.findByText("notFound")).toBeVisible();
    expect(document.body.textContent).not.toContain("CANARY");
    await quiet(again);
    expect(cached(again)).not.toContain("CANARY");
    expect(inAddress(again)).toBe(idOf(2));
  });

  it.each(["frame", "queue", "item"] as const)(
    "a closed cell found by the %s is the denied screen, and the cache is empty",
    async (part) => {
      const backend = workspaceBackend(3);
      backend.trouble.set(part, "denied");
      server.use(...backend.handlers);
      const view = renderWorkspaceHook(workspaceUrl(1));

      expect(await screen.findByText("denied")).toBeVisible();
      await quiet(view);
      expect(cached(view)).not.toContain("CANARY");
    },
  );

  it("a 401 that does not end the sign-in is a failure with Retry, not a task that is not found", async () => {
    const backend = workspaceBackend(3);
    backend.access = "signedOut";
    server.use(...backend.handlers);
    const view = renderWorkspaceHook(workspaceUrl(1));
    await waitFor(() => {
      expect(backend.count("frame")).toBeGreaterThan(0);
    });

    expect(await screen.findByText(/整頁失敗/)).toBeVisible();
    expect(inAddress(view)).toBe(idOf(1));
  });

  it("a failure while the share is asked for again is one of the whole page, not an empty one", async () => {
    const backend = workspaceBackend(3);
    const view = await opened(backend, 1);
    await quiet(view);
    backend.share = [1, 3];
    backend.trouble.set("frame", "broken");

    await press("下一筆");

    expect(await screen.findByText(/整頁失敗/)).toBeVisible();
    expect(document.body.textContent).not.toMatch(/CANARY|0/);
    backend.trouble.clear();
    await press("重試整頁");
    expect(await screen.findByText("CANARY-題目 1")).toBeVisible();
    await quiet(view);
    expect(inAddress(view)).toBe(idOf(1));
    expect(rows()).toHaveLength(2);
  });

  it("a failure of the frame is one of the whole page, and Retry reads it again", async () => {
    const backend = workspaceBackend(3);
    backend.trouble.set("frame", "broken");
    server.use(...backend.handlers);
    renderWorkspaceHook(workspaceUrl(1));

    expect(await screen.findByText(/整頁失敗/)).toBeVisible();
    backend.trouble.clear();
    await press("重試整頁");
    expect(await screen.findByText("CANARY-題目 1")).toBeVisible();
  });

  it("a failure of the question leaves the column alone; Retry stays on screen while it reads", async () => {
    const backend = workspaceBackend(3);
    backend.trouble.set(idOf(1), "broken");
    server.use(...backend.handlers);
    renderWorkspaceHook(workspaceUrl(1));

    const retry = await screen.findByRole("button", { name: "重試題目" });
    await waitFor(() => {
      expect(rows()).toHaveLength(3);
    });
    const release = backend.hold(({ part, id }) => part === "item" && id === idOf(1));
    backend.trouble.clear();
    await userEvent.click(retry);
    expect(retry).toHaveAttribute("aria-busy", "true");
    expect(backend.count("frame")).toBe(1);

    release();
    expect(await screen.findByText("CANARY-題目 1")).toBeVisible();
  });

  it("a failure of the column leaves the question alone, and Retry brings the rows", async () => {
    const backend = workspaceBackend(3);
    backend.trouble.set("queue", "broken");
    server.use(...backend.handlers);
    renderWorkspaceHook(workspaceUrl(1));

    expect(await screen.findByRole("button", { name: "重試左欄" })).toBeVisible();
    expect(await screen.findByText("CANARY-題目 1")).toBeVisible();
    expect(screen.getByRole("button", { name: "下一筆" })).toBeDisabled();

    backend.trouble.clear();
    await press("重試左欄");
    await waitFor(() => {
      expect(rows()).toHaveLength(3);
    });
  });

  it.each([
    ["frame", /CANARY/],
    ["queue", /CANARY-摘要/],
    ["item", /CANARY-題目/],
  ] as const)(
    "an answer of the %s that arrives after the session has ended is neither shown nor kept",
    async (part, content) => {
      const backend = workspaceBackend(3);
      server.use(...backend.handlers);
      const release = backend.hold((asked) => asked.part === part);
      const view = renderWorkspaceHook(workspaceUrl(1));
      await waitFor(() => {
        expect(backend.count(part)).toBe(1);
      });

      act(() => {
        endSession(view.client);
      });
      await act(async () => {
        release();
        await new Promise((resolve) => setTimeout(resolve, 30));
      });

      expect(cached(view)).not.toMatch(content);
      expect(document.body.textContent).not.toMatch(content);
      expect(document.body.textContent).not.toMatch(/失敗|failed/);
    },
  );
});

describe("另一個任務、另一個標記階段", () => {
  it("shows nothing of the former stage while the other one is read", async () => {
    const backend = workspaceBackend(3);
    const view = await opened(backend, 2);
    const release = backend.hold(({ url }) => url.includes("official_run"));

    view.goTo(workspaceUrl(2).replace("dry_run", "official_run"));

    expect(await screen.findByText("loading")).toBeVisible();
    expect(document.body.textContent).not.toContain("CANARY");
    release();
    expect(await screen.findByText("CANARY-題目 2")).toBeVisible();
  });

  it("drops an answer of the former stage that arrives late", async () => {
    const backend = workspaceBackend(3);
    const late = backend.hold(({ part, url }) => part === "frame" && url.includes("dry_run"));
    server.use(...backend.handlers);
    backend.taskName = "CANARY-舊的";
    const view = renderWorkspaceHook(workspaceUrl(2));
    await waitFor(() => {
      expect(backend.count("frame")).toBe(1);
    });
    backend.share = [3];
    view.goTo(workspaceUrl(3).replace("dry_run", "official_run"));
    await screen.findByText("CANARY-題目 3");

    late();
    await quiet(view);

    expect(screen.getByTestId("place")).toHaveTextContent("1 / 1");
    expect(inAddress(view)).toBe(idOf(3));
  });
});

describe("切換語言", () => {
  it("作業中途換語言: the page stays until the new words are there, at the same item, not read again", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 3);
    await quiet(view);
    const items = backend.count("item", idOf(3));
    const release = backend.hold(({ language }) => language.startsWith("en"));

    await act(() => changeInterfaceLanguage("en"));

    await waitFor(() => {
      expect(backend.asked.some(({ language }) => language.startsWith("en"))).toBe(true);
    });
    expect(question()).toHaveTextContent("CANARY-題目 3");
    expect(rows()[2]).toBe("3:CANARY-摘要 3");
    expect(screen.getByTestId("guideline")).toHaveTextContent("CANARY-指引");

    act(release);
    await waitFor(() => {
      expect(rows()[2]).toBe("3:CANARY-summary 3");
    });
    await quiet(view);
    expect(inAddress(view)).toBe(idOf(3));
    expect(backend.count("item", idOf(3))).toBe(items);
  });

  it("換過語言之後失去角色: nothing read in either language is left", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 3);
    await act(() => changeInterfaceLanguage("en"));
    await waitFor(() => {
      expect(rows()[2]).toBe("3:CANARY-summary 3");
    });
    await quiet(view);
    backend.access = "notFound";

    await press("下一筆");
    expect(await screen.findByText("notFound")).toBeVisible();
    await quiet(view);
    expect(cached(view)).not.toContain("CANARY");

    await act(() => changeInterfaceLanguage("zh-TW"));
    await quiet(view);
    expect(document.body.textContent).not.toContain("CANARY");
    expect(cached(view)).not.toContain("CANARY");
  });
});

describe("已經畫出來的題目，讀取失敗時留著", () => {
  /** Waits until every read is over and nothing more of the page changed. */
  async function expectKept(view: RenderedWorkspaceHook, n: number): Promise<void> {
    await quiet(view);
    expect(question()).toHaveTextContent(new RegExp(`^CANARY-題目 ${String(n)}$`));
    expect(screen.queryByText(/整頁失敗/)).toBeNull();
    expect(screen.queryByRole("button", { name: "重試題目" })).toBeNull();
  }

  it("after a change of language whose reads fail, and reads the new words at the next move", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 3);
    await quiet(view);
    backend.trouble.set("frame", "broken");

    await act(() => changeInterfaceLanguage("en"));
    await waitFor(() => {
      expect(backend.count("frame")).toBe(2);
    });

    await expectKept(view, 3);
    backend.trouble.clear();
    await press("下一筆");
    await screen.findByText("CANARY-題目 4");
    await waitFor(() => {
      expect(backend.count("frame")).toBe(3);
    });
    await expectKept(view, 4);
  });

  it("when its own read fails after it was read ahead", async () => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 1);
    await waitFor(() => {
      expect(cached(view)).toContain("CANARY-題目 2");
    });
    await quiet(view);
    backend.trouble.set(idOf(2), "broken");

    await press("下一筆");
    await waitFor(() => {
      expect(backend.count("item", idOf(2))).toBe(2);
    });

    await expectKept(view, 2);
  });

  it.each(["frame", "item"] as const)(
    "when the %s of the open item fails in the background",
    async (part) => {
      const backend = workspaceBackend(10);
      const view = await opened(backend, 1);
      await quiet(view);
      const before = backend.count(part);
      backend.trouble.set(part, "broken");

      await act(async () => {
        await view.client.refetchQueries({ predicate: ({ queryKey }) => queryKey.includes(part) });
      });

      expect(backend.count(part)).toBeGreaterThan(before);
      await expectKept(view, 1);
    },
  );

  it.each([
    ["denied", "denied"],
    ["notFound", "notFound"],
  ] as const)(
    "but not when the new language's frame answers that it is %s",
    async (trouble, kind) => {
      const backend = workspaceBackend(10);
      const view = await opened(backend, 3);
      await quiet(view);
      backend.access = trouble;

      await act(() => changeInterfaceLanguage("en"));

      expect(await screen.findByText(kind)).toBeVisible();
      await quiet(view);
      expect(document.body.textContent).not.toContain("CANARY");
      expect(cached(view)).not.toContain("CANARY");
    },
  );

  it.each([
    ["denied", "denied"],
    ["notFound", "notFound"],
  ] as const)("nor when the item read ahead turns out to be %s", async (trouble, kind) => {
    const backend = workspaceBackend(10);
    const view = await opened(backend, 1);
    await waitFor(() => {
      expect(cached(view)).toContain("CANARY-題目 2");
    });
    await quiet(view);
    backend.access = trouble;

    await press("下一筆");

    expect(await screen.findByText(kind)).toBeVisible();
    await quiet(view);
    expect(document.body.textContent).not.toContain("CANARY");
  });

  it("offers Retry for the left column when the frame it waits for fails", async () => {
    const backend = workspaceBackend(3);
    const view = await opened(backend, 1);
    await quiet(view);
    backend.trouble.set("queue", "notFound");
    backend.trouble.set("frame", "broken");

    await act(async () => {
      await view.client.refetchQueries({ predicate: ({ queryKey }) => queryKey.includes("queue") });
    });

    expect(await screen.findByRole("button", { name: "重試左欄" })).toBeVisible();
    await expectKept(view, 1);
    backend.trouble.clear();
    await press("重試左欄");
    await waitFor(() => {
      expect(rows()).toHaveLength(3);
    });
  });
});

describe("輸出類型", () => {
  it("is not replaced by anything when there is none, and moving on still works", async () => {
    const backend = workspaceBackend(3);
    backend.outputTypes = [];
    server.use(...backend.handlers);
    const view = renderWorkspaceHook(workspaceUrl(1));

    await waitFor(() => {
      expect(question()).toHaveTextContent(/^incomplete$/);
    });
    await waitFor(() => {
      expect(rows()).toHaveLength(3);
    });
    await press("下一筆");
    expect(inAddress(view)).toBe(idOf(2));
    expect(question()).toHaveTextContent(/^incomplete$/);
  });
});
