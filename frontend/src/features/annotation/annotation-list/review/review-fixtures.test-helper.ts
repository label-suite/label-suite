/**
 * MSW fixtures for a reviewer's list (reviewer-list-rows api-contract.md),
 * built with the generated types. Every name and answer is made up and marked
 * `CANARY-` where it is more than a word of the spec; nothing here is a
 * standard answer, a split or test set data (Hard Rule 6).
 */
import { HttpResponse } from "msw";

import type {
  ReviewAnnotatorData,
  ReviewListContentData,
  ReviewListItemData,
  ReviewListItemDataResponse,
  ReviewListResultData,
  ReviewListStatisticsData,
  ReviewListUnitData,
  ReviewQuickEntryDataResponse,
  ReviewSummaryAgreementData,
  ReviewSummaryData,
  ReviewSummaryDataResponse,
  ReviewUnitPageDataResponse,
  UnsubmittedItemData,
  UnsubmittedItemPageDataResponse,
} from "@/api/generated/label-suite.schemas";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";

import {
  ENVELOPE,
  counting,
  pageOf,
  taskData,
  type Counting,
  type PageShape,
} from "../annotation-fixtures.test-helper";

const BASE = `${TEST_API_BASE_URL}/api/v1/tasks/:taskId/acting-roles/:actingRole`;

/** GET of one page of the reviewer's list. */
export const UNITS_URL = `${BASE}/review-units`;

/** GET of what one item's rows leave out. */
export const REVIEW_ITEM_URL = `${BASE}/review-items/:datasetItemId`;

/** GET of the summary of a task's reviews. */
export const SUMMARY_URL = `${BASE}/review-summary`;

/** GET of the items nobody has submitted yet. */
export const UNSUBMITTED_URL = `${BASE}/unsubmitted-items`;

/** GET of the unit 「快速審核」 opens. */
export const NEXT_UNIT_URL = `${BASE}/next-review-unit`;

/** The task as a reviewer sees it: no numbers and nothing to go on with. */
export const REVIEWER_TASK = taskData({
  actingRole: "reviewer",
  itemCount: null,
  workStats: null,
  resumeDatasetItemId: null,
});

