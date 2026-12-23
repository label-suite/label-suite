/**
 * The settings tab's edits, kept outside the component tree by workspace tab
 * and task (task-settings-edit design D12; ui-design §狀態管理).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { sourceKey } from "../../task-new/dataset/record-source";
import type { FieldRole } from "../../task-new/field-role";
import {
  discardSettingsEdit,
  getSettingsEdit,
  isSettingsDirty,
  pruneSettingsEdits,
  settingsEditKey,
  startSettingsEdit,
  subscribeSettingsEdits,
  updateSettingsEdit,
  type BasicInfoValues,
  type SettingsEdit,
} from "./settings-edit-store";
import { readDataset, type BasicDataset } from "./basic-info/basic-dataset";
import { datasetData, settingsData } from "./settings-fixtures.test-helper";

const VALUES: BasicInfoValues = {
  name: "任務",
  categoryKeys: ["classification"],
  inputTypeKey: "single_item",
  outputTypeKeys: ["single_label"],
  data: readDataset(settingsData(), datasetData()),
};

function basicEdit(): SettingsEdit {
  return { section: "basic", revision: "r1", base: VALUES, draft: VALUES, outcome: null };
}

/** The roles under the dataset's own record source. */
function rolesOf(roles: Record<string, FieldRole>): BasicDataset["sourceRoles"] {
  return new Map([[sourceKey([]), { roles: new Map(Object.entries(roles)), assigned: new Set() }]]);
}

function newFile(): BasicDataset["files"][number] {
  const file = new File([], "b.json");
  return {
    id: "file-1",
    file,
    name: file.name,
    size: 0,
    status: "queued",
    progress: 0,
    candidates: null,
    summaries: new Map(),
  };
}

const A = settingsEditKey("tab-a", "task-1");
const B = settingsEditKey("tab-b", "task-1");

afterEach(() => {
  pruneSettingsEdits([]);
});

describe("settings-edit-store", () => {
  it("keys an edit by workspace tab and task", () => {
    startSettingsEdit(A, basicEdit());

    expect(getSettingsEdit(A)?.section).toBe("basic");
    expect(getSettingsEdit(B)).toBeNull();
    expect(getSettingsEdit(settingsEditKey("tab-a", "task-2"))).toBeNull();
  });

  it("is dirty only once the draft differs from what was stored", () => {
    startSettingsEdit(A, basicEdit());
    expect(isSettingsDirty(A)).toBe(false);

    updateSettingsEdit(A, (edit) =>
      edit.section === "basic" ? { ...edit, draft: { ...edit.draft, name: "新名稱" } } : edit,
    );
    expect(isSettingsDirty(A)).toBe(true);

    updateSettingsEdit(A, (edit) =>
      edit.section === "basic" ? { ...edit, draft: { ...edit.draft, name: "任務" } } : edit,
    );
    expect(isSettingsDirty(A)).toBe(false);
  });

  it("counts a label edit with unapplied text, or a file name to send, as dirty", () => {
    const labeling: SettingsEdit = {
      section: "labeling",
      revision: "r1",
      base: { outputSettings: { single_label: { allow_bypass: false } }, itemNames: [] },
      draft: { outputSettings: { single_label: { allow_bypass: false } }, itemNames: [] },
      editor: { format: "yaml", text: "outputs: []", status: "synced", loadedFileName: null },
      fileName: null,
      outcome: null,
    };
    startSettingsEdit(A, labeling);
    expect(isSettingsDirty(A)).toBe(false);

    startSettingsEdit(A, { ...labeling, editor: { ...labeling.editor, status: "unapplied" } });
    expect(isSettingsDirty(A)).toBe(true);

    startSettingsEdit(A, { ...labeling, fileName: "labels.yaml" });
    expect(isSettingsDirty(A)).toBe(true);
  });

  it("compares drafts by value, whatever the key order", () => {
    startSettingsEdit(A, basicEdit());
    updateSettingsEdit(A, (edit) =>
      edit.section === "basic"
        ? {
            ...edit,
            draft: {
              data: readDataset(settingsData(), datasetData()),
              outputTypeKeys: ["single_label"],
              inputTypeKey: "single_item",
              categoryKeys: ["classification"],
              name: "任務",
            },
          }
        : edit,
    );

    expect(isSettingsDirty(A)).toBe(false);
  });

  it.each<[string, Partial<BasicDataset>]>([
    ["an imported file removed", { kept: [1] }],
    ["a file added", { files: [newFile()] }],
    ["another list title", { listTitle: { field: "id", stale: false } }],
    ["a column given a role", { sourceRoles: rolesOf({ message: "input", id: "evidence" }) }],
    [
      "a dialogue switched on",
      {
        dialogue: {
          column: "message",
          declined: false,
          mapping: { text: "say", speaker: null, turnId: null, replyTo: null },
        },
      },
    ],
  ])("is dirty after %s", (_, change) => {
    startSettingsEdit(A, basicEdit());
    updateSettingsEdit(A, (edit) =>
      edit.section === "basic"
        ? { ...edit, draft: { ...edit.draft, data: { ...edit.draft.data, ...change } } }
        : edit,
    );

    expect(isSettingsDirty(A)).toBe(true);
  });

  it("is not dirty for what is only shown: an open preview, a kept-out file, an unused role", () => {
    startSettingsEdit(A, basicEdit());
    updateSettingsEdit(A, (edit) =>
      edit.section === "basic"
        ? {
            ...edit,
            draft: {
              ...edit.draft,
              data: {
                ...edit.draft.data,
                preview: { fileId: "f", column: null, pages: [], count: null, jobId: null },
                blockedNotes: [{ id: "n", fileName: "a.txt", reason: "format" }],
                sourceRoles: rolesOf({
                  message: "input",
                  channel: "evidence",
                  intent: "output",
                  id: "unused",
                }),
              },
            },
          }
        : edit,
    );

    expect(isSettingsDirty(A)).toBe(false);
  });

  it("forgets an edit on discard and tells its subscribers", () => {
    const listener = vi.fn();
    const stop = subscribeSettingsEdits(listener);
    startSettingsEdit(A, basicEdit());
    listener.mockClear();

    discardSettingsEdit(A);

    expect(getSettingsEdit(A)).toBeNull();
    expect(isSettingsDirty(A)).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });

  it("keeps only the edits of workspace tabs that still exist", () => {
    startSettingsEdit(A, basicEdit());
    startSettingsEdit(B, basicEdit());

    pruneSettingsEdits(["tab-b"]);

    expect(getSettingsEdit(A)).toBeNull();
    expect(getSettingsEdit(B)).not.toBeNull();
  });

  it("does nothing when an update targets no edit", () => {
    updateSettingsEdit(A, (edit) => edit);

    expect(getSettingsEdit(A)).toBeNull();
  });
});
