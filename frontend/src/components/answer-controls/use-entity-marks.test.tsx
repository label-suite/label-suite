/** The entities are given and reported; only the type and the selection waiting for one are kept. */
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { SourceItem } from "./source-text";
import type { LabelledSpan } from "./span-rules";
import { uniqueEntities, useEntityMarks } from "./use-entity-marks";

const ITEMS: SourceItem[] = [
  { segment: null, name: null, source: { kind: "text", text: "hello brave world" } },
];
const entity = (start: number, end: number, label: string): LabelledSpan => ({
  segment: null,
  start,
  end,
  label,
});
const PER = entity(0, 5, "PER");

function marks(entities: readonly LabelledSpan[] = [PER]) {
  const onChange = vi.fn<(entities: LabelledSpan[]) => void>();
  const hook = renderHook(() =>
    useEntityMarks({ items: ITEMS, snap: "character", locale: "en", entities, onChange }),
  );
  return { ...hook, onChange };
}

describe("useEntityMarks", () => {
  it("reports the entities with the new one last, whichever comes first", () => {
    const { result, onChange } = marks();

    act(() => {
      result.current.onSelect({ segment: null, start: 6, end: 11 });
    });
    expect(result.current.pending).toMatchObject({ start: 6, end: 11 });
    expect(onChange).not.toHaveBeenCalled();
    act(() => {
      result.current.onType("LOC");
    });
    expect(onChange).toHaveBeenLastCalledWith([PER, entity(6, 11, "LOC")]);

    act(() => {
      result.current.onSelect({ segment: null, start: 12, end: 17 });
    });
    // It hides nothing: the entity reported before was never given back.
    expect(onChange).toHaveBeenLastCalledWith([PER, entity(12, 17, "LOC")]);
  });

  it("reports the rest after a deletion, and nothing for the same type on the same place", () => {
    const { result, onChange } = marks();

    act(() => {
      result.current.onType("PER");
    });
    act(() => {
      result.current.onSelect({ segment: null, start: 0, end: 5 });
    });
    expect(onChange).not.toHaveBeenCalled();
    act(() => {
      result.current.onDelete(0);
    });
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("keeps the first of the same entities", () => {
    expect(uniqueEntities([PER, entity(0, 5, "LOC"), { ...PER }])).toEqual([
      PER,
      entity(0, 5, "LOC"),
    ]);
  });
});
