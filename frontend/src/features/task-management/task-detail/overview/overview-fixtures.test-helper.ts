/**
 * Test helper for the overview: `getTaskOverview` and `createTaskPublication`
 * bodies built with the generated types and only the fields openapi.json
 * declares, and MSW handlers that answer in turn. Numbers follow the
 * api-contract examples; no item, answer or test-set data (Hard Rule 6). Only
 * tests import it.
 */
import { http, HttpResponse, type HttpHandler } from "msw";

import type {
  ErrorDetail,
  ErrorResponse,
  TaskCycleClosureData,
  TaskCycleClosureDataResponse,
  TaskIaaRetryData,
  TaskIaaRetryDataResponse,
  TaskOutputAgreementData,
  TaskOverviewData,
  TaskOverviewDataResponse,
  TaskPublicationConditionData,
  TaskPublicationConditionDataKey,
  TaskPublicationData,
  TaskPublicationDataResponse,
  TaskPublicationOptionData,
  TaskProgressConditionData,
  TaskProgressConditionDataKey,
  TaskRoundAgreementData,
  TaskRunCycleData,
  TaskRunProgressData,
  TaskTrialRoundData,
} from "@/api/generated/label-suite.schemas";

import { i18n } from "@/lib/i18n";

import { TASK_ID, taskUrl } from "../task-detail-fixtures.test-helper";
import type { Translate } from "./condition-rows";

/** The page's translate function in Traditional Chinese. */
export const zhText: Translate = (key, options) =>
  i18n.t(key, { ...options, ns: "taskDetail", lng: "zh-TW" });

/** The same in English. */
export const enText: Translate = (key, options) =>
  i18n.t(key, { ...options, ns: "taskDetail", lng: "en" });

/** One output type's agreement, computed and at its target of 0.8 by default. */
export function outputData(
  overrides: Partial<TaskOutputAgreementData> = {},
): TaskOutputAgreementData {
  return {
    outputType: "sample_type_1",
    name: "單一標籤",
    status: "computed",
    value: 0.81,
    std: null,
    threshold: 0.8,
    met: true,
    ...overrides,
  };
}

/** The four kinds of outcome an output type can have, by what happened to it. */
export const OUTPUTS = {
  passed: outputData({ value: 0.84 }),
  below: outputData({
    outputType: "sample_type_2",
    name: "實體辨識",
    value: 0.71,
    met: false,
  }),
  uncomputable: outputData({
    outputType: "sample_type_3",
    name: "關係識別",
    status: "uncomputable",
    value: null,
    met: null,
  }),
  noTarget: outputData({
    outputType: "sample_type_4",
    name: "序列標註",
    value: 0.66,
    threshold: null,
    met: null,
  }),
  notMeasured: outputData({
    outputType: "sample_type_5",
    name: "自由文字",
    status: "not_measured",
    value: null,
    threshold: null,
    met: null,
  }),
} as const;

/** A computed round's agreement over `outputs`, its result as the backend decides it. */
export function agreementData(...outputs: TaskOutputAgreementData[]): TaskRoundAgreementData {
  const withTarget = outputs.filter((each) => each.threshold !== null);
  const metCount = outputs.filter((each) => each.met === true).length;
  const failed = outputs.some((each) => each.met === false);
  const passed = withTarget.length > 0 && metCount === withTarget.length;
  return {
    result: failed ? "failed" : passed ? "passed" : "undetermined",
    metCount,
    thresholdCount: withTarget.length,
    outputs,
  };
}

/** A finished round whose IAA is `outputs`. */
export function computedRound(
  outputs: TaskOutputAgreementData[],
  overrides: Partial<TaskTrialRoundData> = {},
): TaskTrialRoundData {
  const any = outputs.some((each) => each.value !== null);
  return roundData({
    iaaStatus: any ? "computed" : "uncomputable",
    agreement: agreementData(...outputs),
    ...overrides,
  });
}

/** What a round of each IAA status carries: only a finished computation has an agreement. */
function agreementOf(iaaStatus: TaskTrialRoundData["iaaStatus"]): TaskRoundAgreementData | null {
  if (iaaStatus === "uncomputable") return agreementData(OUTPUTS.uncomputable);
  return iaaStatus === "computed" ? agreementData(outputData()) : null;
}

