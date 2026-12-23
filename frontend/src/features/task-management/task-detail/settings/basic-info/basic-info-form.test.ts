/**
 * The basics editor's checks and request bodies (task-settings-edit design D11;
 * specs task-settings 「基本資料的編輯可以改檔案、欄位用途與清單標題」).
 */
import { describe, expect, it } from "vitest";

import type { TaskSettingsDetailData } from "@/api/generated/label-suite.schemas";

import { BLANK_CLASSIFICATION } from "../../../dataset-classification/classification-state";
import { classified, reviewed } from "../../../dataset-classification/classification.test-helper";
import { datasetParts } from "../../../task-new/create/create-task-payload";
import { summarizeRecords } from "../../../task-new/dataset/field-profile";
import { sourceKey } from "../../../task-new/dataset/record-source";
import { i18n } from "@/lib/i18n";

import type { DatasetErrorContext } from "../../../dataset-classification/dataset-error-text";
import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import type { BasicInfoValues } from "../settings-edit-store";
import { datasetData, settingsData } from "../settings-fixtures.test-helper";
import { readDataset, type BasicDataset } from "./basic-dataset";
import {
  basicDraftBody,
  basicValuesOf,
  checkBasicInfo,
  datasetDraftOf,
  firstError,
  placeServerErrors,
} from "./basic-info-form";

const THREAD = { column: "turns", text: "utterance", speaker: null, turnId: null, replyTo: null };

/** The values once the imported files are read. */
function readValues(
  detail: TaskSettingsDetailData = settingsData(),
  content: Parameters<typeof readDataset>[1] = datasetData(),
  change: Partial<BasicDataset> = {},
): BasicInfoValues {
  return { ...basicValuesOf(detail), data: { ...readDataset(detail, content), ...change } };
}

describe("the values", () => {
  it("starts from the stored values", () => {
    expect(basicValuesOf(settingsData())).toMatchObject({
      name: settingsData().name,
      categoryKeys: ["classification", "generation"],
      inputTypeKey: "single_item",
      outputTypeKeys: ["single_label", "free_text"],
      data: { read: false, kept: [], files: [] },
    });
  });

  it("goes back as it was stored, before the files are read and after", () => {
    const detail = settingsData({
      listTitle: "channel",
      threadFields: { ...THREAD, column: "message" },
    });
    const stored = {
      revision: "r1",
      fieldRoles: { message: "input", channel: "evidence", intent: "output" },
      listTitle: "channel",
      threadFields: { ...THREAD, column: "message" },
    };

    expect(basicDraftBody(basicValuesOf(detail), "r1")).toMatchObject(stored);
    expect(basicDraftBody(readValues(detail), "r1")).toMatchObject(stored);
    expect(basicDraftBody(readValues(), "r1")).toMatchObject({
      listTitle: null,
      threadFields: null,
    });
  });
});

describe("checkBasicInfo", () => {
  it("passes the stored values, read or not", () => {
    expect(checkBasicInfo(basicValuesOf(settingsData()), OPTIONS_ZH)).toEqual({});
    expect(checkBasicInfo(readValues(), OPTIONS_ZH)).toEqual({});
  });

  it("marks a blank name, a wrong input count and missing choices, in order", () => {
    const errors = checkBasicInfo(
      { ...readValues(), name: "  ", inputTypeKey: "item_pair", outputTypeKeys: [] },
      OPTIONS_ZH,
    );

    expect(errors).toEqual({
      name: { key: "settings.basic.errors.nameRequired" },
      roles: { key: "settings.basic.errors.inputCount", values: { name: "項目對", count: 2 } },
      selection: { key: "settings.basic.errors.selectionIncomplete" },
    });
    expect(firstError(errors)).toBe("name");
    expect(firstError({})).toBeNull();
  });

  it("asks for a file, and says nothing of the roles without one", () => {
    expect(checkBasicInfo(readValues(settingsData(), null), OPTIONS_ZH)).toEqual({
      dataset: { key: "settings.basic.errors.datasetRequired" },
    });
  });

  it("names a file that gives no record under the source", () => {
    const values = readValues();
    const dataset = { ...values.data.dataset, filesWithoutRecords: ["b.json"] };

    expect(checkBasicInfo({ ...values, data: { ...values.data, dataset } }, OPTIONS_ZH)).toEqual({
      dataset: {
        condition: {
          kind: "fileWithoutRecords",
          key: "conditions.fileWithoutRecords",
          params: { name: "b.json" },
        },
      },
    });
  });

  it("names a column with a role that some record lacks", () => {
    const columns = datasetData().columns.map((column) =>
      column.name === "channel"
        ? {
            ...column,
            presentCount: 1697,
            missingCount: 1,
            missingRecords: [{ sourceOrdinal: 1, rowNo: 900, recordId: null, isEmptyList: false }],
          }
        : column,
    );

    expect(
      checkBasicInfo(readValues(settingsData(), datasetData({ columns })), OPTIONS_ZH),
    ).toEqual({
      roles: {
        condition: {
          kind: "missing",
          key: "conditions.missing",
          params: { role: "evidence", column: "channel", count: 1 },
        },
      },
    });
  });
});

