/**
 * The texts a preview shows (ui-design §預覽的共通規則「文字來源」; ui-design
 * §兩塊原文; pair-segment-positions design D5): one unnamed text for a single
 * item, one named text per input column for an input type with more than one
 * input field (Hard Rule 5: only the count decides). The order is the
 * segments' order, so the small titles, the lists, the triples and the error
 * list all read a name from here.
 */
import type { TFunction } from "i18next";

import { paintColor } from "@/components/answer-controls/entity-palette";
import {
  inputBlocks,
  type PreviewBlock,
  type PreviewContent,
  type PreviewRecord,
} from "../preview-text";
import type { SpanRange } from "@/components/answer-controls/span-rules";
import { positionToIndex } from "../text-positions";
import type { OutputPreviewProps } from "./output-preview-props";

/** One input text's place and name. */
export interface PreviewItemName {
  /** Which input column's text it is, from 0; null for a single item's one text. */
  segment: number | null;
  /** Its name, shown above it and beside its positions; null for a single item. */
  name: string | null;
}

/** One input text as a preview block. */
export interface PreviewItem extends PreviewItemName {
  /** What the block shows. */
  content: PreviewContent;
}

/** What a span preview marks up. */
export type SourceText = { kind: "text"; text: string } | { kind: "omitted" };

/** One input text to mark up. */
export interface SourceItem extends PreviewItemName {
  /** Its text, or that it could not be brought back. */
  source: SourceText;
}

/** What the input texts are read from. */
export interface PreviewItemsInput {
  /** The dataset's first record; null before any dataset. */
  record: PreviewRecord | null;
  /** The chosen input type's field count. */
  inputFieldCount: number;
  /** The item-name card's names as typed; a blank one counts as none. */
  itemNames: readonly string[];
}

/** The input texts in the columns' order; a name is the typed one, the column's, or 句子 A／B. */
export function previewItems(
  { record, inputFieldCount, itemNames }: PreviewItemsInput,
  t: TFunction<"taskNew">,
): PreviewItem[] {
  const blocks = inputBlocks(record);
  if (inputFieldCount <= 1) {
    return blocks.slice(0, 1).map(({ content }) => ({ segment: null, name: null, content }));
  }
  const samples = [
    t("labelConfig.preview.pairSample.first"),
    t("labelConfig.preview.pairSample.second"),
  ];
  const sample: PreviewBlock = { column: null, content: { kind: "sample" } };
  const texts = record === null ? samples.map(() => sample) : blocks;
  return texts.map(({ column, content }, segment) => {
    const typed = itemNames[segment] ?? "";
    const name = typed.trim() === "" ? (column ?? samples[segment] ?? "") : typed;
    return { segment, name, content };
  });
}

/**
 * The text a block's content marks up: the type's own sample before any
 * dataset, or `omitted` when the value could not be brought back (M13), in
 * which case no selectable text is drawn at all. A dialogue's turns are
 * joined one per line; any other value is its JSON text.
 */
function sourceOf(content: PreviewContent, sample: string): SourceText {
  switch (content.kind) {
    case "sample":
      return { kind: "text", text: sample };
    case "text":
      return { kind: "text", text: content.text };
    case "empty":
      return { kind: "text", text: "" };
    case "omitted":
      return { kind: "omitted" };
    case "dialogue":
      return { kind: "text", text: content.turns.map((turn) => turn.text).join("\n") };
  }
}

/** The input texts a span preview marks up, `sample` for each before any dataset. */
export function sourceItems(
  input: PreviewItemsInput,
  sample: string,
  t: TFunction<"taskNew">,
): SourceItem[] {
  return previewItems(input, t).map(({ segment, name, content }) => ({
    segment,
    name,
    source: sourceOf(content, sample),
  }));
}

/** The characters of `range` in its own text; empty when that text was omitted. */
export function textAt(items: readonly SourceItem[], range: SpanRange): string {
  const text = textOf(items, range.segment);
  return text.slice(positionToIndex(text, range.start), positionToIndex(text, range.end));
}

/** The name of `segment`'s text; null for a single item. */
export function nameOf(items: readonly PreviewItemName[], segment: number | null): string | null {
  return items.find((item) => item.segment === segment)?.name ?? null;
}

/** The whole text of `segment`; empty when it was omitted. */
export function textOf(items: readonly SourceItem[], segment: number | null): string {
  const source = items.find((item) => item.segment === segment)?.source;
  return source?.kind === "text" ? source.text : "";
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A label list setting's names and stored colours, in order; malformed rows are skipped. */
export function labelsOf(value: unknown): { name: string; color: string | null }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) =>
    isRecord(item) && typeof item.name === "string" && item.name.trim() !== ""
      ? [{ name: item.name, color: typeof item.color === "string" ? item.color : null }]
      : [],
  );
}

/** The label-list and choice keys a span preview reads, from the declaration. */
export function spanFieldKeys(props: OutputPreviewProps): { labels: string; snap: string | null } {
  const fields = props.type.declaration.fields;
  return {
    labels: fields.find((field) => field.kind === "label_list")?.key ?? "",
    snap: fields.find((field) => field.kind === "choice")?.key ?? null,
  };
}

/** The colour to paint for a label of `labels`; the border colour for an unknown one. */
export function colorFor(
  labels: readonly { name: string; color: string | null }[],
  name: string,
): string {
  const found = labels.find((entry) => entry.name === name);
  return paintColor(found === undefined ? null : found.color);
}

/** The preview's snapping setting; `character` when it has none. */
export function snapUnitOf(props: OutputPreviewProps): string {
  const { snap } = spanFieldKeys(props);
  const value = snap === null ? undefined : props.type.settings[snap];
  return typeof value === "string" ? value : "character";
}

/** The value of the declaration's first label field (list or tree roots). */
export function labelOptions(props: OutputPreviewProps) {
  const key = props.type.declaration.fields.find(
    (field) => field.kind === "label_list" || field.kind === "label_tree",
  )?.key;
  return labelsOf(key === undefined ? undefined : props.type.settings[key]);
}

/** The semantic types: the declaration's tag list field. */
export function relationTypesOf(props: OutputPreviewProps): string[] {
  const key = props.type.declaration.fields.find((field) => field.kind === "tag_list")?.key;
  const value = key === undefined ? undefined : props.type.settings[key];
  return Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === "string") : [];
}
