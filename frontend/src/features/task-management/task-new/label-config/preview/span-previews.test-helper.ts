/** What the span previews' tests share: the controls' own helpers and an item pair's record. */
import { previewRecord } from "../label-config.test-helper";

export * from "@/components/answer-controls/answer-controls.test-helper";

/** An item pair: `premise` is 王小明睡著了 and `hypothesis` 小明今天住在台北. */
export const PAIR_RECORD = previewRecord(
  { premise: "王小明睡著了", hypothesis: "小明今天住在台北" },
  { premise: "input", hypothesis: "input" },
);