describe("datasetParts", () => {
  it("classifies a new file's own columns too, after the ones the table lists", () => {
    const record = { label: "a", message: "b", id: "1" };
    const summary = summarizeRecords([record]);
    if (summary === null) throw new Error("no summary");
    const file = new File([], "b.json");
    const row = {
      id: "f",
      file,
      name: file.name,
      size: 0,
      status: "ready" as const,
      progress: 100,
      candidates: [],
      summaries: new Map([[sourceKey([]), summary]]),
    };
    const kinds = { label: "answer", message: "public", id: "public" } as const;
    const values = readValues(settingsData(), datasetData(), {
      files: [row],
      classification: reviewed(classified(BLANK_CLASSIFICATION, "f", kinds), "f"),
    });

    expect(datasetParts(datasetDraftOf(values))?.dataset.files[0]?.classification).toEqual({
      public: ["id", "message"],
      answer: ["label"],
      split: [],
      other: [],
    });
  });
});

describe("placeServerErrors", () => {
  const context: DatasetErrorContext = {
    place: "basics",
    limits: OPTIONS_ZH.limits,
    inputs: { name: "單一項目", count: 1 },
    sent: {
      fieldRoles: { message: "input", channel: "evidence" },
      listTitle: "channel",
      threadFields: null,
      dataset: { files: [] },
    },
    fileNames: ["b.json"],
    evidenceNames: [],
    imported: [{ ordinal: 1, name: "a.json" }],
  };
  const place = (...items: { field: string; code: string }[]) =>
    placeServerErrors(items, context, i18n.getFixedT("zh-TW", ["taskNew", "taskDetail"]));

  it("puts each problem under its field, with or without the payload in its position", () => {
    for (const prefix of ["", "payload."]) {
      expect(
        place(
          { field: `${prefix}name`, code: "blank" },
          { field: `${prefix}outputTypes`, code: "output_outside_category" },
          { field: `${prefix}fieldRoles.0`, code: "not_a_column" },
        ),
      ).toEqual({
        errors: {
          name: { key: "settings.basic.errors.nameRequired" },
          selection: { key: "settings.basic.errors.selectionIncomplete" },
          roles: { refused: [{ field: "payload.fieldRoles.0", code: "not_a_column" }], context },
        },
        outcome: null,
        revertTitle: false,
      });
    }
  });

  it("keeps a missing value's column and record together, under the roles", () => {
    const { errors } = place(
      { field: "fieldRoles.1", code: "missing_value" },
      { field: "dataset.files.1.records.42", code: "missing_value" },
    );

    expect(errors.roles).toMatchObject({ refused: [{}, {}] });
  });

  it("holds the save when the files are others than on the platform", () => {
    expect(place({ field: "payload.dataset.keptSources", code: "unknown_source" })).toEqual({
      errors: {},
      outcome: "filesChanged",
      revertTitle: false,
    });
  });

  it("gives the list title up without another line", () => {
    expect(place({ field: "listTitle", code: "list_title_column" })).toEqual({
      errors: {},
      outcome: null,
      revertTitle: true,
    });
  });

  it("says at the foot that nothing was saved for a problem without a sentence, or for none", () => {
    expect(place({ field: "payload.dataset", code: "dataset_unchanged" }).outcome).toBe("failed");
    expect(place({ field: "somewhere", code: "else" }).outcome).toBe("failed");
    expect(place().outcome).toBe("failed");
  });
});
