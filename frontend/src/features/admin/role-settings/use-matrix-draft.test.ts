/**
 * The edit draft (role-settings design D10; ui-design §狀態管理): the base is
 * frozen when editing starts, `isDirty` compares cell by cell, and a newer
 * saved matrix read in the background changes neither the draft nor the base.
 */
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { RoleMatrixData } from "@/api/generated/label-suite.schemas";
import { defaultMatrix } from "@/test/role-matrix-fixtures";

import { cellId } from "./matrix-cells";
import { useMatrixDraft } from "./use-matrix-draft";

const EXPORT = cellId("reviewer", "dataset.export");

function render(saved: RoleMatrixData | null = defaultMatrix(3)) {
  return renderHook(({ matrix }) => useMatrixDraft(matrix), { initialProps: { matrix: saved } });
}

describe("useMatrixDraft", () => {
  it("starts in view mode, showing the saved values", () => {
    const { result } = render();

    expect(result.current.mode).toBe("view");
    expect(result.current.values?.get(EXPORT)).toBe(false);
    expect(result.current.isDirty).toBe(false);
  });

  it("counts a cell changed and changed back as no change (clarification Q2)", () => {
    const { result } = render();

    act(() => {
      result.current.enterEdit();
    });
    act(() => {
      result.current.setCell(EXPORT, true);
    });
    expect(result.current.isDirty).toBe(true);
    expect(result.current.values?.get(EXPORT)).toBe(true);

    act(() => {
      result.current.setCell(EXPORT, false);
    });
    expect(result.current.isDirty).toBe(false);
  });

  it("keeps the draft and the frozen base when a newer matrix is read in the background", () => {
    const { result, rerender } = render(defaultMatrix(3));
    act(() => {
      result.current.enterEdit();
    });
    act(() => {
      result.current.setCell(EXPORT, true);
    });

    rerender({
      matrix: defaultMatrix(4, [
        { roleKey: "annotator", permissionKey: "dataset.export", allowed: true },
      ]),
    });

    expect(result.current.baseVersion).toBe(3);
    expect(result.current.values?.get(EXPORT)).toBe(true);
    expect(result.current.values?.get(cellId("annotator", "dataset.export"))).toBe(false);
    expect(result.current.isDirty).toBe(true);
  });

  it("puts the draft back to the base and leaves edit mode on discard", () => {
    const { result } = render();
    act(() => {
      result.current.enterEdit();
    });
    act(() => {
      result.current.setCell(EXPORT, true);
    });

    act(() => {
      result.current.discard();
    });

    expect(result.current.mode).toBe("view");
    expect(result.current.values?.get(EXPORT)).toBe(false);
    expect(result.current.isDirty).toBe(false);
  });

  it("takes a reloaded matrix as the new base and stays in edit mode", () => {
    const { result } = render(defaultMatrix(3));
    act(() => {
      result.current.enterEdit();
    });
    act(() => {
      result.current.setCell(EXPORT, true);
      result.current.markConflict();
    });

    act(() => {
      result.current.reload(
        defaultMatrix(4, [
          { roleKey: "reviewer", permissionKey: "dataset.ingestion.create", allowed: true },
        ]),
      );
    });

    expect(result.current.mode).toBe("edit");
    expect(result.current.baseVersion).toBe(4);
    expect(result.current.conflict).toBe(false);
    expect(result.current.isDirty).toBe(false);
    expect(result.current.values?.get(EXPORT)).toBe(false);
    expect(result.current.values?.get(cellId("reviewer", "dataset.ingestion.create"))).toBe(true);
  });
});
