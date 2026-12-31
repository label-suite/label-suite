/**
 * What the annotation workspace keeps in memory and what it lets go of
 * (annotation-workspace-open ui-design §資料來源; design D3, D7): after a tab
 * is closed or the role is gone, nothing that was read may be left to draw.
 */
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

import {
  aheadKey,
  dropQueue,
  dropWorkspace,
  frameKey,
  itemKey,
  keepItems,
  otherLanguageKey,
  queueKey,
  queuePageKey,
  releaseAnnotationWorkspaceCaches,
  showWritten,
  type WorkspaceScope,
  type Written,
} from "./annotation-workspace-cache";

const A = "5c1a9c34-2f7d-4e0b-8a6d-1b3f5d7e9a01";
const B = "9e8d7c6b-5a49-4382-9170-6f5e4d3c2b1a";
const WORKSPACE = "/annotation/annotation-workspace";

const DRY: WorkspaceScope = { taskId: A, role: "annotator", runType: "dry_run" };
const OFFICIAL: WorkspaceScope = { ...DRY, runType: "official_run" };
const OTHER: WorkspaceScope = { ...DRY, taskId: B };

/** Puts all three reads of `scope` in the cache, the frame and the queue in both languages. */
function fill(client: QueryClient, scope: WorkspaceScope): void {
  for (const language of ["zh-TW", "en"]) {
    client.setQueryData(frameKey(scope, language), "CANARY-frame");
    client.setQueryData(queuePageKey(scope, language, 0), "CANARY-page-0");
    client.setQueryData(queuePageKey(scope, language, 50), "CANARY-page-50");
  }
  for (const id of ["i1", "i2", "i3"]) client.setQueryData(itemKey(scope, id), `CANARY-${id}`);
  client.setQueryData(aheadKey(scope, "i4"), "CANARY-i4");
}

/** How many reads of `scope` are cached. */
function count(client: QueryClient, scope: WorkspaceScope): number {
  return client
    .getQueryCache()
    .getAll()
    .filter(({ queryKey }) =>
      [scope.taskId, scope.role, scope.runType].every((part) => queryKey.includes(part)),
    ).length;
}

/** All ten reads that {@link fill} makes. */
const ALL = 10;

function url(scope: WorkspaceScope, item = "i1"): string {
  return `${WORKSPACE}?task_id=${scope.taskId}&sample_id=${item}&role=${scope.role}&run_type=${scope.runType}`;
}

describe("the keys", () => {
  it("name the task, the role and the stage, so one task never shows another's data", () => {
    const keys = [DRY, OFFICIAL, OTHER, { ...DRY, role: "reviewer" } as const].map((scope) =>
      JSON.stringify([frameKey(scope, "en"), queuePageKey(scope, "en", 0), itemKey(scope, "i1")]),
    );

    expect(new Set(keys).size).toBe(4);
  });

  it("give the frame and the queue one entry per language, and an item one for all", () => {
    expect(frameKey(DRY, "en")).not.toEqual(frameKey(DRY, "zh-TW"));
    expect(queuePageKey(DRY, "en", 0)).not.toEqual(queuePageKey(DRY, "zh-TW", 0));
    expect(queuePageKey(DRY, "en", 0)).not.toEqual(queuePageKey(DRY, "en", 50));
    expect(queuePageKey(DRY, "en", 0).slice(0, -1)).toEqual([...queueKey(DRY, "en")]);
    expect(JSON.stringify(itemKey(DRY, "i1"))).not.toContain('"en"');
  });
});

describe("an item read ahead", () => {
  it("is not the item's own read, so moving there never takes it for confirmed", () => {
    expect(aheadKey(DRY, "i1")).not.toEqual(itemKey(DRY, "i1"));
  });
});

