/** The window over the workspace that shows a file (spec 04-02 §說明檔案的三種預覽). */
import type { QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { changeInterfaceLanguage } from "@/lib/i18n";

import { GuidelineColumn } from "./guideline-column";
import {
  FAILED,
  MARKDOWN,
  PDF,
  PICTURE,
  backendWith,
  openWorkspace,
  press,
} from "./guidelines.test-helper";

const row = (name: string) => screen.getByRole("button", { name: `${name} 預覽` });
const dialog = () => screen.findByRole("dialog");

/** What is kept of files. */
const filesOf = (client: QueryClient) =>
  client
    .getQueryCache()
    .findAll({
      predicate: ({ queryKey, state }) => queryKey[4] === "file" && state.data !== undefined,
    })
    .map(({ queryKey }) => queryKey.slice(5));

/** What the browser says of its own PDF viewer; undefined for one that does not say. */
function viewer(isThere: boolean | undefined): void {
  Object.defineProperty(navigator, "pdfViewerEnabled", { value: isThere, configurable: true });
}

beforeEach(() => {
  viewer(true);
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:made-up");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
  return () => {
    vi.restoreAllMocks();
  };
});

describe("三種內容", () => {
  it("shows a whole picture, named by its file", async () => {
    backendWith(PICTURE);
    await openWorkspace();
    await press("a.png");

    const shown = await dialog();
    expect(within(shown).getByRole("heading", { level: 2 })).toHaveTextContent(/^任務說明$/);
    const picture = await within(shown).findByRole("img", { name: "a.png" });
    expect(picture).toHaveAttribute("src", "blob:made-up");
    expect(picture).toHaveClass("max-h-130", "max-w-full", "object-contain");
    expect(within(shown).getByRole("button", { name: "關閉圖片預覽" })).toBeVisible();
  });

  it("shows Markdown as it is meant to look, in a box the keyboard can scroll", async () => {
    const backend = backendWith(MARKDOWN);
    backend.fileContent = () => new TextEncoder().encode("# CANARY-標題");
    await openWorkspace();
    await press("b.md");

    const shown = await dialog();
    expect(await within(shown).findByRole("heading", { level: 3 })).toHaveTextContent(
      /^CANARY-標題$/,
    );
    expect(within(shown).getByRole("heading", { level: 2 })).toHaveTextContent(/^b\.md$/);
    expect(within(shown).getByRole("region", { name: "b.md" })).toHaveAttribute("tabindex", "0");
    expect(within(shown).getByRole("button", { name: "關閉 Markdown 預覽" })).toBeVisible();
  });

  it("puts a PDF in the page once it was asked about, and offers no download", async () => {
    const backend = backendWith(PDF);
    const release = backend.hold(({ part }) => part === "file");
    await openWorkspace();
    await press("guide.pdf");
    const shown = await dialog();
    expect(within(shown).getByRole("heading", { level: 2 })).toHaveTextContent(/^guide\.pdf$/);
    expect(shown.querySelector("iframe")).toBeNull();

    release();

    const frame = await within(shown).findByTitle("guide.pdf");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame.getAttribute("src")).toMatch(
      /annotation-guideline-files\/0\?runType=dry_run&guidelineId=version-1$/,
    );
    expect(within(shown).queryByRole("link")).toBeNull();
    expect(within(shown).getByRole("button", { name: "關閉 PDF 預覽" })).toBeVisible();
  });

  it.each([false, undefined])(
    "has no frame where the browser cannot show a PDF (%s), but says so and offers the file",
    async (isThere) => {
      viewer(isThere);
      backendWith(PDF);
      await openWorkspace();
      await press("guide.pdf");

      const shown = await dialog();
      const link = await within(shown).findByRole("link", { name: "下載檔案" });
      expect(link).toHaveAttribute("download");
      expect(link).not.toHaveAttribute("target");
      expect(link.getAttribute("href")).toMatch(/annotation-guideline-files\/0\?/);
      expect(shown).toHaveTextContent("這個瀏覽器不能在頁面裡顯示 PDF。你可以下載後再看。");
      expect(document.querySelector("iframe")).toBeNull();

      await act(() => changeInterfaceLanguage("en"));
      expect(shown).toHaveTextContent(
        "This browser can't show PDFs on the page. You can download the file instead.",
      );
      expect(within(shown).getByRole("link", { name: "Download file" })).toBeVisible();
    },
  );
});