/** One round, the first cycle's finished R1 of 20 items by default. */
export function roundData(overrides: Partial<TaskTrialRoundData> = {}): TaskTrialRoundData {
  const { iaaStatus = "uncomputable" } = overrides;
  return {
    cycleNo: 1,
    roundNo: 1,
    itemCount: 20,
    annotatorsPerItem: 3,
    completedAt: "2026-12-20T08:00:00.000Z",
    iaaStatus,
    agreement: agreementOf(iaaStatus),
    ...overrides,
  };
}

/** One cycle, the first and still open by default. */
export function cycleData(overrides: Partial<TaskRunCycleData> = {}): TaskRunCycleData {
  return { cycleNo: 1, closedAt: null, closeReason: null, rejectionReason: null, ...overrides };
}

/** The first cycle, sent back to draft for `rejectionReason`. */
export function sentBackCycle(
  rejectionReason: string,
  overrides: Partial<TaskRunCycleData> = {},
): TaskRunCycleData {
  return cycleData({
    closedAt: "2026-12-23T02:10:00.000Z",
    closeReason: "returned_to_draft",
    rejectionReason,
    ...overrides,
  });
}

/** Overrides of one condition: whether it holds and its two numbers. */
export type ConditionChange = Partial<Omit<TaskPublicationConditionData, "key">>;

/** Changes to a publication's conditions, by key; one it does not have yet is added. */
export type ConditionChanges = Partial<Record<TaskPublicationConditionDataKey, ConditionChange>>;

function conditions(
  base: readonly TaskPublicationConditionData[],
  changes: ConditionChanges,
): TaskPublicationConditionData[] {
  const changed = base.map((each) => ({ ...each, ...changes[each.key] }));
  const known = new Set(base.map((each) => each.key));
  const added = (Object.entries(changes) as [TaskPublicationConditionDataKey, ConditionChange][])
    .filter(([key]) => !known.has(key))
    .map(([key, change]) => ({ key, met: true, required: null, actual: null, ...change }));
  return [...changed, ...added];
}

const PEOPLE: readonly TaskPublicationConditionData[] = [
  { key: "annotators", met: true, required: 3, actual: 4 },
  { key: "reviewers", met: true, required: 1, actual: 2 },
  { key: "nonArbiterReviewers", met: true, required: 1, actual: 1 },
];

function option(
  base: Omit<TaskPublicationOptionData, "canPublish">,
  overrides: Partial<TaskPublicationOptionData>,
): TaskPublicationOptionData {
  return { ...base, canPublish: base.conditions.every((each) => each.met), ...overrides };
}

/** A draft's one publication: R1 of 20 items out of 100, every condition met. */
export function draftOption(
  changes: ConditionChanges = {},
  overrides: Partial<TaskPublicationOptionData> = {},
): TaskPublicationOptionData {
  return option(
    {
      kind: "dry_run",
      itemCount: 20,
      revisionNotesRequired: false,
      arbiterMissing: false,
      unselectedReviewerCount: 0,
      singleAnnotator: false,
      conditions: conditions(
        [...PEOPLE, { key: "officialPoolAfterSampling", met: true, required: 20, actual: 99 }],
        changes,
      ),
    },
    overrides,
  );
}

/** The next round while waiting for the IAA confirmation: 20 of the 80 items left. */
export function nextRoundOption(
  changes: ConditionChanges = {},
  overrides: Partial<TaskPublicationOptionData> = {},
): TaskPublicationOptionData {
  return option(
    {
      kind: "dry_run",
      itemCount: 20,
      revisionNotesRequired: true,
      arbiterMissing: false,
      unselectedReviewerCount: 0,
      singleAnnotator: false,
      conditions: conditions(
        [
          ...PEOPLE,
          { key: "officialPoolAfterSampling", met: true, required: 20, actual: 79 },
          { key: "iaaComputed", met: true, required: null, actual: null },
        ],
        changes,
      ),
    },
    overrides,
  );
}

/** The official run while waiting for the IAA confirmation: the 80 items left. */
export function officialOption(
  changes: ConditionChanges = {},
  overrides: Partial<TaskPublicationOptionData> = {},
): TaskPublicationOptionData {
  return option(
    {
      kind: "official_run",
      itemCount: 80,
      revisionNotesRequired: false,
      arbiterMissing: false,
      unselectedReviewerCount: 0,
      singleAnnotator: false,
      conditions: conditions(
        [
          ...PEOPLE,
          { key: "officialPool", met: true, required: 1, actual: 80 },
          { key: "iaaComputed", met: true, required: null, actual: null },
        ],
        changes,
      ),
    },
    overrides,
  );
}

