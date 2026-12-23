/**
 * The texts a preview shows (ui-design §預覽的共通規則「文字來源」; ui-design
 * §兩塊原文; pair-segment-positions design D5): one unnamed text for a single
 * item, one named text per input column for an input type with more than one
 * input field (Hard Rule 5: only the count decides). The order is the
 * segments' order, so the small titles, the lists, the triples and the error
 * list all read a name from here.
 */
import type { TFunction } from "i18next";

import {
  labelSettings,
  relationTypeSettings,
  snapSetting,
} from "@/components/answer-controls/answer-settings";
import type {
  SourceItem,
  SourceItemName,
  SourceText,
} from "@/components/answer-controls/source-text";

import {
  inputBlocks,
  type PreviewBlock,
  type PreviewContent,
  type PreviewRecord,
} from "../preview-text";
import type { OutputPreviewProps } from "./output-preview-props";

/** One input text as a preview block. */
export interface PreviewItem extends SourceItemName {
  /** What the block shows. */
  content: PreviewContent;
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

/** The label-list and choice keys a span preview reads, from the declaration. */
export function spanFieldKeys(props: OutputPreviewProps): { labels: string; snap: string | null } {
  const fields = props.type.declaration.fields;
  return {
    labels: fields.find((field) => field.kind === "label_list")?.key ?? "",
    snap: fields.find((field) => field.kind === "choice")?.key ?? null,
  };
}

/** The preview's snapping setting; `character` when it has none. */
export function snapUnitOf({ type }: OutputPreviewProps): string {
  return snapSetting(type.declaration.fields, type.settings);
}

/** The value of the declaration's first label field (list or tree roots). */
export function labelOptions({ type }: OutputPreviewProps) {
  return labelSettings(type.declaration.fields, type.settings);
}

/** The semantic types: the declaration's tag list field. */
export function relationTypesOf({ type }: OutputPreviewProps): string[] {
  return relationTypeSettings(type.declaration.fields, type.settings);
}