describe("開與關", () => {
  it("opens at once with the focus on the close button, and gives it back to the row", async () => {
    const backend = backendWith(PICTURE, MARKDOWN);
    const release = backend.hold(({ part }) => part === "file");
    await openWorkspace();
    await press("b.md");
    const shown = await dialog();
    expect(within(shown).getByRole("button", { name: "關閉 Markdown 預覽" })).toHaveFocus();
    expect(shown.querySelector("[data-slot=skeleton]")).not.toBeNull();
    release();
    await within(shown).findByText("CANARY-檔案 2");

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(row("b.md")).toHaveFocus();
  });

  it("remembers the row itself: Safari gives a button no focus when it is pressed", async () => {
    backendWith(PICTURE, MARKDOWN);
    await openWorkspace();
    fireEvent.click(row("b.md"));
    await userEvent.click(
      within(await dialog()).getByRole("button", { name: "關閉 Markdown 預覽" }),
    );

    expect(row("b.md")).toHaveFocus();
  });

  it("gives up the reading when it is closed before the answer came", async () => {
    const backend = backendWith(PICTURE);
    const release = backend.hold(({ part }) => part === "file");
    const { notify, client, quiet } = await openWorkspace();
    await press("a.png");
    await dialog();
    await waitFor(() => {
      expect(backend.count("file")).toBe(1);
    });

    await userEvent.keyboard("{Escape}");

    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
    });
    release();
    await quiet();
    expect(notify).not.toHaveBeenCalled();
    expect(
      client.getQueryCache().findAll({
        predicate: ({ queryKey, state }) => queryKey[4] === "file" && state.data !== undefined,
      }),
    ).toEqual([]);
  });

  it("closes when the file cannot be opened: one sentence, and the focus is on the row", async () => {
    const backend = backendWith(PICTURE);
    backend.trouble.set("file", "broken");
    const { notify } = await openWorkspace();
    await press("a.png");

    await waitFor(() => {
      expect(notify).toHaveBeenCalledTimes(1);
    });
    const notice = notify.mock.calls[0]?.[0];
    expect(notice?.message).toBe(FAILED("a.png"));
    expect(notice?.message).not.toContain("7b8c9d0e");
    expect(notice?.traceId).toMatch(/^7b8c9d0e/);
    expect(screen.queryByRole("dialog")).toBeNull();
    // The window gives the focus back once it has gone.
    await waitFor(() => {
      expect(row("a.png")).toHaveFocus();
    });
  });
});

describe("開著的時候說明換了版本", () => {
  /** The page reads the frame again for a reason of its own, and no file. */
  const rereadFrame = (client: QueryClient) =>
    act(() => client.refetchQueries({ predicate: ({ queryKey }) => queryKey[4] === "frame" }));
  const UPDATED = "任務說明已經更新，請重新閱讀。";

  it.each([
    ["the file is still listed", [PICTURE, MARKDOWN], "b.md"],
    ["the file is gone", [PICTURE], null],
    ["another file has its place", [PICTURE, { ...MARKDOWN, fileName: "new.md" }], null],
  ] as const)(
    "closes what no longer holds, though nothing has to be confirmed: %s",
    async (_, files, focused) => {
      const backend = backendWith(PICTURE, MARKDOWN);
      const { client, notify, quiet } = await openWorkspace();
      await press("b.md");
      await screen.findByText("CANARY-檔案 2");
      backend.guidelineId = "version-2";
      backend.guidelineFiles = [...files];

      await rereadFrame(client);
      await quiet();

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.body.textContent).not.toContain("CANARY-檔案 2");
      expect(filesOf(client)).toEqual([]);
      expect(notify.mock.calls).toEqual([[{ variant: "info", message: UPDATED }]]);
      if (focused === null) expect(screen.getByTestId("ws-guideline-files")).toHaveFocus();
      else expect(row(focused)).toHaveFocus();
    },
  );

  it("goes to the guide's title when the new version has no files at all", async () => {
    const backend = backendWith(MARKDOWN);
    const { client, quiet } = await openWorkspace(({ text, files }) => (
      <GuidelineColumn open guide={{ taskName: "CANARY-任務", instructions: text, files }} />
    ));
    const column = within(screen.getByRole("complementary"));
    await userEvent.click(column.getByRole("button", { name: "b.md 預覽" }));
    await screen.findByText("CANARY-檔案 2");
    backend.guidelineId = "version-2";
    backend.guidelineFiles = [];

    await rereadFrame(client);
    await quiet();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByTestId("ws-guideline-files")).toBeNull();
    expect(column.getByRole("heading", { name: "任務說明" })).toHaveFocus();
  });

  it("releases the picture", async () => {
    const revoked = vi.spyOn(URL, "revokeObjectURL");
    const backend = backendWith(PICTURE);
    const { client, quiet } = await openWorkspace();
    await press("a.png");
    await screen.findByRole("img", { name: "a.png" });
    expect(revoked).not.toHaveBeenCalled();
    backend.guidelineId = "version-2";

    await rereadFrame(client);
    await quiet();

    expect(revoked).toHaveBeenCalledWith("blob:made-up");
    expect(filesOf(client)).toEqual([]);
  });

  it("says one thing only when the version changed before the file came", async () => {
    const backend = backendWith(PICTURE);
    const release = backend.hold(({ part }) => part === "file");
    const { client, notify, quiet } = await openWorkspace();
    await press("a.png");
    await waitFor(() => {
      expect(backend.count("file")).toBe(1);
    });
    backend.guidelineId = "version-2";
    await rereadFrame(client);
    release();
    await rereadFrame(client);
    await quiet();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(filesOf(client)).toEqual([]);
  });
});

