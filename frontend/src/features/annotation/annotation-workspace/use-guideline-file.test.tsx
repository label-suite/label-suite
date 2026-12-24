/**
 * Opening a file of the instructions beside the workspace's own reads
 * (annotation-workspace-instructions spec annotation-guideline-files; api-contract
 * §畫面怎麼處理每一種回應): what is asked for, what is kept, and what a refusal does.
 */
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import type { GuidelineFileData } from "@/api/generated/label-suite.schemas";
import { createQueryClient } from "@/app/query-client";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { endSession } from "@/lib/session-signal";
import { server } from "@/test/msw-server";

import { releaseAnnotationWorkspaceCaches } from "./annotation-workspace-cache";
import { GuidelineFileList } from "./guideline-file-list";
import { GuidelineLayer } from "./guideline-layer";
import { useAnnotationWorkspace } from "./use-annotation-workspace";
import { useGuidelineFile, type OpenedGuidelineFile } from "./use-guideline-file";
import type { OpenGuidelines } from "./workspace-model";
import {
  idOf,
  workspaceBackend,
  workspaceUrl,
  type WorkspaceBackend,
} from "./workspace-fixtures.test-helper";

const PDF: GuidelineFileData = { index: 0, fileName: "guide.pdf", mediaType: "application/pdf" };
const PICTURE: GuidelineFileData = { index: 1, fileName: "a.png", mediaType: "image/png" };
const MARKDOWN: GuidelineFileData = { index: 2, fileName: "b.md", mediaType: "text/markdown" };
const PAGE: GuidelineFileData = {
  index: 3,
  fileName: "page.html",
  mediaType: "application/octet-stream",
};
const FAILED = (name: string) => `無法開啟「${name}」。標記可以照常進行。`;

/** Says what became of a file, the way a window would draw it. */
function Reader({
  guidelines,
  opened,
}: {
  guidelines: OpenGuidelines;
  opened: OpenedGuidelineFile;
}) {
  const file = useGuidelineFile(guidelines, opened);
  if (file.kind === "image") return <p data-testid="file">{`image ${String(file.blob.size)}`}</p>;
  if (file.kind === "markdown")
    return <p data-testid="file">{`markdown ${String(file.size)} ${file.text}`}</p>;
  if (file.kind === "pdf") return <p data-testid="file">{`pdf ${file.url}`}</p>;
  return <p data-testid="file">{file.kind}</p>;
}

function Workspace({ notify, read }: { notify: () => void; read: GuidelineFileData | null }) {
  const { screen: shown } = useAnnotationWorkspace({ tabId: "tab-1", notify });
  if (shown.kind !== "open") return <p data-testid="screen">{shown.kind}</p>;
  const { guidelines } = shown;
  return (
    <GuidelineLayer guidelines={guidelines} notify={notify}>
      <p data-testid="screen">open</p>
      <GuidelineFileList files={guidelines.files} />
      <button
        type="button"
        onClick={() => {
          shown.step(1);
        }}
      >
        下一筆
      </button>
      {read === null ? null : (
        <Reader
          guidelines={guidelines}
          opened={{ file: read, guidelineId: guidelines.guidelineId ?? "" }}
        />
      )}
    </GuidelineLayer>
  );
}

function backendWith(...files: GuidelineFileData[]): WorkspaceBackend {
  const backend = workspaceBackend(3);
  backend.guidelineFiles = files;
  server.use(...backend.handlers);
  return backend;
}

