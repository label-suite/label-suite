/**
 * Item pair datasets of the pair segment journeys (pair-segment-positions
 * design D10). The records are made up and written inline; none is a real test
 * set (Hard Rule 6).
 */
import type { UploadPayload } from "./task-new-datasets.ts";

/** The first record's two texts; 「小明」 is in both. */
export const PAIR_TEXTS = { premise: "王小明睡著了", hypothesis: "小明今天住在台北" } as const;

/** One span as the dataset writes it. */
export interface DatasetSpan {
  /** Which input column it is in; absent when the dataset does not say. */
  segment?: number | null;
  /** Its first character. */
  start: number;
  /** One past its last character. */
  end: number;
  /** Its label. */
  label: string;
}

/**
 * An item pair file in `premise` and `hypothesis`. With `spans`, the first
 * record also has that column; the second record is only filler.
 */
export function pairUpload(spans?: readonly DatasetSpan[]): UploadPayload {
  const annotated = (value: readonly DatasetSpan[]) =>
    spans === undefined ? {} : { spans: value };
  const rows = [
    { ...PAIR_TEXTS, ...annotated(spans ?? []) },
    { premise: "天氣很好", hypothesis: "今天下雨", ...annotated([]) },
  ];
  return {
    name: "pairs.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(rows)),
  };
}
