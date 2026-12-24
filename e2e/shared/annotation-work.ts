/**
 * Work of an annotator that is really saved and submitted, for the journeys
 * that only need some of her items to be done (annotation-submission task
 * 9.2). It takes the place of `submitWork`, which writes made-up records into
 * the database, wherever the time of a submission does not matter.
 */
import type { Page } from "@playwright/test";

import type { AnnotationOutputData } from "../../frontend/src/api/generated/label-suite.schemas.ts";

import type { Context } from "./annotation-list-page.ts";
import { saveDraft, submitAnswer } from "./annotation-submission.ts";
import { readOwnItems } from "./annotation-workspace-page.ts";

/** The labels of the task `readableTask` and `publishedTask` make, and the name of its one block. */
export const LABELS = { first: "退款", second: "物流", block: "單一標籤" } as const;

/** An answer to that task: a label, or 「無法判定」 for a reason. */
export function labelAnswer(label: string = LABELS.first, reason = ""): AnnotationOutputData[] {
  const bypassed = reason !== "";
  return [
    {
      outputType: "single_label",
      value: bypassed ? null : { paths: [[label]] },
      bypassed,
      bypassReason: reason,
    },
  ];
}

/** Which of her items {@link doWork} takes and how it leaves them. */
export interface Work {
  /** Only these items; the first ones she has not submitted by default. */
  items?: readonly string[];
  /** Leaves drafts; submitted by default. */
  status?: "submitted" | "draft";
  /** Every answer is 「無法判定」 with this reason, to be told from another person's. */
  mark?: string;
}

/** Saves or submits `count` items as the annotator signed in on `page`, in the list's order. */
export async function doWork(
  page: Page,
  context: Context,
  count: number,
  { items, status = "submitted", mark = "" }: Work = {},
): Promise<void> {
  const own = await readOwnItems(page, context);
  const left = own.filter(
    (item) =>
      item.status !== "submitted" && (items === undefined || items.includes(item.datasetItemId)),
  );
  if (left.length < count) throw new Error("she has not that many items left");
  const leave = status === "draft" ? saveDraft : submitAnswer;
  for (const { datasetItemId } of left.slice(0, count)) {
    await leave(page, context, datasetItemId, labelAnswer(LABELS.first, mark));
  }
}
