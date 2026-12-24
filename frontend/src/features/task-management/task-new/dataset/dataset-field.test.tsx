/**
 * The dataset field: the upload area, the file rows, the blocked-file lines and
 * the single-file preview (ui-design §上傳資料集, §Web Worker 的讀取狀態,
 * §單檔預覽視窗; clarification Q14, Q15). Files are read by Worker stand-ins
 * that run the real per-file checks; the store is the real one.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { TaskCreationLimits } from "@/api/generated/label-suite.schemas";
import { plainClasses } from "@/test/plain-classes";

import { getTaskNewDraft, resetTaskNewDraft, setTaskNewOptions } from "../task-new-draft-store";
import { OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { DatasetField } from "./dataset-field";
import { datasetSample, toFile, type CaseName } from "./dataset-samples.test-helper";
import { finishAll, workerStandIns, type WorkerStandIns } from "./worker-stand-in.test-helper";

/** A limit small enough to build an over-limit file in memory. */
const SMALL_LIMIT = 1000;

let standIns: WorkerStandIns;

function setup(pageSize?: number, limits: Partial<TaskCreationLimits> = {}) {
  standIns = workerStandIns(pageSize);
  resetTaskNewDraft({ createWorker: standIns.createWorker });
  setTaskNewOptions({
    ...OPTIONS_ZH,
    limits: { ...OPTIONS_ZH.limits, datasetFileMaxBytes: SMALL_LIMIT, ...limits },
  });
  const user = userEvent.setup({ applyAccept: false });
  const view = render(<DatasetField />);
  const input = view.container.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error("no file input");
  return { user, input };
}

function sample(name: CaseName, fileName?: string): File {
  return toFile(datasetSample(name, fileName));
}

function rows(): HTMLElement[] {
  return screen.queryAllByTestId("dataset-file-row");
}

async function settle(): Promise<void> {
  await act(async () => {
    await finishAll(standIns);
  });
}

function rejections(): string[] {
  return screen.queryAllByTestId("dataset-rejection").map((line) => line.textContent);
}

beforeEach(() => {
  resetTaskNewDraft();
});