describe("otherLanguageKey", () => {
  it("gives the newest answer in another language, for the frame and for the same page", () => {
    const client = new QueryClient();
    client.setQueryData(frameKey(DRY, "zh-TW"), "older", { updatedAt: 1 });
    client.setQueryData(frameKey(DRY, "fr"), "newer", { updatedAt: 2 });
    client.setQueryData(queuePageKey(DRY, "zh-TW", 0), "page-0");
    client.setQueryData(queuePageKey(DRY, "zh-TW", 50), "page-50");

    expect(client.getQueryData(otherLanguageKey(client, frameKey(DRY, "en")))).toBe("newer");
    expect(client.getQueryData(otherLanguageKey(client, queuePageKey(DRY, "en", 50)))).toBe(
      "page-50",
    );
  });

  it("gives nothing of another task, another stage or another page", () => {
    const client = new QueryClient();
    fill(client, OTHER);
    fill(client, OFFICIAL);
    client.setQueryData(queuePageKey(DRY, "zh-TW", 0), "page-0");

    expect(client.getQueryData(otherLanguageKey(client, frameKey(DRY, "en")))).toBeUndefined();
    expect(
      client.getQueryData(otherLanguageKey(client, queuePageKey(DRY, "en", 50))),
    ).toBeUndefined();
  });
});

describe("releaseAnnotationWorkspaceCaches", () => {
  it("keeps what an open workspace tab holds and drops the task no tab shows", () => {
    const client = new QueryClient();
    fill(client, DRY);
    fill(client, OTHER);

    releaseAnnotationWorkspaceCaches(client, [url(DRY)]);

    expect(count(client, DRY)).toBe(ALL);
    expect(count(client, OTHER)).toBe(0);
  });

  it("drops the stage the tab has left", () => {
    const client = new QueryClient();
    fill(client, DRY);
    fill(client, OFFICIAL);

    releaseAnnotationWorkspaceCaches(client, [url(OFFICIAL)]);

    expect(count(client, DRY)).toBe(0);
    expect(count(client, OFFICIAL)).toBe(ALL);
  });

  it("reads a missing role and stage as the annotator and the dry run", () => {
    const client = new QueryClient();
    fill(client, DRY);

    releaseAnnotationWorkspaceCaches(client, [`${WORKSPACE}?task_id=${A}&sample_id=i1`]);

    expect(count(client, DRY)).toBe(ALL);
  });

  it("is not held by the list of the same task, nor by a workspace address without a task", () => {
    const client = new QueryClient();
    fill(client, DRY);
    client.setQueryData(["/api/v1/tasks", { limit: 20 }], "other page");

    releaseAnnotationWorkspaceCaches(client, [
      url(DRY).replace("annotation-workspace", "annotation-list"),
      WORKSPACE,
    ]);

    expect(client.getQueryCache().getAll()).toHaveLength(1);
    expect(client.getQueryData(["/api/v1/tasks", { limit: 20 }])).toBe("other page");
  });
});

describe("a project leader's workspace", () => {
  it("is its own: neither the annotator's tab of the task holds it, nor it the annotator's reads", () => {
    const client = new QueryClient();
    const LEADER: WorkspaceScope = { ...DRY, role: "project_leader" };
    fill(client, DRY);
    fill(client, LEADER);

    releaseAnnotationWorkspaceCaches(client, [
      `${WORKSPACE}?task_id=${A}&role=project_leader&run_type=dry_run&exception_id=e1`,
    ]);

    expect(count(client, LEADER)).toBe(ALL);
    expect(count(client, DRY)).toBe(0);
  });
});

describe("dropWorkspace", () => {
  it("leaves nothing of the task in that role: both languages, both stages, the item read ahead", () => {
    const client = new QueryClient();
    fill(client, DRY);
    fill(client, OFFICIAL);
    fill(client, OTHER);

    dropWorkspace(client, DRY);

    expect(count(client, DRY)).toBe(0);
    expect(count(client, OFFICIAL)).toBe(0);
    expect(count(client, OTHER)).toBe(ALL);
  });

  it("cancels a read under way, so its answer does not come back into the cache", async () => {
    const client = new QueryClient();
    let answer: (value: string) => void = () => undefined;
    let signal: AbortSignal | undefined;
    const read = client
      .query({
        queryKey: itemKey(DRY, "i2"),
        queryFn: (context) => {
          signal = context.signal;
          return new Promise<string>((resolve) => {
            answer = resolve;
          });
        },
      })
      .catch(() => "cancelled");
    await vi.waitFor(() => {
      expect(signal).toBeDefined();
    });

    dropWorkspace(client, DRY);
    answer("CANARY-late");

    await expect(read).resolves.toBe("cancelled");
    expect(signal?.aborted).toBe(true);
    expect(count(client, DRY)).toBe(0);
  });
});

