/** The whole classification, as New Task and a draft's basics show it (spec dataset-classification). */
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { OPTIONS_ZH } from "../task-new/task-new-fixtures.test-helper";
import type { ClassificationFile } from "./classification-files";
import { checkClassification } from "./classification-problems";
import {
  BLANK_CLASSIFICATION,
  clearForNewSource,
  finishSplitCheck,
  noteRevertedTitle,
  startSplitCheck,
  type ClassificationState,
} from "./classification-state";
import { classified, fileOf, reviewed, rolesOf } from "./classification.test-helper";
import { DatasetClassification, type DatasetClassificationProps } from "./dataset-classification";

const A = fileOf("a", "a.json", ["text", "note"]);
const B = fileOf("b", "b.json", ["text", "note"]);
const DONE = reviewed(
  classified(BLANK_CLASSIFICATION, "a", { text: "public", note: "other" }),
  "a",
);
const INTRO =
  "決定每一欄能不能給標記員看。標成受保護的欄位，標記員在任何地方都看不到；匯入之後，你也不能再從平台讀回它的內容。";

interface HostProps extends Partial<DatasetClassificationProps> {
  initial?: ClassificationState;
  files?: ClassificationFile[];
}

function Host({ initial = DONE, files = [A, B], roles = rolesOf({}), ...props }: HostProps) {
  const [state, setState] = useState(initial);
  const check = checkClassification({ files, state, roles, basisMaxLength: 500 });
  return (
    <>
      <output data-testid="complete">{String(check.complete)}</output>
      <DatasetClassification
        files={files}
        state={state}
        check={check}
        roles={roles}
        place="wizard"
        basisMaxLength={500}
        evidenceMaxBytes={20_971_520}
        content={{ pages: ["[]"], loading: false, more: false }}
        onChange={setState}
        onOpenContent={vi.fn()}
        onLoadMoreContent={vi.fn()}
        onCloseContent={vi.fn()}
        {...props}
      />
    </>
  );
}

const fileButton = (name: RegExp) =>
  within(screen.getByRole("group", { name: "資料集" })).getByRole("button", { name });
const kindOf = (column: string) => screen.getByRole("combobox", { name: `${column} 的分類` });