/** An item's id made from a number. */
export function itemId(n: number): string {
  return `d0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

/** An annotator; the id is made from the name. */
export function annotator(name: string | null, code: string | null = null): ReviewAnnotatorData {
  return { annotatorId: `membership-of-${name ?? "nobody"}${code ?? ""}`, name, code };
}

/** One answer of one output type; a single label by default. */
export function result(overrides: Partial<ReviewListResultData> = {}): ReviewListResultData {
  return {
    outputType: "single_label",
    lines: [["正面"]],
    bypassed: false,
    tone: null,
    ...overrides,
  };
}

/** The statistics of one output type; two labels by default. */
export function statistics(
  overrides: Partial<ReviewListStatisticsData> = {},
): ReviewListStatisticsData {
  return {
    outputType: "single_label",
    presentation: "labels",
    counts: [
      { name: "正面", count: 2 },
      { name: "負面", count: 1 },
    ],
    hasMore: false,
    dimensions: [],
    ...overrides,
  };
}

/** What the reviewer may see of the answers. */
export function content(overrides: Partial<ReviewListContentData> = {}): ReviewListContentData {
  return {
    answersDeferred: false,
    results: [result()],
    statistics: [statistics()],
    totalTime: { state: "measured", leadTimeMs: 45_000 },
    ...overrides,
  };
}

type Answer = Parameters<typeof counting>[1];

let units = 0;

/** One row of the reviewer's list. */
export function unit(overrides: Partial<ReviewListUnitData> = {}): ReviewListUnitData {
  units += 1;
  return {
    unitId: `e0000000-0000-4000-8000-${String(units).padStart(12, "0")}`,
    datasetItemId: itemId(1),
    sampleId: "absa-001",
    summary: "CANARY-摘要一",
    annotator: annotator("王小明"),
    state: "pending",
    action: "edit",
    submittedAt: "2026-12-22T02:00:00.000Z",
    lastAction: "submitted",
    lastActivityAt: "2026-12-22T02:00:00.000Z",
    review: content(),
    ...overrides,
  };
}

/** The run a page is of unless a test says otherwise. */
export const RUN_ID = "b8a4f3d2-6c17-4e95-8f20-3d7e1c5a9b46";

/** The run of another round. */
export const OTHER_RUN_ID = "c9b5a4e3-7d28-4fa6-9031-4e8f2d6b0c57";

/** How far a task's reviews are: one unit waits, one is in dispute and two are settled. */
export function reviewSummary(overrides: Partial<ReviewSummaryData> = {}): ReviewSummaryData {
  return {
    runType: "dry_run",
    cycleNo: 1,
    roundNo: 2,
    runId: RUN_ID,
    itemCount: 100,
    unitCount: 4,
    pendingCount: 1,
    disputedCount: 1,
    coverageRate: 75,
    isCompleted: false,
    unsubmittedItemCount: 0,
    agreement: null,
    ...overrides,
  };
}

/** A summary's agreement of one value. */
export function agreementOf(value: number): ReviewSummaryAgreementData {
  return { kind: "value", value, metCount: null, thresholdCount: null };
}

/** A success envelope for a summary. */
export function reviewSummaryBody(
  overrides: Partial<ReviewSummaryData> = {},
): ReviewSummaryDataResponse {
  return { ...ENVELOPE, data: reviewSummary(overrides) };
}

/** Answers GET of the summary with `answer(request, n, params)`. */
export function reviewSummaryHandler(answer: Answer): Counting {
  return counting(SUMMARY_URL, answer);
}

/** Answers GET of the summary with one fixed answer, of the stage it was asked for. */
export function reviewSummaryDataHandler(overrides: Partial<ReviewSummaryData> = {}): Counting {
  return reviewSummaryHandler((request) =>
    HttpResponse.json(
      reviewSummaryBody(
        new URL(request.url).searchParams.get("runType") === "official_run"
          ? { runType: "official_run", cycleNo: null, roundNo: null, ...overrides }
          : overrides,
      ),
    ),
  );
}

/** The `n`th item nobody has submitted yet, called `S-n`. */
export function unsubmittedItem(n: number): UnsubmittedItemData {
  return { datasetItemId: itemId(n), sampleId: `S-${String(n)}` };
}

/** A success envelope for one page of the items nobody has submitted yet. */
export function unsubmittedBody({
  runId = RUN_ID,
  ...shape
}: PageShape<UnsubmittedItemData> & {
  runId?: string | null;
}): UnsubmittedItemPageDataResponse {
  return { ...ENVELOPE, data: { ...pageOf(shape), runId } };
}

/** The page a request asks for out of `total` items, of the run `runId`. */
export function unsubmittedPage(request: Request, total: number, runId = RUN_ID): Response {
  const query = new URL(request.url).searchParams;
  const limit = Number(query.get("limit"));
  const offset = Number(query.get("offset"));
  const items = Array.from({ length: Math.max(0, Math.min(limit, total - offset)) }, (_, index) =>
    unsubmittedItem(offset + index + 1),
  );
  return HttpResponse.json(unsubmittedBody({ items, total, limit, offset, runId }));
}

/** Answers GET of the items nobody has submitted yet with `answer(request, n, params)`. */
export function unsubmittedHandler(answer: Answer): Counting {
  return counting(UNSUBMITTED_URL, answer);
}

/** The reviewer's own membership of the task. */
export const REVIEWER_ID = "7c9b1f0e-4a52-4d3b-9f61-2e8d5a7c0b14";

/** A success envelope for 「快速審核」: the unit of item `n`, or none. */
export function nextUnitBody(n: number | null, hasBlocked = false): ReviewQuickEntryDataResponse {
  const next =
    n === null
      ? null
      : { unitId: `unit-${String(n)}`, datasetItemId: itemId(n), annotatorId: "a-7" };
  const count = next === null ? 0 : 1;
  return {
    ...ENVELOPE,
    data: { reviewerId: REVIEWER_ID, actionable: { count, hasBlocked, next } },
  };
}

/** Answers GET of the unit 「快速審核」 opens with `answer(request, n, params)`. */
export function nextUnitHandler(answer: Answer): Counting {
  return counting(NEXT_UNIT_URL, answer);
}

/** A success envelope for one page; `unitCount` is the total when left out. */
export function unitsBody({
  unitCount,
  runId = RUN_ID,
  ...shape
}: PageShape<ReviewListUnitData> & {
  unitCount?: number;
  runId?: string | null;
}): ReviewUnitPageDataResponse {
  const page = pageOf(shape);
  return { ...ENVELOPE, data: { ...page, unitCount: unitCount ?? page.total, runId } };
}

/** Answers GET of the reviewer's list with `answer(request, n, params)`. */
export function unitsHandler(answer: Answer): Counting {
  return counting(UNITS_URL, answer);
}

/** Answers GET of the reviewer's list with one fixed page. */
export function unitsPageHandler(shape: Parameters<typeof unitsBody>[0]): Counting {
  return unitsHandler(() => HttpResponse.json(unitsBody(shape)));
}

/** A success envelope for what one item's rows leave out. */
export function reviewItemBody(data: ReviewListItemData): ReviewListItemDataResponse {
  return { ...ENVELOPE, data };
}

/** Answers GET of one item with `answer(request, n, params)`. */
export function reviewItemHandler(answer: Answer): Counting {
  return counting(REVIEW_ITEM_URL, answer);
}
