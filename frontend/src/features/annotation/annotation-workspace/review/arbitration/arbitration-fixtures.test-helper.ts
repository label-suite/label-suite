/**
 * What is in dispute, as `getReviewWorkspaceUnit` gives it (annotation-arbitration
 * api-contract.md), for the tests of ruling on it. It is built with the
 * generated types, so a renamed field fails the type check. Every text is made
 * up, and none of it is a ground truth (Hard Rule 6).
 */
import type {
  AnswerMarkData,
  AnswerSpanData,
  ArbitrationData,
  ArbitrationItemData,
  DisputeSideData,
  RelationUsesData,
  RulingItemData,
} from "@/api/generated/label-suite.schemas";

import type { OutputType } from "../../answering/answer-blocks";
import { ENTITY, RELATION, input } from "../../answering/answering-fixtures.test-helper";
import { reviewed } from "../review-unit-data.test-helper";

type Value = DisputeSideData["value"];

export const ABSENT: DisputeSideData = { kind: "absent", value: null, relationUses: [] };
export const UNDECIDABLE: DisputeSideData = { kind: "undecidable", value: null, relationUses: [] };

/** A side that has a value. */
export function sideWith(value: Value, relationUses: RelationUsesData[] = []): DisputeSideData {
  return { kind: "value", value, relationUses };
}

/** One item; the reviewer corrected it and said why, unless it says otherwise. */
export function dispute(
  { key }: Pick<OutputType, "key">,
  annotator: DisputeSideData,
  reviewer: DisputeSideData,
  more: Partial<ArbitrationItemData> = {},
): ArbitrationItemData {
  return {
    outputType: key,
    itemKey: JSON.stringify([key, annotator.value, reviewer.value]),
    isWhole: false,
    annotator,
    reviewer,
    reviewerDecision: "modify",
    reviewerReason: "CANARY-審核理由",
    ...more,
  };
}

/** One settled item; the arbiter took the annotator's side, unless it says otherwise. */
export function settled(
  { key }: Pick<OutputType, "key">,
  more: Partial<RulingItemData> = {},
): RulingItemData {
  return {
    outputType: key,
    isWhole: false,
    item: null,
    outcome: "annotator",
    value: null,
    by: "arbiter",
    ...more,
  };
}

/** The text the marks below are in. */
export const TEXT = "左心耳位於左心房和心房之間並產生淤滯";
export const FIELDS = [input("text", TEXT)];

const markOf = (text: string): AnswerMarkData => {
  const start = TEXT.indexOf(text);
  return { text, start, end: start + text.length };
};
/** An entity by its words. */
export function entity(text: string, label = "ORG"): AnswerSpanData {
  return { ...markOf(text), label };
}
/** 「左心耳」 to another word. */
export function relationTo(object: string, relation = "位於") {
  return { subject: markOf("左心耳"), relation: markOf(relation), object: markOf(object) };
}

const BOTH: RelationUsesData[] = [{ index: 0, ends: ["subject", "object"] }];
const REMOVED = "左心房";

/** The task with entities and relations, and what the annotator submitted. */
export const RELATED = {
  outputTypes: [ENTITY, RELATION],
  answers: [
    reviewed(
      ENTITY,
      { spans: [entity("左心耳"), entity(REMOVED), entity("淤滯")] },
      { answerMark: null },
    ),
    reviewed(
      RELATION,
      { triples: [relationTo(REMOVED), relationTo("淤滯", "產生")] },
      { answerMark: null },
    ),
  ],
} as const;

/** The reviewer took one entity and the relation with it away. */
export const REMOVED_ONE: ArbitrationData = {
  items: [
    dispute(ENTITY, sideWith({ spans: [entity(REMOVED)] }), ABSENT),
    dispute(RELATION, sideWith({ triples: [relationTo(REMOVED)] }, BOTH), ABSENT),
  ],
  agreedRelations: [
    { outputType: RELATION.key, relationUses: [{ index: 1, ends: ["subject", "object"] }] },
  ],
};

/** The reviewer could not decide on the entities and approved the relations. */
export const UNDECIDED_ENTITIES: ArbitrationData = {
  items: [
    dispute(
      ENTITY,
      sideWith({ spans: [entity("左心耳"), entity(REMOVED), entity("淤滯")] }),
      UNDECIDABLE,
      { isWhole: true, reviewerDecision: "bypass", itemKey: "whole" },
    ),
  ],
  agreedRelations: [
    {
      outputType: RELATION.key,
      relationUses: [
        { index: 0, ends: ["subject", "object"] },
        { index: 1, ends: ["subject", "object"] },
      ],
    },
  ],
};

/** The entity became longer, so taking both overlaps. */
export const LONGER: ArbitrationData = {
  items: [
    dispute(ENTITY, sideWith({ spans: [entity("心房")] }), ABSENT),
    dispute(ENTITY, ABSENT, sideWith({ spans: [entity("左心房")] })),
  ],
  agreedRelations: [],
};
