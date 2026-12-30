import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { Announce } from "./announcement";
import {
  placed,
  type ResolveEntity,
  type TextSlot,
  type Triple,
  tripleKey,
} from "./relation-triples";

/** The slots of a triple, in the order they are filled. */
export const SLOTS = ["e1", "rel", "e2"] as const;
/** One of {@link SLOTS}. */
export type SlotName = (typeof SLOTS)[number];

/** What is in the slots of a triple that is not added yet. */
export type RelationDraft = Record<SlotName, TextSlot | null>;
type Draft = RelationDraft;
const EMPTY: Draft = { e1: null, rel: null, e2: null };

/** What {@link useRelationBuilder} works on. */
export interface RelationBuilderInput {
  /** The triples, in the order added. */
  triples: readonly Triple[];
  /** The triples changed: one added, given a type or deleted. */
  onTriples: (triples: Triple[]) => void;
  /** The selection on the text above; null before any drag. */
  selection: TextSlot | null;
  /** How E1 and E2 take the selection; the relation slot takes any text. */
  resolve: ResolveEntity;
  /** The refusal shown when E1 or E2 names no entity. */
  refusal: string;
  /** Whether the entity in an end's slot is still there; its slot is emptied when it is not. */
  exists?: (entity: TextSlot) => boolean;
  /** Said when a triple is in the list already, which then stays as it is; absent, it is added. */
  duplicateMessage?: string;
  /** Hears that a triple was added or deleted. */
  onAnnounce?: Announce;
  /** What is in the slots, where the page keeps it itself; null for nothing. */
  draft?: RelationDraft | null;
  /** The slots changed. With `draft` alone they are not the builder's own state. */
  onDraft?: (draft: RelationDraft) => void;
}

/** Where a sentence is said: under the steps while that selection stands, or in a triple's row. */
type Notice = { message: string } & ({ at: TextSlot | null } | { row: number } | { draft: Draft });

/** The draft without the ends whose entity is gone. */
function kept(draft: Draft, exists: RelationBuilderInput["exists"]): Draft {
  const gone = (end: TextSlot | null) => end !== null && exists?.(end) === false;
  if (!gone(draft.e1) && !gone(draft.e2)) return draft;
  return {
    ...draft,
    e1: gone(draft.e1) ? null : draft.e1,
    e2: gone(draft.e2) ? null : draft.e2,
  };
}

/** The builder's draft, over triples and a selection the caller owns. */
export function useRelationBuilder(input: RelationBuilderInput) {
  const { triples, onTriples, selection, duplicateMessage, onAnnounce } = input;
  const { t } = useTranslation("answerControls");
  const [own, setOwn] = useState<Draft>(EMPTY);
  const held = input.onDraft === undefined ? own : (input.draft ?? EMPTY);
  const setDraft = input.onDraft ?? setOwn;
  const [notice, setNotice] = useState<Notice | null>(null);
  const draft = kept(held, input.exists);
  // An entity marked on the same place later is another one.
  if (draft !== held) setDraft(draft);
  const next = SLOTS.find((slot) => draft[slot] === null) ?? null;
  const filled = [...SLOTS].reverse().find((slot) => draft[slot] !== null) ?? null;

  const known = (triple: Triple, among: readonly Triple[]) => {
    const key = tripleKey(triple);
    return duplicateMessage !== undefined && among.some((each) => tripleKey(each) === key);
  };
  const stepNotice = () => {
    if (notice === null || "row" in notice) return null;
    if ("at" in notice) return notice.at === selection ? notice.message : null;
    return notice.draft === draft ? notice.message : null;
  };

  return {
    selection,
    draft,
    /** What is wrong with the last step; null for nothing. */
    error: stepNotice(),
    /** What is wrong with the type chosen in the row at `index`; null for nothing. */
    rowError: (index: number) =>
      notice !== null && "row" in notice && notice.row === index ? notice.message : null,
    next,
    filled,
    fill: (slot: SlotName) => {
      if (selection === null) {
        setNotice({ message: t("selectFirst"), at: selection });
        return;
      }
      const value = slot === "rel" ? selection : input.resolve(selection);
      if (value === null) {
        setNotice({ message: input.refusal, at: selection });
        return;
      }
      setNotice(null);
      setDraft({ ...draft, [slot]: value });
    },
    undo: () => {
      if (filled !== null) setDraft({ ...draft, [filled]: null });
    },
    add: () => {
      const { e1, rel, e2 } = draft;
      if (e1 === null || rel === null || e2 === null) return;
      const triple = { e1: placed(e1), rel: placed(rel), e2: placed(e2), type: null };
      if (known(triple, triples)) {
        setNotice({ message: duplicateMessage ?? "", draft });
        return;
      }
      setNotice(null);
      setDraft(EMPTY);
      onTriples([...triples, triple]);
      onAnnounce?.({ kind: "tripleAdded", count: triples.length + 1 });
    },
    setType: (index: number, type: string) => {
      const others = triples.filter((_, i) => i !== index);
      const own = triples[index];
      if (own !== undefined && known({ ...own, type }, others)) {
        setNotice({ message: duplicateMessage ?? "", row: index });
        return;
      }
      setNotice(null);
      onTriples(triples.map((entry, i) => (i === index ? { ...entry, type } : entry)));
    },
    remove: (index: number) => {
      setNotice(null);
      onTriples(triples.filter((_, i) => i !== index));
      onAnnounce?.({ kind: "tripleDeleted", count: triples.length - 1 });
    },
  };
}

/** The state of {@link useRelationBuilder}. */
export type RelationBuilderState = ReturnType<typeof useRelationBuilder>;