/** A leader's draft over a dataset of 100 items, every condition met. */
export function draftOverview(overrides: Partial<TaskOverviewData> = {}): TaskOverviewData {
  return {
    status: "draft",
    currentCycleNo: null,
    currentRoundNo: null,
    nextRoundNo: 1,
    totalItemCount: 100,
    usedTrialItemCount: null,
    officialPoolItemCount: null,
    cycles: [],
    rounds: [],
    progress: null,
    publications: [draftOption()],
    ...overrides,
  };
}

/** A leader's task waiting for the IAA confirmation after an R1 of 20 of 100 items. */
export function waitingOverview(overrides: Partial<TaskOverviewData> = {}): TaskOverviewData {
  return {
    status: "waiting_iaa_confirmation",
    currentCycleNo: 1,
    currentRoundNo: 1,
    nextRoundNo: 2,
    totalItemCount: 100,
    usedTrialItemCount: 20,
    officialPoolItemCount: 80,
    cycles: [cycleData()],
    rounds: [roundData()],
    progress: null,
    publications: [officialOption(), nextRoundOption()],
    ...overrides,
  };
}

/** How many of each condition are left; null when nobody can say, which is never met. */
export type ConditionsLeft = Partial<Record<TaskProgressConditionDataKey, number | null>>;

const TRIAL_KEYS: readonly TaskProgressConditionDataKey[] = [
  "assignedWork",
  "submittedWork",
  "reviewsFinalized",
  "disputesResolved",
  "exceptionsResolved",
];

function progressOf(conditions: TaskProgressConditionData[]): TaskRunProgressData {
  return { canComplete: conditions.every((each) => each.met), conditions };
}

function countsLeft(
  keys: readonly TaskProgressConditionDataKey[],
  left: ConditionsLeft,
): TaskProgressConditionData[] {
  return keys.map((key) => {
    const { [key]: actual = 0 } = left;
    return { key, met: actual === 0, actual };
  });
}

/** What a trial round still needs; everything not in `left` is done. */
export function trialProgress(left: ConditionsLeft = {}): TaskRunProgressData {
  return progressOf(countsLeft(TRIAL_KEYS, left));
}

/** What an official run still needs; everything not in `left` is done. */
export function officialProgress(
  left: ConditionsLeft = {},
  qualityReady = true,
): TaskRunProgressData {
  return progressOf([
    ...countsLeft(TRIAL_KEYS.slice(1), left),
    { key: "qualityReady", met: qualityReady, actual: null },
  ]);
}

/** A task in its first trial round, nothing submitted yet: 60 pieces of work are out. */
export function runningOverview(overrides: Partial<TaskOverviewData> = {}): TaskOverviewData {
  return waitingOverview({
    status: "dry_run_in_progress",
    rounds: [roundData({ completedAt: null, iaaStatus: null })],
    progress: trialProgress({ submittedWork: 60, reviewsFinalized: null, disputesResolved: null }),
    publications: [],
    ...overrides,
  });
}

/** A leader's official run over the 80 items left, everything done unless overridden. */
export function officialOverview(overrides: Partial<TaskOverviewData> = {}): TaskOverviewData {
  return waitingOverview({
    status: "official_run_in_progress",
    nextRoundNo: null,
    progress: officialProgress(),
    publications: [],
    ...overrides,
  });
}

/** A task that has no round and no dataset, whatever its status. */
export function emptyOverview(status: TaskOverviewData["status"]): TaskOverviewData {
  const ended = status === "official_run_in_progress" || status === "completed";
  return draftOverview({
    status,
    nextRoundNo: ended ? null : 1,
    totalItemCount: null,
    publications: [],
  });
}

const ENVELOPE = {
  success: true,
  code: "OK",
  message: "Success",
  timestamp: "2026-12-22T03:20:00.010Z",
  traceId: "0b1c4f64-7a3e-4a61-9a58-3d3b52f0c8a1",
} as const;

/** The trace id of every {@link overviewError}. */
export const ERROR_TRACE_ID = "5a1e2b3c-4d5e-4f60-8a71-9b8c7d6e5f40";

/** An error envelope; its message is a canary, since the screen never shows it. */
export function overviewError(
  status: number,
  code: string,
  errors: ErrorDetail[] | null = null,
): Response {
  const body: ErrorResponse = {
    success: false,
    code,
    message: `CANARY-${code}`,
    data: null,
    timestamp: "2026-12-22T03:20:05.000Z",
    traceId: ERROR_TRACE_ID,
    errors,
  };
  return HttpResponse.json(body, { status });
}

