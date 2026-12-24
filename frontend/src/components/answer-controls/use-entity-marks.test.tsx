/** The entities are given and reported; only the type and the selection waiting for one are kept. */
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import type { SourceItem } from "./source-text";
import type { LabelledSpan } from "./span-rules";
import { type EntityMarksInput, uniqueEntities, useEntityMarks } from "./use-entity-marks";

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

/** The hook over entities it is given back, as a page keeps them. */
function live(given: Partial<EntityMarksInput> = {}, start: LabelledSpan[] = [PER]) {
  const hook = renderHook(() => {
    const [entities, onChange] = useState(start);
    const input = { items: ITEMS, snap: "character", locale: "en", entities, onChange };
    return { ...useEntityMarks({ ...input, ...given }), entities };
  });
  const select = (from: number, to: number, again?: boolean) => {
    act(() => {
      hook.result.current.onSelect({ segment: null, start: from, end: to }, again);
    });
  };
  const type = (label: string) => {
    act(() => {
      hook.result.current.onType(label);
    });
  };
  const end = () => {
    act(() => {
      hook.result.current.onSelectionEnd();
    });
  };
  return { now: () => hook.result.current, select, type, end };
}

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

describe("useEntityMarks where entities may not cross", () => {
  const refuseOverlap = true;

  it("refuses a crossing selection at once, names what is in the way and keeps the type", () => {
    const { now, select, type } = live({ refuseOverlap });
    type("LOC");
    select(3, 8);

    expect(now().refusal).toMatchObject({ range: { start: 3, end: 8 }, blocking: [PER] });
    expect(now().entities).toEqual([PER]);
    expect(now().active).toBe("LOC");
    select(6, 11);
    expect(now().refusal).toBeNull();
    expect(now().entities).toEqual([PER, entity(6, 11, "LOC")]);
  });

  it("marks nothing for a type pressed on a refused selection", () => {
    const { now, select, type } = live({ refuseOverlap });
    select(3, 8);
    type("LOC");

    expect(now().entities).toEqual([PER]);
    expect(now().active).toBeNull();
    expect(now().refusal).not.toBeNull();
  });

  it("takes exactly an entity as a selection, and refuses a second type on it", () => {
    const { now, select, type } = live({ refuseOverlap, selectsMarked: true });
    type("LOC");
    select(0, 5);
    expect(now().refusal).toBeNull();
    expect(now().pending).toEqual({ segment: null, start: 0, end: 5 });
    expect(now().active).toBe("LOC");

    type("ORG");
    expect(now().refusal).toMatchObject({ blocking: [PER] });
    expect(now().entities).toEqual([PER]);
  });
});

describe("選好之後再調整就換掉那一筆", () => {
  const refuseOverlap = true;

  it("(1) before a type: the waiting selection is the last one", () => {
    const { now, select, type } = live({ refuseOverlap });
    select(6, 11);
    select(6, 17, true);
    type("LOC");

    expect(now().entities).toEqual([PER, entity(6, 17, "LOC")]);
  });

  it("(2) with a type: the entity made is replaced in its place, never compared with itself", () => {
    const { now, select, type } = live({ refuseOverlap });
    type("LOC");
    select(6, 11);
    select(6, 17, true);
    select(8, 17, true);

    expect(now().entities).toEqual([PER, entity(8, 17, "LOC")]);
    expect(now().refusal).toBeNull();
  });

  it("(3) refused: the last allowed one stays, and is replaced when the next is allowed", () => {
    const { now, select, type } = live({ refuseOverlap });
    type("LOC");
    select(6, 11);
    select(4, 11, true);
    expect(now().entities).toEqual([PER, entity(6, 11, "LOC")]);
    expect(now().refusal).toMatchObject({ blocking: [PER] });

    select(5, 11, true);
    expect(now().entities).toEqual([PER, entity(5, 11, "LOC")]);
    expect(now().refusal).toBeNull();
  });

  it("a new selection, or one after the end, adds one of its own", () => {
    const { now, select, type, end } = live({ refuseOverlap });
    type("LOC");
    select(6, 11);
    select(12, 14);
    end();
    select(12, 17, true);
    expect(now().entities).toEqual([PER, entity(6, 11, "LOC"), entity(12, 14, "LOC")]);
    expect(now().refusal).not.toBeNull();
  });

  it("the last allowed selection can be marked after a refused one has ended", () => {
    const { now, select, type, end } = live({ refuseOverlap });
    select(6, 11);
    select(4, 11, true);
    type("LOC");
    expect(now().entities).toEqual([PER]);

    end();
    type("LOC");
    expect(now().entities).toEqual([PER, entity(6, 11, "LOC")]);
  });
});