async function open(read: GuidelineFileData | null = null) {
  const client = createQueryClient();
  const notify = vi.fn();
  const [, query = ""] = workspaceUrl(1).split("?");
  const tree = (now: GuidelineFileData | null) => (
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={[{ pathname: "/annotation/annotation-workspace", search: query }]}
      >
        <Workspace notify={notify} read={now} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(tree(read));
  await waitFor(() => {
    expect(screen.getByTestId("screen")).toHaveTextContent("open");
  });
  return {
    client,
    notify,
    show: (now: GuidelineFileData | null) => {
      view.rerender(tree(now));
    },
    quiet: async () => {
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      await waitFor(() => {
        expect(client.isFetching()).toBe(0);
      });
    },
  };
}

const press = (name: string) =>
  userEvent.click(screen.getByRole("button", { name: `${name} 預覽` }));
const names = () =>
  screen.queryAllByTestId("ws-guideline-file-name").map((name) => name.textContent);
/** What is kept of files. */
const kept = (client: ReturnType<typeof createQueryClient>) =>
  client
    .getQueryCache()
    .getAll()
    .filter(({ queryKey, state }) => queryKey[4] === "file" && state.data !== undefined)
    .map(({ queryKey }) => queryKey.slice(5));

describe("讀一個檔案", () => {
  it("reads a picture and Markdown, for the version on the page", async () => {
    const backend = backendWith(PICTURE, MARKDOWN);
    const view = await open(PICTURE);

    await waitFor(() => {
      expect(screen.getByTestId("file")).toHaveTextContent(/^image \d+$/);
    });
    view.show(MARKDOWN);
    await waitFor(() => {
      expect(screen.getByTestId("file")).toHaveTextContent("markdown 15 CANARY-檔案 2");
    });
    const asked = backend.asked.filter(({ part }) => part === "file").map(({ url }) => url);
    expect(asked[0]).toMatch(
      /annotation-guideline-files\/1\?runType=dry_run&guidelineId=version-1$/,
    );
  });

  it("never reads a file twice, but asks about a PDF every time", async () => {
    const backend = backendWith(PDF, PICTURE);
    const view = await open();

    for (const file of [PICTURE, null, PICTURE, null, PDF, null, PDF]) {
      view.show(file);
      await view.quiet();
    }

    expect(backend.count("file", "1")).toBe(1);
    expect(backend.count("file", "0")).toBe(2);
    expect(screen.getByTestId("file")).toHaveTextContent(
      /^pdf .*annotation-guideline-files\/0\?runType=dry_run&guidelineId=version-1$/,
    );
    view.show(null);
    await view.quiet();
    expect(kept(view.client)).toEqual([["version-1", 1]]);
  });

  it("換筆時檔案清單不變: moving on and another language read no file again", async () => {
    const backend = backendWith(PICTURE);
    const view = await open(PICTURE);
    await view.quiet();

    await userEvent.click(screen.getByRole("button", { name: "下一筆" }));
    await view.quiet();
    await act(() => changeInterfaceLanguage("en"));
    await view.quiet();

    expect(names()).toEqual(["a.png"]);
    expect(backend.count("item", idOf(2))).toBeGreaterThan(0);
    expect(backend.count("file")).toBe(1);
  });
});

describe("檔案打不開", () => {
  it("says so with the trace ID of that read, once the frame was read again", async () => {
    const backend = backendWith(PICTURE);
    backend.trouble.set("file", "notFound");
    const { notify, quiet } = await open();
    await quiet();
    const frames = backend.count("frame");

    await press("a.png");

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith({
        variant: "error",
        message: FAILED("a.png"),
        traceId: "7b8c9d0e-1f2a-4b3c-9d4e-5f6a7b8c9d0e",
      });
    });
    await quiet();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(backend.count("frame")).toBe(frames + 1);
  });

  it("has no trace ID when no answer came, and does not read the frame again", async () => {
    const backend = backendWith(PDF);
    backend.trouble.set("file", "offline");
    const { notify, quiet } = await open();
    await quiet();
    const frames = backend.count("frame");

    await press("guide.pdf");

    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith({
        variant: "error",
        message: FAILED("guide.pdf"),
        traceId: null,
      });
    });
    expect(backend.count("frame")).toBe(frames);
  });

  it("tries again at the next press", async () => {
    const backend = backendWith(PICTURE);
    backend.trouble.set("file", "broken");
    const { notify, client, quiet } = await open();
    await press("a.png");
    await waitFor(() => {
      expect(notify).toHaveBeenCalledTimes(1);
    });
    await press("a.png");
    await waitFor(() => {
      expect(notify).toHaveBeenCalledTimes(2);
    });

    backend.trouble.clear();
    await press("a.png");
    await quiet();

    expect(notify).toHaveBeenCalledTimes(2);
    expect(kept(client)).toEqual([["version-1", 1]]);
  });

  it("不認得的類型: asks for nothing and says the same sentence", async () => {
    const backend = backendWith(PAGE);
    const { notify } = await open();

    await press("page.html");

    expect(notify.mock.calls).toEqual([
      [{ variant: "error", message: FAILED("page.html"), traceId: null }],
    ]);
    expect(backend.count("file")).toBe(0);
  });

  it("開檔案時發現說明換了版本: the new list, the same sentence, and no other file is opened", async () => {
    const backend = backendWith(PICTURE, MARKDOWN);
    const { notify, client, quiet } = await open(MARKDOWN);
    await quiet();
    expect(kept(client)).toEqual([["version-1", 2]]);
    backend.guidelineId = "version-2";
    backend.guidelineFiles = [{ ...PICTURE, fileName: "new.png" }];
    const files = backend.count("file");

    await press("a.png");

    await waitFor(() => {
      expect(names()).toEqual(["new.png"]);
    });
    await quiet();
    expect(notify.mock.calls.map(([notice]) => (notice as { message: string }).message)).toEqual([
      FAILED("a.png"),
    ]);
    const after = backend.asked.filter(({ part }) => part === "file").slice(files);
    expect(after.filter(({ id }) => id === "1")).toHaveLength(1);
    expect(after.every(({ url }) => !(url.includes("/1?") && url.includes("version-2")))).toBe(
      true,
    );
  });
});

