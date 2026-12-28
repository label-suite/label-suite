/**
 * Opening a file of the instructions beside the workspace's own reads
 * (annotation-workspace-instructions spec annotation-guideline-files; api-contract
 * §畫面怎麼處理每一種回應): what is asked for, what is kept, and what a refusal does.
 */
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import type { GuidelineFileData } from "@/api/generated/label-suite.schemas";
import type { createQueryClient } from "@/app/query-client";
import { changeInterfaceLanguage } from "@/lib/i18n";
import { endSession } from "@/lib/session-signal";

import { releaseAnnotationWorkspaceCaches } from "./annotation-workspace-cache";
import {
  FAILED,
  MARKDOWN,
  PAGE,
  PDF,
  PICTURE,
  backendWith,
  openWorkspace,
  press,
} from "./guidelines.test-helper";
import { useGuidelineFile, type OpenedGuidelineFile } from "./use-guideline-file";
import type { OpenGuidelines } from "./workspace-model";
import { idOf } from "./workspace-fixtures.test-helper";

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

const reader = (file: GuidelineFileData | null) => (guidelines: OpenGuidelines) =>
  file === null ? null : (
    <Reader
      key={file.index}
      guidelines={guidelines}
      opened={{ file, guidelineId: guidelines.guidelineId ?? "" }}
    />
  );

async function open(read: GuidelineFileData | null = null) {
  const view = await openWorkspace(reader(read));
  return {
    ...view,
    show: (file: GuidelineFileData | null) => {
      view.show(reader(file));
    },
  };
}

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
    expect(notify.mock.calls.map(([notice]) => notice.message)).toEqual([FAILED("a.png")]);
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

  /** Two files being read that will not be found; their answers and the frame's are held back. */
  async function twoRefusals() {
    const backend = backendWith(PICTURE, MARKDOWN);
    const { client, notify, quiet, show } = await open();
    await quiet();
    const frames = backend.count("frame");
    backend.trouble.set("file", "notFound");
    const [first, second] = ["1", "2"].map((index) =>
      backend.hold(({ part, id }) => part === "file" && id === index),
    );
    const frame = backend.hold(({ part }) => part === "frame");
    await press("a.png");
    show(MARKDOWN);
    await waitFor(() => {
      expect(backend.count("file")).toBe(2);
    });
    return {
      answer: { first, second, frame },
      notify,
      quiet,
      /** How often the frame was read again. */
      rereads: () => backend.count("frame") - frames,
      /** Waits until the page knows of so many refusals. */
      refused: (count: number) =>
        waitFor(() => {
          const files = client.getQueryCache().findAll({
            predicate: ({ queryKey, state }) => queryKey[4] === "file" && state.status === "error",
          });
          expect(files).toHaveLength(count);
        }),
    };
  }

  it("reads the frame again once for two files that are not found while it is being read", async () => {
    const { answer, quiet, refused, rereads } = await twoRefusals();
    answer.first?.();
    await refused(1);
    await waitFor(() => {
      expect(rereads()).toBe(1);
    });
    answer.second?.();
    await refused(2);
    answer.frame();
    await quiet();

    expect(rereads()).toBe(1);
  });

  it("reads it once more for a file that is not found after the frame has answered", async () => {
    const { answer, notify, quiet, refused, rereads } = await twoRefusals();
    answer.frame();
    answer.first?.();
    await refused(1);
    // The page has the frame's answer; it is older than the next refusal and does not speak for it.
    await waitFor(() => {
      expect(notify).toHaveBeenCalledTimes(1);
    });
    expect(rereads()).toBe(1);
    answer.second?.();
    await refused(2);
    await quiet();

    expect(rereads()).toBe(2);
  });
});