describe("一份讀過的檔案再打開", () => {
  const CASES = [
    ["a picture", PICTURE, "a.png"],
    ["Markdown", MARKDOWN, "b.md"],
  ] as const;

  /** Opens and closes the file once, so that it is kept; from then on notes whatever of it is drawn. */
  async function readBefore(file: (typeof CASES)[number][1], name: string) {
    const backend = backendWith(file);
    const view = await openWorkspace();
    await press(name);
    await waitFor(() => {
      expect(filesOf(view.client)).toEqual([["version-1", file.index]]);
    });
    await userEvent.keyboard("{Escape}");
    const drawn: string[] = [];
    const watch = new MutationObserver(() => {
      const old = document.querySelector("[data-testid=guideline-markdown], [role=dialog] img");
      if (old !== null) drawn.push(old.outerHTML);
    });
    watch.observe(document.body, { childList: true, subtree: true });
    return { ...view, backend, drawn };
  }

  it.each(CASES)(
    "shows %s again without loading it, once the frame agrees",
    async (_, file, name) => {
      const { backend, quiet } = await readBefore(file, name);
      const frames = backend.count("frame");
      const release = backend.hold(({ part }) => part === "frame");

      await press(name);
      const shown = await dialog();
      expect(shown.querySelector("[data-slot=skeleton]")).not.toBeNull();
      expect(shown.querySelector("img, [data-testid=guideline-markdown]")).toBeNull();
      release();
      await quiet();

      expect(shown.querySelector("img, [data-testid=guideline-markdown]")).not.toBeNull();
      expect(backend.count("file")).toBe(1);
      expect(backend.count("frame")).toBe(frames + 1);
    },
  );

  it.each(CASES)(
    "開檔案時發現說明換了版本: never draws %s of the old one, and says what an unread file says",
    async (_, file, name) => {
      const { backend, notify, client, drawn, quiet } = await readBefore(file, name);
      backend.guidelineId = "version-2";
      backend.guidelineFiles = [{ ...file, fileName: `new-${name}` }];

      await press(name);
      await waitFor(() => {
        expect(notify).toHaveBeenCalled();
      });
      await quiet();

      expect(drawn).toEqual([]);
      expect(notify.mock.calls).toEqual([
        [{ variant: "error", message: FAILED(name), traceId: null }],
      ]);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(row(`new-${name}`)).toBeVisible();
      expect(backend.count("file")).toBe(1);
      expect(filesOf(client)).toEqual([]);
    },
  );

  it.each(CASES)("看著檔案時失去角色: never draws %s, and keeps nothing", async (_, file, name) => {
    const { backend, notify, client, drawn, quiet } = await readBefore(file, name);
    backend.access = "notFound";

    await press(name);
    await waitFor(() => {
      expect(screen.getByTestId("screen")).toHaveTextContent("notFound");
    });
    await quiet();

    expect(drawn).toEqual([]);
    expect(notify).not.toHaveBeenCalled();
    expect(filesOf(client)).toEqual([]);
  });

  it("asks for a kept file also when it takes the place of one that is open", async () => {
    const backend = backendWith(PICTURE, MARKDOWN);
    const { client, quiet } = await openWorkspace();
    await press("b.md");
    await screen.findByText("CANARY-檔案 2");
    await userEvent.keyboard("{Escape}");
    await press("a.png");
    await screen.findByRole("img", { name: "a.png" });
    await quiet();
    const release = backend.hold(({ part }) => part === "frame");
    const frames = backend.count("frame");

    // Nobody can press a row behind the window; a script can.
    fireEvent.click(screen.getByText("b.md"));

    expect(screen.queryByText("CANARY-檔案 2")).toBeNull();
    await waitFor(() => {
      expect(backend.count("frame")).toBe(frames + 1);
    });
    expect(screen.queryByText("CANARY-檔案 2")).toBeNull();
    release();
    expect(await screen.findByText("CANARY-檔案 2")).toBeVisible();
    expect(filesOf(client)).toHaveLength(2);
  });

  it("does not show it when nobody can say whether it still holds, and tries again", async () => {
    const { backend, notify, drawn, quiet } = await readBefore(MARKDOWN, "b.md");
    backend.trouble.set("frame", "offline");
    await press("b.md");
    await waitFor(() => {
      expect(notify).toHaveBeenCalledTimes(1);
    });
    expect(drawn).toEqual([]);

    backend.trouble.clear();
    await press("b.md");
    await quiet();

    expect(await screen.findByRole("region", { name: "b.md" })).toHaveTextContent("CANARY-檔案 2");
    expect(backend.count("file")).toBe(1);
  });
});