/** One of a refused publication's items. */
export function refusal(code: string, field = ""): ErrorDetail {
  return { location: "body", field, code, message: `CANARY-${code}` };
}

/** One answer of an endpoint: its data, or a whole response. */
type Answer<T> = T | Response;

/** Takes each request's answer in turn; the last one repeats. */
function inTurn<T>(answers: readonly Answer<T>[], wrap: (data: T) => Response): () => Response {
  let count = 0;
  return () => {
    const answer = answers[Math.min(count, answers.length - 1)];
    count += 1;
    if (answer === undefined) return overviewError(500, "INTERNAL_ERROR");
    return answer instanceof Response ? answer.clone() : wrap(answer);
  };
}

/** The `200` answer of `getTaskOverview`. */
export function overviewResponse(data: TaskOverviewData): Response {
  return HttpResponse.json({ ...ENVELOPE, data } satisfies TaskOverviewDataResponse);
}

/** A `getTaskOverview` handler that answers in turn and counts its requests. */
export function overviewHandler(...answers: Answer<TaskOverviewData>[]): {
  handler: HttpHandler;
  requests: () => number;
} {
  const next = inTurn(answers.length === 0 ? [draftOverview()] : answers, overviewResponse);
  let count = 0;
  const handler = http.get(`${taskUrl(TASK_ID)}/task-overview`, () => {
    count += 1;
    return next();
  });
  return { handler, requests: () => count };
}

/** A published R1. */
export function publicationData(overrides: Partial<TaskPublicationData> = {}): TaskPublicationData {
  return {
    kind: "dry_run",
    cycleNo: 1,
    roundNo: 1,
    itemCount: 20,
    annotatorsPerItem: 3,
    publishedAt: "2026-12-22T03:20:00.010Z",
    ...overrides,
  };
}

/** One request a {@link publicationHandler} got. */
export interface SentPublication {
  /** Its `Idempotency-Key`. */
  key: string | null;
  /** Its body. */
  body: unknown;
}

/** A `createTaskPublication` handler that answers in turn and keeps its requests. */
export function publicationHandler(...answers: Answer<TaskPublicationData>[]): {
  handler: HttpHandler;
  sent: () => readonly SentPublication[];
} {
  const next = inTurn(answers.length === 0 ? [publicationData()] : answers, (data) =>
    HttpResponse.json({ ...ENVELOPE, data } satisfies TaskPublicationDataResponse, { status: 201 }),
  );
  const sent: SentPublication[] = [];
  const handler = http.post(`${taskUrl(TASK_ID)}/task-publications`, async ({ request }) => {
    sent.push({ key: request.headers.get("Idempotency-Key"), body: await request.json() });
    return next();
  });
  return { handler, sent: () => sent };
}

/** A task sent back to draft from its first cycle. */
export function closureData(overrides: Partial<TaskCycleClosureData> = {}): TaskCycleClosureData {
  return {
    kind: "returned_to_draft",
    cycleNo: 1,
    status: "draft",
    closedAt: "2026-12-23T02:10:00.000Z",
    ...overrides,
  };
}

/** A retry of R1 that was queued. */
export function retryData(overrides: Partial<TaskIaaRetryData> = {}): TaskIaaRetryData {
  return { cycleNo: 1, roundNo: 1, queued: true, ...overrides };
}

/** A handler of a `POST` under the task that answers in turn and keeps the bodies it got. */
function postHandler<T>(
  path: string,
  answers: readonly Answer<T>[],
  wrap: (data: T) => Response,
): { handler: HttpHandler; sent: () => readonly unknown[] } {
  const next = inTurn(answers, wrap);
  const sent: unknown[] = [];
  const handler = http.post(`${taskUrl(TASK_ID)}/${path}`, async ({ request }) => {
    sent.push(await request.json());
    return next();
  });
  return { handler, sent: () => sent };
}

/** A `createTaskCycleClosure` handler. */
export function closureHandler(...answers: Answer<TaskCycleClosureData>[]) {
  return postHandler("task-cycle-closures", answers, (data) =>
    HttpResponse.json({ ...ENVELOPE, data } satisfies TaskCycleClosureDataResponse, {
      status: 201,
    }),
  );
}

/** A `createTaskIaaRetry` handler. */
export function retryHandler(...answers: Answer<TaskIaaRetryData>[]) {
  return postHandler("task-iaa-retries", answers, (data) =>
    HttpResponse.json({ ...ENVELOPE, data } satisfies TaskIaaRetryDataResponse, { status: 201 }),
  );
}
