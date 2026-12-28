/**
 * The eight output types as `getAnnotationWorkspace` gives them
 * (annotation-answering api-contract.md), for the tests of the answering
 * parts. They are built with the generated types, so a renamed field fails the
 * type check. Every text is made up, and none of it is a ground truth (Hard
 * Rule 6).
 */
import type {
  AnnotationWorkspaceOutputTypeData,
  ItemFieldData,
  ItemTurnData,
} from "@/api/generated/label-suite.schemas";

type Output = AnnotationWorkspaceOutputTypeData;

/** What is registered for an output type; nothing unless it is named. */
export function rules(more: Partial<Output["answerRules"]> = {}): Output["answerRules"] {
  return {
    labelSetting: null,
    lengthSetting: null,
    maxPaths: null,
    overlapSetting: null,
    positionsRequired: false,
    selectionSetting: null,
    ...more,
  };
}

function output(more: Partial<Output> & Pick<Output, "key" | "name" | "preview">): Output {
  return {
    answerRules: rules(),
    group: "made-up",
    showsPreviewTitle: true,
    rendersInput: false,
    rendersEvidence: false,
    entitySource: null,
    allowsBypass: true,
    fields: [],
    settings: {},
    ...more,
  };
}

const TYPES = [
  { name: "PER", color: "#6366F1" },
  { name: "ORG", color: "#10B981" },
];

export const SINGLE = output({
  key: "single_label",
  answerRules: rules({ labelSetting: "label_options", maxPaths: 1 }),
  name: "單一標籤",
  preview: "single_choice",
  fields: [{ key: "label_options", kind: "label_list", dimensionKeys: null }],
  settings: {
    label_options: [
      { name: "positive", color: "#10B981" },
      { name: "negative", color: "#EC4899" },
    ],
  },
});
export const MULTI = output({
  key: "multi_label",
  answerRules: rules({ labelSetting: "label_options", selectionSetting: "max_selections" }),
  name: "多標籤",
  preview: "tree_choice",
  fields: [
    { key: "label_options", kind: "label_tree", dimensionKeys: null },
    { key: "max_selections", kind: "number", dimensionKeys: null },
  ],
  settings: {
    label_options: [
      {
        id: "emotion",
        name: "emotion",
        color: null,
        children: [{ id: "joy", name: "joy", color: "#10B981", children: [] }],
      },
      { id: "surprise", name: "surprise", color: "#F59E0B", children: [] },
    ],
    max_selections: 0,
  },
});
export const SCORE = output({
  key: "single_dimension",
  name: "單維度",
  preview: "slider",
  fields: [
    {
      key: "dimension",
      kind: "dimension",
      dimensionKeys: { name: "dimension_name", min: "min", max: "max", step: "step" },
    },
  ],
  settings: { dimension_name: "score", min: 1, max: 5, step: 1 },
});
export const SCORES = output({
  key: "multi_dimension",
  name: "多維度",
  preview: "slider_list",
  fields: [{ key: "dimensions", kind: "dimension_list", dimensionKeys: null }],
  settings: {
    dimensions: [
      { name: "流暢度", min: 1, max: 5, step: 1 },
      { name: "忠實度", min: 1, max: 5, step: 1 },
    ],
  },
});
export const SEQUENCE = output({
  key: "sequence_tagging",
  answerRules: rules({ labelSetting: "entities", positionsRequired: true }),
  name: "序列標註",
  preview: "span_tagging",
  showsPreviewTitle: false,
  rendersInput: true,
  fields: [
    { key: "entities", kind: "label_list", dimensionKeys: null },
    { key: "snap_unit", kind: "choice", dimensionKeys: null },
  ],
  settings: { entities: TYPES, snap_unit: "character" },
});
export const ENTITY = output({
  key: "entity_recognition",
  answerRules: rules({ labelSetting: "entities", overlapSetting: "allow_overlapping" }),
  name: "實體辨識",
  preview: "entity_spans",
  rendersInput: true,
  fields: [
    { key: "entities", kind: "label_list", dimensionKeys: null },
    { key: "snap_unit", kind: "choice", dimensionKeys: null },
    { key: "allow_overlapping", kind: "boolean", dimensionKeys: null },
  ],
  settings: { entities: TYPES, snap_unit: "character", allow_overlapping: false },
});
export const RELATION = output({
  key: "relation_identification",
  answerRules: rules({ labelSetting: "relation_types" }),
  name: "關係識別",
  preview: "relation_triples",
  rendersInput: true,
  entitySource: "entity_recognition",
  fields: [{ key: "relation_types", kind: "tag_list", dimensionKeys: null }],
  settings: { relation_types: ["causes"] },
});
export const FREE_TEXT = output({
  key: "free_text",
  answerRules: rules({ lengthSetting: "max_length" }),
  name: "自由文字",
  preview: "free_text",
  showsPreviewTitle: false,
  rendersInput: true,
  rendersEvidence: true,
  fields: [
    { key: "input_instruction", kind: "text", dimensionKeys: null },
    { key: "output_instruction", kind: "text", dimensionKeys: null },
    { key: "max_length", kind: "number", dimensionKeys: null },
  ],
  settings: {
    input_instruction: "請閱讀以下內容",
    output_instruction: "請輸入回答",
    max_length: 100,
  },
});

/** The eight, in the order of the catalog. */
export const EIGHT: readonly Output[] = [
  SEQUENCE,
  ENTITY,
  RELATION,
  SINGLE,
  MULTI,
  SCORE,
  SCORES,
  FREE_TEXT,
];

/** An input field with a made-up text. */
export function input(
  name: string,
  text: string,
  format: "text" | "json" | "raw_turns" = "text",
): ItemFieldData {
  return { name, role: "input", format, text, turns: null };
}

/** An input field that is a dialogue; a turn is its text, or what differs from a bare one. */
export function dialogue(
  name: string,
  given: readonly (string | Partial<ItemTurnData>)[],
): ItemFieldData {
  const turns = given.map((turn, index) => ({
    text: "",
    speaker: null,
    number: String(index + 1),
    replyTo: null,
    ...(typeof turn === "string" ? { text: turn } : turn),
  }));
  return { name, role: "input", format: "turns", text: "", turns };
}

/** A background field. */
export function evidence(name: string, text: string): ItemFieldData {
  return { name, role: "evidence", format: "text", text, turns: null };
}
