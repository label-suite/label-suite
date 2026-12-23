/**
 * One section in edit at a time (task-settings-edit design D12, D13; spec
 * task-settings 「一次只編一個區塊且有未儲存變更時先在頁內問」).
 */
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getSettingsEdit,
  pruneSettingsEdits,
  settingsEditKey,
  startSettingsEdit,
  updateSettingsEdit,
  type SettingsEdit,
} from "./settings-edit-store";
import { storedDataset } from "./basic-info/basic-dataset";
import { settingsData } from "./settings-fixtures.test-helper";
import { useSectionEditor } from "./use-section-editor";

const KEY = settingsEditKey("tab-1", "T");
const VALUES = {
  name: "任務",
  categoryKeys: ["classification"],
  inputTypeKey: "single_item",
  outputTypeKeys: ["single_label"],
  data: storedDataset(settingsData()),
};
const BASIC: SettingsEdit = {
  section: "basic",
  revision: "r1",
  base: VALUES,
  draft: VALUES,
  outcome: null,
};

function rename(name: string) {
  updateSettingsEdit(KEY, (edit) =>
    edit.section === "basic" ? { ...edit, draft: { ...edit.draft, name } } : edit,
  );
}

afterEach(() => {
  pruneSettingsEdits([]);
});

describe("useSectionEditor", () => {
  it("tells which section is in edit and whether it changed", () => {
    const { result } = renderHook(() => useSectionEditor(KEY, "basic"));
    expect(result.current.editing).toBe(false);

    act(() => {
      result.current.start(BASIC);
    });
    expect(result.current.editing).toBe(true);
    expect(result.current.dirty).toBe(false);

    act(() => {
      rename("新名稱");
    });
    expect(result.current.dirty).toBe(true);
  });

  it("一次只有一個區塊在編輯: an unchanged edit of another section is dropped on arrival", () => {
    startSettingsEdit(KEY, BASIC);

    const { result } = renderHook(() => useSectionEditor(KEY, "labeling"));

    expect(result.current.editing).toBe(false);
    expect(getSettingsEdit(KEY)).toBeNull();
  });

  it("keeps a changed edit of another section, which the leave question guards", () => {
    startSettingsEdit(KEY, BASIC);
    rename("改過");

    renderHook(() => useSectionEditor(KEY, "labeling"));

    expect(getSettingsEdit(KEY)?.section).toBe("basic");
  });

  it("cancels an unchanged edit straight away, and asks first once it changed", async () => {
    const guard = vi.fn((proceed: () => void) => {
      proceed();
    });
    const { result } = renderHook(() => useSectionEditor(KEY, "basic"));

    act(() => {
      result.current.start(BASIC);
    });
    act(() => {
      result.current.cancel(guard);
    });
    expect(guard).toHaveBeenCalledTimes(1);
    expect(result.current.editing).toBe(false);

    act(() => {
      result.current.start(BASIC);
      rename("改過");
    });
    const refuse = vi.fn();
    act(() => {
      result.current.cancel(refuse);
    });
    expect(refuse).toHaveBeenCalledTimes(1);
    expect(result.current.editing).toBe(true);
    await Promise.resolve();
  });

  it("finishes an edit, forgetting the draft", () => {
    const { result } = renderHook(() => useSectionEditor(KEY, "basic"));
    act(() => {
      result.current.start(BASIC);
      rename("改過");
    });

    act(() => {
      result.current.finish();
    });

    expect(result.current.editing).toBe(false);
    expect(getSettingsEdit(KEY)).toBeNull();
  });
});