describe("showWritten", () => {
  const frameOf = (submittedCount: number) => ({ frame: { submittedCount, itemCount: 5 } });
  const written = {
    item: { data: { datasetItemId: "i1", answer: { status: "submitted" } } },
    isFirstSubmission: true,
  } as unknown as Written;
  const countIn = (client: QueryClient, language: string) =>
    client.getQueryData<ReturnType<typeof frameOf>>(frameKey(DRY, language))?.frame.submittedCount;

  it.each([
    ["the page is there", true],
    ["no page shows it any more", false],
  ])(
    "a frame asked for before the write does not take the progress back: %s",
    async (_name, isShown) => {
      const client = new QueryClient();
      for (const language of ["zh-TW", "en"])
        client.setQueryData(frameKey(DRY, language), frameOf(0));
      const answers: ((frame: ReturnType<typeof frameOf>) => void)[] = [];
      const options = {
        queryKey: frameKey(DRY, "en"),
        queryFn: () =>
          new Promise<ReturnType<typeof frameOf>>((resolve) => {
            answers.push(resolve);
          }),
      };
      const stop = isShown
        ? new QueryObserver(client, options).subscribe(() => undefined)
        : () => undefined;
      if (!isShown) void client.query(options).catch(() => undefined);
      await vi.waitFor(() => {
        expect(answers).toHaveLength(1);
      });

      await showWritten(client, DRY, written);
      answers[0]?.(frameOf(0));
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(countIn(client, "en")).toBe(1);
      expect(countIn(client, "zh-TW")).toBe(1);
      stop();
    },
  );
});

describe("dropQueue", () => {
  it("drops every page of the left column in both languages, and nothing else", () => {
    const client = new QueryClient();
    fill(client, DRY);
    fill(client, OFFICIAL);

    dropQueue(client, DRY);

    expect(client.getQueryData(queuePageKey(DRY, "zh-TW", 0))).toBeUndefined();
    expect(client.getQueryData(queuePageKey(DRY, "en", 50))).toBeUndefined();
    expect(client.getQueryData(frameKey(DRY, "en"))).toBe("CANARY-frame");
    expect(client.getQueryData(itemKey(DRY, "i1"))).toBe("CANARY-i1");
    expect(count(client, OFFICIAL)).toBe(ALL);
  });
});

describe("keepItems", () => {
  it("keeps the items it is given and drops the others of the same task and stage", () => {
    const client = new QueryClient();
    fill(client, DRY);
    fill(client, OTHER);

    keepItems(client, DRY, ["i1", "i3"]);

    expect(client.getQueryData(itemKey(DRY, "i1"))).toBe("CANARY-i1");
    expect(client.getQueryData(itemKey(DRY, "i2"))).toBeUndefined();
    expect(client.getQueryData(itemKey(DRY, "i3"))).toBe("CANARY-i3");
    expect(client.getQueryData(aheadKey(DRY, "i4"))).toBeUndefined();
    expect(client.getQueryData(frameKey(DRY, "en"))).toBe("CANARY-frame");
    expect(count(client, OTHER)).toBe(ALL);
  });

  it("never takes away an item that is on the screen", () => {
    const client = new QueryClient();
    fill(client, DRY);
    const stop = new QueryObserver(client, {
      queryKey: itemKey(DRY, "i2"),
      queryFn: () => "CANARY-read again",
      staleTime: Infinity,
    }).subscribe(() => undefined);

    keepItems(client, DRY, ["i1"]);
    expect(client.getQueryData(itemKey(DRY, "i2"))).toBe("CANARY-i2");

    stop();
    keepItems(client, DRY, ["i1"]);
    expect(client.getQueryData(itemKey(DRY, "i2"))).toBeUndefined();
  });
});