describe("不能再讀的時候", () => {
  it("看著檔案時失去角色: the task is not found, no sentence, and nothing is kept", async () => {
    const backend = backendWith(PICTURE, MARKDOWN);
    const { notify, client, show, quiet } = await open(MARKDOWN);
    await quiet();
    show(null);
    expect(kept(client)).toHaveLength(1);
    backend.access = "notFound";

    await press("a.png");

    await waitFor(() => {
      expect(screen.getByTestId("screen")).toHaveTextContent("notFound");
    });
    await quiet();
    expect(notify).not.toHaveBeenCalled();
    expect(kept(client)).toEqual([]);
    expect(document.body.textContent).not.toContain("CANARY-檔案");
  });

  it("shows the closed cell when a file answers that it is closed", async () => {
    const backend = backendWith(PICTURE);
    backend.trouble.set("file", "denied");
    const { notify, client } = await open();

    await press("a.png");

    await waitFor(() => {
      expect(screen.getByTestId("screen")).toHaveTextContent("denied");
    });
    expect(notify).not.toHaveBeenCalled();
    expect(kept(client)).toEqual([]);
  });

  it("drops an answer that comes after the session has ended", async () => {
    const backend = backendWith(MARKDOWN);
    const release = backend.hold(({ part }) => part === "file");
    const { notify, client } = await open();
    await press("b.md");
    await waitFor(() => {
      expect(backend.count("file")).toBe(1);
    });

    act(() => {
      endSession(client);
    });
    release();
    await act(() => new Promise((resolve) => setTimeout(resolve, 30)));

    expect(notify).not.toHaveBeenCalled();
    expect(kept(client)).toEqual([]);
  });

  it("goes with the tab", async () => {
    backendWith(MARKDOWN);
    const { client, quiet } = await open(MARKDOWN);
    await quiet();

    releaseAnnotationWorkspaceCaches(client, []);

    expect(kept(client)).toEqual([]);
  });

  it("reads the frame again once for two files that are not found", async () => {
    const backend = backendWith(PICTURE, MARKDOWN);
    const { quiet, show } = await open();
    await quiet();
    const frames = backend.count("frame");
    backend.trouble.set("file", "notFound");
    const release = backend.hold(({ part }) => part === "file");

    await press("a.png");
    show(MARKDOWN);
    await waitFor(() => {
      expect(backend.count("file")).toBe(2);
    });
    release();
    await quiet();

    expect(backend.count("frame")).toBe(frames + 1);
  });
});