describe("DatasetField", () => {
  it("[03-02-S08] has the upload area and no file row before any upload", () => {
    setup();

    expect(screen.getByRole("button", { name: /點擊或拖曳上傳資料集/ })).toBeInTheDocument();
    expect(screen.getByText("僅支援 JSON · 最大 200 MB · UTF-8")).toBeInTheDocument();
    expect(rows()).toEqual([]);
  });

  it("[03-02-S13] keeps the upload area after an upload, and a second file adds a row", async () => {
    const { user, input } = setup();

    await user.upload(input, sample("array", "a.json"));
    await settle();
    expect(screen.getByRole("button", { name: /點擊或拖曳上傳資料集/ })).toBeInTheDocument();
    await user.upload(input, sample("array", "b.json"));
    await settle();

    expect(rows()).toHaveLength(2);
  });

  it("多個檔案合成一個資料集: two files of the same columns make one dataset", async () => {
    const { user, input } = setup();

    await user.upload(input, sample("array", "a.json"));
    await settle();
    await user.upload(input, sample("array", "b.json"));
    await settle();

    expect(rows().map((row) => row.dataset.status)).toEqual(["ready", "ready"]);
    expect(getTaskNewDraft().dataset.profile?.total).toBe(10);
  });

  it("[03-02-S09] removes the only file with its remove button", async () => {
    const { user, input } = setup();
    await user.upload(input, sample("array"));
    await settle();

    await user.click(screen.getByRole("button", { name: "移除檔案" }));

    expect(rows()).toEqual([]);
    expect(getTaskNewDraft().dataset.views.tableRows).toEqual([]);
  });

  it("[03-02-S10] blocks notes.txt by name and keeps the file already there", async () => {
    const { user, input } = setup();
    await user.upload(input, sample("array"));
    await settle();

    await user.upload(input, new File(["x"], "notes.txt"));

    expect(rejections()).toEqual(["「notes.txt」：不支援此格式，請上傳 JSON 檔案（.json）"]);
    expect(rows()).toHaveLength(1);
    expect(within(rows()[0] ?? document.body).getByText("array.json")).toBeInTheDocument();
  });

  it("[03-02-S12] blocks an over-limit file before reading it", async () => {
    const { user, input } = setup();

    await user.upload(input, new File([new Uint8Array(SMALL_LIMIT + 1)], "big.json"));

    expect(rejections()).toEqual(["「big.json」：檔案超過 200 MB 上限"]);
    expect(standIns.workers).toEqual([]);
    expect(rows()).toEqual([]);
  });

  it("[03-02-S181] blocks the Big5 file as not UTF-8, with no row", async () => {
    const { user, input } = setup();

    await user.upload(input, sample("big5"));
    await settle();

    expect(rejections()).toEqual(["「big5.json」不是 UTF-8 編碼，請轉成 UTF-8 後重新上傳"]);
    expect(rows()).toEqual([]);
  });

  it("[03-02-S18] blocks an appended file whose columns differ", async () => {
    const { user, input } = setup();
    await user.upload(input, sample("twoRecords", "a.json"));
    await settle();

    await user.upload(input, sample("differentColumns", "b.json"));
    await settle();

    expect(rejections()).toEqual(["欄位不一致：「b.json」的欄位與已上傳的檔案不同"]);
    expect(rows()).toHaveLength(1);
  });

  describe("[03-02-S263] 超過資料集上限時擋下那一個檔案", () => {
    const rowsOf = (count: number, first = 0) =>
      Array.from({ length: count }, (_, index) => ({ a: first + index }));
    const json = (name: string, value: unknown) => new File([JSON.stringify(value)], name);
    /** A small file that says it has `size` bytes. */
    const sized = (name: string, size: number) => {
      const file = json(name, rowsOf(2));
      Object.defineProperty(file, "size", { value: size });
      return file;
    };
    const large = (name: string, at: number) =>
      json(
        name,
        rowsOf(at + 1).map((row, index) => (index === at - 1 ? { a: "x".repeat(1_048_576) } : row)),
      );
    const wide = (name: string, count: number) =>
      json(name, [
        Object.fromEntries(Array.from({ length: count }, (_, i) => [`c${String(i)}`, 1])),
      ]);
    const MB = 1_048_576;

    it.each<[string, File[], File, string]>([
      [
        "the 11th file",
        Array.from({ length: 10 }, (_, index) => json(`${String(index)}.json`, rowsOf(2))),
        json("x.json", rowsOf(2)),
        "「x.json」：資料集超過 10 個檔案上限",
      ],
      [
        "400 MB together",
        [sized("a.json", 200 * MB), sized("b.json", 200 * MB)],
        json("x.json", rowsOf(2)),
        "「x.json」：所有檔案合計超過 400 MB 上限",
      ],
      [
        "200,001 records together",
        [json("a.json", rowsOf(100_000))],
        json("x.json", rowsOf(100_001)),
        "「x.json」：資料列合計 200,001 筆，超過 200,000 筆上限",
      ],
      [
        "the 7th record over 1 MB",
        [json("a.json", rowsOf(2))],
        large("x.json", 7),
        "「x.json」：第 7 筆超過 1 MB 上限",
      ],
      [
        "1,001 columns",
        [json("a.json", rowsOf(2))],
        wide("x.json", 1_001),
        "「x.json」：欄位超過 1,000 個上限",
      ],
    ])("%s", async (_limit, before, file, sentence) => {
      const { user, input } = setup(undefined, { datasetFileMaxBytes: 200 * MB });
      await user.upload(input, before);
      await settle();
      expect(rejections()).toEqual([]);

      await user.upload(input, file);
      await settle();

      expect(rejections()).toEqual([sentence]);
      expect(rows()).toHaveLength(before.length);
      expect(getTaskNewDraft().files.every((entry) => entry.status === "ready")).toBe(true);
    });

    it("剛好在上限: 10 files of 200,000 records, one more item that is no object, and 1,000 columns", async () => {
      const { user, input } = setup(undefined, { datasetFileMaxBytes: 200 * MB });
      const files = Array.from({ length: 10 }, (_, index) => {
        const records = rowsOf(20_000, index * 20_000);
        return json(`${String(index)}.json`, index === 0 ? [5, ...records] : records);
      });

      await user.upload(input, files);
      await settle();

      expect(rejections()).toEqual([]);
      expect(rows()).toHaveLength(10);
      expect(getTaskNewDraft().dataset.profile?.total).toBe(200_000);

      act(() => {
        resetTaskNewDraft({ createWorker: standIns.createWorker });
        setTaskNewOptions(OPTIONS_ZH);
      });
      await user.upload(input, wide("wide.json", 1_000));
      await settle();
      expect(rejections()).toEqual([]);
      expect(getTaskNewDraft().dataset.profile?.columns).toHaveLength(1_000);
    });
  });

  it.each(["a:b.json", "a?.json", "資料\u3000集.json"])(
    "檔名有不收的符號: %s is kept out as it is chosen",
    async (name) => {
      const { user, input } = setup();

      await user.upload(input, sample("array", name));

      expect(rejections()).toEqual([
        `「${name}」的檔名有不能用的符號，請改名後重新上傳。不能用：\\ / : < > " | ? *`,
      ]);
      expect(rows()).toHaveLength(0);
      expect(standIns.workers).toHaveLength(0);
    },
  );

  it("擋下的說明在下一次選取檔案時換掉", async () => {
    const { user, input } = setup();
    await user.upload(input, new File(["x"], "notes.txt"));

    await user.upload(input, sample("array"));
    await settle();

    expect(rejections()).toEqual([]);
  });

  it("draws the remove button red under the pointer and the preview button grey at rest beside it (#1177)", async () => {
    const { user, input } = setup();
    await user.upload(input, sample("array"));
    await settle();

    const preview = screen.getByRole("button", { name: "預覽資料集" });
    const remove = screen.getByRole("button", { name: "移除檔案" });
    expect(remove).toHaveAttribute("data-variant", "ghost-error");
    expect(preview).toHaveAttribute("data-variant", "ghost");
    for (const button of [preview, remove]) {
      expect(button).toHaveAttribute("data-size", "sm");
      expect(plainClasses(button, /^text-(?!\()/)).toEqual(["text-muted-foreground"]);
    }
    expect(preview).toHaveClass("hover:text-accent-foreground", "hover:bg-accent");
  });

  it("[03-02-S14] previews a file's first record, read-only, and a click outside gives focus back", async () => {
    const { user, input } = setup();
    await user.upload(input, sample("array"));
    await settle();
    const preview = screen.getByRole("button", { name: "預覽資料集" });

    await user.click(preview);
    await settle();

    const dialog = screen.getByRole("dialog", { name: "資料集預覽" });
    expect(within(dialog).getByText("顯示第 1 筆原始資料・僅供確認用途")).toBeInTheDocument();
    expect(within(dialog).getByTestId("dataset-preview-json").textContent).toBe(
      JSON.stringify({ id: 1, text: "句子 1", label: "neg", meta: { source: "sample" } }, null, 2),
    );
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    const overlay = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]');
    if (overlay !== null) await user.click(overlay);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(preview).toHaveFocus();
  });

  it("點檔案列本身也開預覽", async () => {
    const { user, input } = setup();
    await user.upload(input, sample("twoRecords"));
    await settle();

    await user.click(screen.getByText("twoRecords.json"));
    await settle();

    expect(screen.getByRole("dialog", { name: "資料集預覽" })).toHaveTextContent('"text": "first"');
  });

  it("取不出紀錄時退回原始根節點", async () => {
    const { user, input } = setup();
    await user.upload(input, sample("noRecords"));
    await settle();

    await user.click(screen.getByRole("button", { name: "預覽資料集" }));
    expect(screen.getByTestId("dataset-preview-loading")).toBeInTheDocument();
    await settle();

    expect(screen.getByTestId("dataset-preview-json").textContent).toBe(
      JSON.stringify({ title: "x", count: 3 }, null, 2),
    );
  });

  it("[03-02-S14] shows a long first record a page at a time, to its last character", async () => {
    const { user, input } = setup(20);
    const record = { id: 1, text: "甲乙丙丁戊己庚辛壬癸".repeat(6) };
    const bytes = new TextEncoder().encode(JSON.stringify([record, { id: 2, text: "b" }]));
    await user.upload(input, new File([bytes], "long.json"));
    await settle();

    await user.click(screen.getByRole("button", { name: "預覽資料集" }));
    expect(screen.getByTestId("dataset-preview-loading")).toBeInTheDocument();
    await settle();
    const shown = () => screen.getByTestId("dataset-preview-json").textContent;
    expect(shown()).toBe(JSON.stringify(record, null, 2).slice(0, 20));

    // Keyboard users load the rest with the button.
    for (let page = 1; screen.queryByRole("button", { name: "載入更多" }) !== null; page += 1) {
      await user.click(screen.getByRole("button", { name: "載入更多" }));
      await settle();
      expect(page).toBeLessThan(20);
    }
    expect(shown()).toBe(JSON.stringify(record, null, 2));
  });

  it("closing the preview stops its Worker, and a reopened preview ignores the old answer", async () => {
    const { user, input } = setup();
    await user.upload(input, sample("twoRecords"));
    await settle();
    await user.click(screen.getByRole("button", { name: "預覽資料集" }));
    const first = standIns.workers.at(-1);

    await user.keyboard("{Escape}");

    expect(first?.terminated).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByRole("button", { name: "預覽資料集" }));
    await act(async () => {
      await first?.finish();
    });
    expect(screen.getByTestId("dataset-preview-loading")).toBeInTheDocument();
    await settle();
    expect(screen.getByTestId("dataset-preview-json")).toHaveTextContent('"text": "first"');
  });

  it("讀取中顯示進度: a row at once, then the bar and 讀取中 {p}%, with preview disabled", async () => {
    const { user, input } = setup();

    await user.upload(input, sample("array"));
    expect(rows()).toHaveLength(1);
    act(() => {
      standIns.workers[0]?.progress(40, 100);
    });

    expect(await screen.findByText("讀取中 40%")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "array.json" })).toHaveAttribute(
      "aria-valuenow",
      "40",
    );
    expect(screen.getByRole("button", { name: "預覽資料集" })).toBeDisabled();
  });

  it("shows progress on the first update past 300 ms, even when a busy page has not run the timer", () => {
    const { input } = setup();
    let now = 1_000;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    // A page busy with the Worker's messages may run the 300 ms timer late:
    // fake timers that are never advanced stand for that.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      fireEvent.change(input, { target: { files: [sample("array")] } });
      act(() => {
        standIns.workers[0]?.progress(10, 100);
      });
      expect(screen.queryByText("讀取中 10%")).toBeNull();

      now += 350;
      act(() => {
        standIns.workers[0]?.progress(40, 100);
      });

      expect(screen.getByText("讀取中 40%")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
      clock.mockRestore();
    }
  });

  it("讀取中按移除就取消: the row goes with no line, and the next file is read", async () => {
    const { user, input } = setup();
    await user.upload(input, [sample("array", "a.json"), sample("array", "b.json")]);

    await user.click(within(rows()[0] ?? document.body).getByRole("button", { name: "移除檔案" }));

    expect(standIns.workers[0]?.terminated).toBe(true);
    expect(rows()).toHaveLength(1);
    expect(rejections()).toEqual([]);
    await act(async () => {
      await standIns.workers[1]?.finish();
    });
    expect(rows()[0]?.dataset.status).toBe("ready");
    expect(rows()[0]).toHaveTextContent("b.json");
  });

  it("讀取意外失敗: the row goes and the line names the file", async () => {
    const { user, input } = setup();
    await user.upload(input, sample("array", "a.json"));

    act(() => {
      standIns.workers[0]?.fail();
    });

    expect(rows()).toEqual([]);
    expect(rejections()).toEqual(["「a.json」無法讀取，請重新上傳"]);
  });

  it("makes the upload area a real button and each file's name a real button", async () => {
    const { user, input } = setup();
    await user.upload(input, sample("twoRecords"));
    await settle();

    expect(screen.getByRole("button", { name: /點擊或拖曳上傳資料集/ }).tagName).toBe("BUTTON");
    const name = within(rows()[0] ?? document.body).getByRole("button", {
      name: /twoRecords\.json/,
    });
    expect(name.tagName).toBe("BUTTON");
    // Tailwind v4's outline-none leaves no outline unless the style is set again.
    expect(name.className).toMatch(/focus-visible:outline-solid/);
    expect(screen.getByRole("button", { name: /點擊或拖曳上傳資料集/ }).className).toMatch(
      /focus-visible:outline-solid/,
    );
    expect(rows()[0]?.onclick).toBeNull();
  });

  it("makes only the file name the button, with progress beside it, not inside", async () => {
    const { user, input } = setup();
    await user.upload(input, sample("array"));
    act(() => {
      standIns.workers[0]?.progress(40, 100);
    });
    await screen.findByText("讀取中 40%");

    const name = within(rows()[0] ?? document.body).getByRole("button", { name: "array.json" });
    expect(name).toHaveTextContent(/^array\.json$/);
    expect(within(name).queryByRole("progressbar")).toBeNull();
  });

  it("announces reading progress politely, at most once per quarter", async () => {
    const { user, input } = setup();
    await user.upload(input, sample("array"));
    const live = () =>
      within(rows()[0] ?? document.body).getByTestId("dataset-progress-announcement");
    const send = (loaded: number) => {
      act(() => {
        standIns.workers[0]?.progress(loaded, 100);
      });
    };

    send(10);
    await screen.findByText("讀取中 10%");
    expect(live()).toHaveAttribute("aria-live", "polite");
    expect(live()).toHaveTextContent("array.json 讀取中 10%");
    send(20);
    expect(live()).toHaveTextContent("array.json 讀取中 10%");
    send(30);
    expect(live()).toHaveTextContent("array.json 讀取中 30%");
    send(45);
    expect(live()).toHaveTextContent("array.json 讀取中 30%");
    await act(async () => {
      await standIns.workers[0]?.finish();
    });
    expect(rows()[0]).toHaveAttribute("data-status", "ready");
  });

  it("opens the preview from the file name with the keyboard", async () => {
    const { user, input } = setup();
    await user.upload(input, sample("twoRecords"));
    await settle();
    const name = within(rows()[0] ?? document.body).getByRole("button", {
      name: /twoRecords\.json/,
    });

    name.focus();
    await user.keyboard("{Enter}");
    await settle();

    expect(screen.getByRole("dialog", { name: "資料集預覽" })).toHaveTextContent('"text": "first"');
    await user.keyboard("{Escape}");
    expect(name).toHaveFocus();
  });

  it("opens the file picker from the upload area with Enter", async () => {
    const { user, input } = setup();
    let opened = 0;
    input.addEventListener("click", () => {
      opened += 1;
    });

    screen.getByRole("button", { name: /點擊或拖曳上傳資料集/ }).focus();
    await user.keyboard("{Enter}");

    expect(opened).toBe(1);
  });
});
