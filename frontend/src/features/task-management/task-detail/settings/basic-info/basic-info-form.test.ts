/**
 * The basics editor's checks and request bodies (task-settings-edit design D11;
 * spec task-settings 「基本資料的編輯只改得到存著的欄位」).
 */
import { describe, expect, it } from "vitest";

import { OPTIONS_ZH } from "../../../task-new/task-new-fixtures.test-helper";
import { settingsData } from "../settings-fixtures.test-helper";
import {
  basicDraftBody,
  basicValuesOf,
  checkBasicInfo,
  firstError,
  placeServerErrors,
} from "./basic-info-form";

const THREAD = { column: "turns", text: "utterance", speaker: null, turnId: null, replyTo: null };

describe("basic-info-form", () => {
  it("starts from the stored values", () => {
    expect(basicValuesOf(settingsData({ threadFields: THREAD }))).toEqual({
      name: settingsData().name,
      categoryKeys: ["classification", "generation"],
      inputTypeKey: "single_item",
      outputTypeKeys: ["single_label", "free_text"],
      fieldRoles: { message: "input", channel: "evidence", intent: "output" },
      threadEnabled: true,
    });
  });

  it("sends the stored mapping only while the tick is on", () => {
    const detail = settingsData({ threadFields: THREAD });
    const values = basicValuesOf(detail);

    expect(basicDraftBody(values, "r1", detail).threadFields).toEqual(THREAD);
    expect(basicDraftBody({ ...values, threadEnabled: false }, "r1", detail)).toMatchObject({
      revision: "r1",
      threadFields: null,
    });
  });

  it("sends the stored list title back unchanged", () => {
    for (const listTitle of ["channel", null]) {
      const detail = settingsData({ listTitle });
      expect(basicDraftBody(basicValuesOf(detail), "r1", detail).listTitle).toBe(listTitle);
    }
  });

  it("passes the stored values", () => {
    const detail = settingsData();

    expect(checkBasicInfo(basicValuesOf(detail), detail, OPTIONS_ZH)).toEqual({});
  });

  it("marks a blank name, a wrong input count and missing choices, in order", () => {
    const detail = settingsData();
    const errors = checkBasicInfo(
      {
        ...basicValuesOf(detail),
        name: "  ",
        inputTypeKey: "item_pair",
        outputTypeKeys: [],
      },
      detail,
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

  it("keeps the list title's column from becoming Output or unused", () => {
    const detail = settingsData({ listTitle: "channel" });
    const values = basicValuesOf(detail);

    for (const role of ["output", "unused"] as const) {
      expect(
        checkBasicInfo(
          { ...values, fieldRoles: { ...values.fieldRoles, channel: role } },
          detail,
          OPTIONS_ZH,
        ).roles,
      ).toEqual({ key: "settings.basic.errors.listTitleColumn", values: { column: "channel" } });
    }
  });

  it("places a 400's items under their fields, and the rest at the card's foot", () => {
    const detail = settingsData();
    const values = basicValuesOf(detail);

    expect(
      placeServerErrors(
        [
          { field: "name", code: "blank" },
          { field: "outputTypes", code: "output_outside_category" },
        ],
        values,
        detail,
        OPTIONS_ZH,
      ),
    ).toEqual({
      errors: {
        name: { key: "settings.basic.errors.nameRequired" },
        selection: { key: "settings.basic.errors.selectionIncomplete" },
      },
      unplaced: false,
    });
    expect(
      placeServerErrors(
        [{ field: "threadFields.text", code: "not_a_column" }],
        values,
        detail,
        OPTIONS_ZH,
      ),
    ).toEqual({
      errors: {},
      unplaced: true,
    });
    expect(
      placeServerErrors([{ field: "fieldRoles", code: "not_a_column" }], values, detail, OPTIONS_ZH)
        .unplaced,
    ).toBe(true);
    expect(placeServerErrors([], values, detail, OPTIONS_ZH).unplaced).toBe(true);
  });
});
