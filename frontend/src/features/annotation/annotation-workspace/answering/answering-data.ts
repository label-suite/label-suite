/**
 * What the two reads give for answering, as api-contract.md writes it. It goes
 * when the generated client has these types (tasks 9.4); the type check then
 * proves that they were the same.
 */

/** The setting's field, as the catalog declares it. */
export interface AnswerFieldData {
  /** The key in `settings`. */
  key: string;
  /** What kind of value it holds. */
  kind:
    | "label_list"
    | "label_tree"
    | "tag_list"
    | "dimension"
    | "dimension_list"
    | "number"
    | "choice"
    | "boolean"
    | "text";
  /** Where the four numbers of a `dimension` are; null for every other kind. */
  dimensionKeys: { name: string; min: string; max: string; step: string } | null;
}

/** Where an annotation is. */
export interface PrefillPositionData {
  /** Which text, from 0; null when the data does not say, -1 for one that cannot be. */
  segment: number | null;
  /** Its first character. */
  start: number;
  /** One past its last character. */
  end: number;
}

/** One prefilled range. */
export interface PrefillSpanData extends PrefillPositionData {
  /** Its label. */
  label: string;
}

/** One part of a prefilled triple. */
export interface PrefillPartData {
  /** Its text, as the data has it. */
  text: string;
  /** Where it is; null when the data does not say. */
  position: PrefillPositionData | null;
}

/** One prefilled triple. */
export interface PrefillTripleData {
  /** The first argument. */
  first: PrefillPartData;
  /** The words that relate them. */
  relation: PrefillPartData;
  /** The second argument. */
  second: PrefillPartData;
  /** Its type; null when the data has none. */
  relationType: string | null;
}

/** What one item is prefilled with, told apart by its shape. */
export type PrefillValueData =
  | { shape: "label"; value: string }
  | { shape: "number"; value: number }
  | { shape: "label_list"; value: string[] }
  | { shape: "label_paths"; value: string[][] }
  | { shape: "number_map"; value: { name: string; value: number }[] }
  | { shape: "spans"; value: PrefillSpanData[] }
  | { shape: "triples"; value: PrefillTripleData[] }
  | { shape: "empty"; value: never[] };

/** The prefill of one output type. */
export interface PrefillData {
  /** The `key` of one of the task's output types. */
  outputType: string;
  /** What it starts with. */
  value: PrefillValueData;
}