describe("DatasetClassification", () => {
  it("shows the introduction, one button per file and only the chosen file below", async () => {
    render(<Host />);
    expect(screen.getByText(INTRO)).toBeInTheDocument();
    expect(kindOf("note")).toHaveDisplayValue("受保護：個資或其他");
    expect(screen.getByRole("region", { name: "個資審查：a.json" })).toBeInTheDocument();

    await userEvent.click(fileButton(/b\.json/));

    expect(kindOf("note")).toHaveDisplayValue("請選擇");
    expect(screen.queryByRole("region", { name: "個資審查：a.json" })).toBeNull();
    expect(screen.getByRole("region", { name: "個資審查：b.json" })).toBeInTheDocument();
  });

  it("marks the rest, says how many and keeps the focus on the button", async () => {
    render(<Host initial={BLANK_CLASSIFICATION} roles={rolesOf({ text: "input" })} files={[A]} />);
    const rest = screen.getByRole("button", { name: "其餘都標成「個資或其他」" });

    await userEvent.click(rest);

    expect(kindOf("text")).toHaveDisplayValue("請選擇");
    expect(kindOf("note")).toHaveDisplayValue("受保護：個資或其他");
    expect(screen.getByTestId("classification-announcement")).toHaveTextContent(
      "已把 1 欄標成「個資或其他」。",
    );
    expect(rest).toHaveFocus();
    expect(screen.queryByRole("button", { name: "把這份分類套用到其他檔案" })).toBeNull();
  });

  it("applies one file's classification after the question, not its review", async () => {
    render(<Host initial={classified(DONE, "b", { note: "public" })} />);
    const apply = screen.getByRole("button", { name: "把這份分類套用到其他檔案" });
    await userEvent.click(apply);
    await userEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(fileButton(/b\.json/)).toHaveTextContent("1 欄未分類・審查未完成");

    await userEvent.click(apply);
    await userEvent.click(screen.getByRole("button", { name: "套用" }));

    expect(fileButton(/b\.json/)).toHaveTextContent("2 欄都已分類・審查未完成");
    expect(screen.getByTestId("classification-announcement")).toHaveTextContent(
      "已套用到 1 個檔案，請逐一完成個資審查。",
    );
    expect(apply).toHaveFocus();
  });

  it("[03-02-S240] 沒有標準答案只提示: a hint, and the dataset is complete", () => {
    render(<Host files={[A]} />);

    expect(screen.getByText("這個檔案沒有標準答案欄位。")).toBeInTheDocument();
    expect(screen.getByTestId("complete")).toHaveTextContent("true");
  });

  it("[03-02-S269] 有測試集而沒有標準答案時說出後果: only when a record is a test", () => {
    const target = { fileId: "a", column: "note" };
    const waiting = startSplitCheck(classified(DONE, "a", { note: "split" }), target, 1);
    const state = (hasTest: boolean) =>
      finishSplitCheck(waiting, target, 1, { invalid: 0, hasTest });
    const { unmount } = render(<Host files={[A]} initial={state(false)} />);
    expect(screen.getByText("這個檔案沒有標準答案欄位。")).toBeInTheDocument();
    expect(screen.getByTestId("complete")).toHaveTextContent("true");
    unmount();

    render(<Host files={[A]} initial={state(true)} />);
    expect(
      screen.getByText("這個檔案有測試集，但沒有標準答案欄位。可以建立任務，但不能發布試標。"),
    ).toBeInTheDocument();
    expect(screen.queryByText("這個檔案沒有標準答案欄位。")).toBeNull();
    expect(screen.getByTestId("complete")).toHaveTextContent("true");
  });

  it("says that the source changed until a column is classified again", async () => {
    render(<Host initial={clearForNewSource(DONE)} />);
    const note = "已換資料列來源，請重新分類。";
    expect(screen.getByText(note)).toBeInTheDocument();

    await userEvent.selectOptions(kindOf("text"), "可公開");

    expect(screen.queryByText(note)).toBeNull();
  });

  it("names the column the list title lost, until it is public again", async () => {
    render(<Host initial={noteRevertedTitle(DONE, "note")} />);
    const note = "「note」標成受保護，清單標題已改回自動。";
    expect(screen.getByText(note)).toBeInTheDocument();

    await userEvent.selectOptions(kindOf("note"), "可公開");

    expect(screen.queryByText(note)).toBeNull();
  });

  it("opens a nested column's content and gives the focus back", async () => {
    const onOpenContent = vi.fn();
    const onCloseContent = vi.fn();
    const nested: ClassificationFile = {
      ...A,
      columns: [
        {
          name: "utterances",
          type: "array",
          first: { summary: { kind: "array", length: 1 }, raw: "[1]", truncated: false },
        },
      ],
    };
    render(<Host files={[nested]} onOpenContent={onOpenContent} onCloseContent={onCloseContent} />);
    const view = screen.getByRole("button", { name: "看內容：utterances" });
    await userEvent.click(view);

    expect(onOpenContent).toHaveBeenCalledWith("a", "utterances");
    expect(screen.getByRole("dialog", { name: "「utterances」第一筆的內容" })).toBeVisible();
    await userEvent.keyboard("{Escape}");

    expect(onCloseContent).toHaveBeenCalledTimes(1);
    expect(view).toHaveFocus();
  });

  it("falls back to the first file when the chosen one is gone", async () => {
    const { rerender } = render(<Host />);
    await userEvent.click(fileButton(/b\.json/));

    rerender(<Host files={[A]} />);

    expect(screen.getByRole("region", { name: "個資審查：a.json" })).toBeInTheDocument();
  });

  it("tells a draft's basics that only the new files are asked for (N10)", () => {
    const { unmount } = render(<Host place="basics" />);
    const note = "只有這次新增的檔案要分類與審查，已匯入的檔案不用重做。";
    expect(screen.getByText(note)).toBeInTheDocument();
    unmount();

    render(<Host />);
    expect(screen.queryByText(note)).toBeNull();
  });

  it("puts nothing of the file into the address, the title, the storage or the console", async () => {
    const log = vi.spyOn(console, "log");
    const error = vi.spyOn(console, "error");
    render(<Host initial={BLANK_CLASSIFICATION} files={[A]} />);
    await userEvent.selectOptions(kindOf("note"), "受保護：標準答案");
    await act(() => Promise.resolve());

    const places = [
      window.location.href,
      document.title,
      JSON.stringify([window.localStorage, window.sessionStorage]),
    ].join("\n");
    expect(places).not.toMatch(/CANARY|a\.json|note/);
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});

describe("the classification's code", () => {
  const sources = import.meta.glob<string>(
    ["./*.ts", "./*.tsx", "!./*.test.*", "!./*.test-helper.*"],
    {
      query: "?raw",
      import: "default",
      eager: true,
    },
  );
  const code = Object.entries(sources).map(([path, source]): [string, string] => [
    path,
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1"),
  ]);

  it.each(code)(
    "虛構的輸出類型走得完: %s names no category, input or output type",
    (_path, source) => {
      const keys = [
        ...OPTIONS_ZH.categories.flatMap(({ key, outputTypes }) => [
          key,
          ...outputTypes.map((type) => type.key),
        ]),
        ...OPTIONS_ZH.inputTypes.map((type) => type.key),
      ];
      // `classification` is this feature's own word: its i18n keys and its props carry it.
      const named = keys.filter((key) => key !== "classification" && source.includes(key));

      expect(named).toEqual([]);
      expect(source).not.toMatch(/outputTypes?|inputTypes?|categor/i);
    },
  );

  it.each(code)("%s uses no colour literal and no token by name (F6)", (_path, source) => {
    expect(source).not.toMatch(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|color-mix)\(/i);
    expect(source).not.toMatch(/--color-[a-z0-9-]+/);
  });
});
