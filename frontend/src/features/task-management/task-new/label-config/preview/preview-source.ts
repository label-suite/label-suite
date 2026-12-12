/**
 * The text a span preview marks up (ui-design §預覽的共通規則「文字來源」): the
 * first Input column's first value, the type's own sample before any
 * dataset, or `omitted` when that value could not be brought back (M13), in
 * which case no selectable text is drawn at all. A dialogue's turns are
 * joined one per line; any other value is its JSON text.
 */
import { paintColor } from "../entity-palette";
import { inputBlocks, type PreviewRecord } from "../preview-text";
import type { OutputPreviewProps } from "./output-preview-props";

/** What a span preview marks up. */
export type SourceText = { kind: "text"; text: string } | { kind: "omitted" };

/** The source text of `record`, `sample` before any dataset. */
export function sourceText(record: PreviewRecord | null, sample: string): SourceText {
  const [block] = inputBlocks(record);
  const content = block?.content ?? { kind: "empty" };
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
