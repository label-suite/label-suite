/**
 * A stand-in for the platform's side of the reviewer's workspace
 * (annotation-review-unit api-contract.md): one reviewer's units of a stage,
 * which a test may change while the page is open. Bodies are built with the
 * generated types, so a renamed field fails type checking. It only drives the
 * screen; who may read and save what is proved by the backend's own tests
 * (testing-agent-rules T1). Every text is marked `CANARY-`, and nothing here is
 * a ground truth, a split or test set data (Hard Rule 6).
 */
import { http, HttpResponse, type HttpHandler } from "msw";

import type {
  AnnotationWorkspaceOutputTypeData,
  AnswerMarkData,
  ArbitrationData,
  ItemFieldData,
  ItemRulingRequest,
  ReviewAnnotatorData,
  ReviewArbitrationRequest,
  ReviewCurrentUnitData,
  ReviewDecisionRequest,
  ReviewDraftRequest,
  ReviewDraftSavedDataResponse,
  ReviewFinalCardData,
  ReviewGuidelineGroupData,
  ReviewSubmissionDataResponse,
  ReviewSubmissionRequest,
  ReviewWorkspaceDataResponse,
  ReviewWorkspaceUnitContentData,
  ReviewWorkspaceUnitContentDataResponse,
  ReviewWorkspaceUnitData,
  ReviewWorkspaceUnitDataPageResponse,
  ReviewedOutputData,
  RulingData,
} from "@/api/generated/label-suite.schemas";
import { sameValue } from "@/lib/same-value";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";

import { TASK_ID, errorResponse } from "../../annotation-list/annotation-fixtures.test-helper";
import { SINGLE, input } from "../answering/answering-fixtures.test-helper";
import { refusal } from "../workspace-fixtures.test-helper";
import { markOf, unitIdOf } from "./review-unit-data.test-helper";

export { TASK_ID, unitIdOf };

const BASE = `${TEST_API_BASE_URL}/api/v1/tasks/:taskId/acting-roles/:actingRole`;

const ENVELOPE = {
  success: true,
  code: "OK",
  message: "Success",
  timestamp: "2026-12-28T08:00:00.000Z",
  traceId: "6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d",
} as const;

/** The platform id of the n-th item. */
export function itemIdOf(n: number): string {
  return `d0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

/** The membership of the n-th annotator. */
export function annotatorIdOf(n: number): string {
  return `b0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

/** Which of the reads, the save, or the sending of a review or of a ruling. */
export type ReviewPart = "frame" | "queue" | "unit" | "file" | "draft" | "review" | "ruling";

/** A request the stand-in was sent. */
export interface ReviewAsked {
  part: ReviewPart;
  /** The unit, the item of the frame's address, or `group/index` of a file. */
  id: string | null;
  /** Path and query. */
  url: string;
  /** The rows skipped, for the left column. */
  offset: number;
  /** What a save sent. */
  sent: ReviewDraftRequest | null;
  /** The review that was sent. */
  review: ReviewSubmissionRequest | null;
  /** The ruling that was sent. */
  ruling: ReviewArbitrationRequest | null;
}

/** How a request is refused or fails. */
export type ReviewTrouble =
  | "notFound"
  | "denied"
  | "broken"
  | "invalid"
  | "signedOut"
  | "offline"
  | "tooLarge"
  | "REVIEW_OWN_ITEM_PENDING"
  | "REVIEW_UNIT_NOT_REVIEWABLE"
  | "REVIEW_DRAFT_CONFLICT"
  | "REVIEW_ANSWER_CHANGED"
  | "REVIEW_SUBMISSION_CONFLICT"
  | "ARBITRATION_NOT_ALLOWED"
  | "ARBITRATION_ALREADY_RULED"
  | "ARBITRATION_REVIEW_CHANGED"
  | "ARBITRATION_CONFLICT";

function troubleResponse(trouble: ReviewTrouble): Response {
  switch (trouble) {
    case "notFound":
      return errorResponse("NOT_FOUND", 404);
    case "denied":
      return errorResponse("PERMISSION_DENIED", 403);
    case "broken":
      return errorResponse("INTERNAL_ERROR", 500);
    case "invalid":
      return refusal("VALIDATION_FAILED", 422);
    case "signedOut":
      return errorResponse("AUTH_REQUIRED", 401);
    case "offline":
      return HttpResponse.error();
    case "tooLarge":
      return refusal("ANNOTATION_REQUEST_TOO_LARGE", 413);
    default:
      return refusal(trouble, 409);
  }
}

/** One unit; its number is that of its id. */
export interface FixtureUnit {
  n: number;
  /** The number of its item. */
  item: number;
  annotator: ReviewAnnotatorData;
  state: ReviewWorkspaceUnitData["state"];
  branch: ReviewWorkspaceUnitContentData["branch"];
  /** It is in his left column. */
  isListed: boolean;
  /** What the annotator submitted, without the marks. */
  outputs: Omit<ReviewedOutputData, "answerMark">[];
  /** The saved decisions and how often they were saved. */
  draft: { version: number; decisions: ReviewDecisionRequest[] } | null;
  /** What he sent last, and how often; a finalized one is not given back. */
  review: { version: number; outputs: ReviewSubmissionRequest["outputs"] } | null;
  /** What the card of a finalized one says was in dispute. */
  conflicts: ReviewFinalCardData["conflicts"];
  /** What is in dispute, for who can rule on it, and how often the review of it was sent. */
  dispute: { version: number; data: ArbitrationData } | null;
  /** What somebody ruled. */
  ruled: readonly ItemRulingRequest[] | null;
  /** What the final card says more. */
  final: Partial<ReviewFinalCardData>;
}

/** The stand-in: change it at any time, and the next request is answered accordingly. */
export interface ReviewBackend {
  units: FixtureUnit[];
  /** The numbers of the items he still has to annotate himself. */
  owed: Set<number>;
  taskName: string;
  roundNo: number | null;
  submittedCount: number;
  /** An address that names an item without any submission: what the frame says of it. */
  empty: ReviewCurrentUnitData | null;
  outputTypes: AnnotationWorkspaceOutputTypeData[];
  itemNames: string[];
  guidelineId: string;
  guidelineGroups: ReviewGuidelineGroupData[];
  sampleId: (item: number) => string;
  fields: (item: number) => ItemFieldData[];
  entities: AnswerMarkData[];
  /** The left column's total, when it is to disagree with the frame. */
  total: number | null;
  /** Every request is refused or fails like this. */
  access: ReviewTrouble | null;
  /** One kind of request, or one unit by its id. */
  trouble: Map<string, ReviewTrouble>;
  /** Saves are stored, but their answers are lost on the way. */
  losesAnswers: boolean;
  /** Reviews are stored, but their answers are lost on the way. */
  losesReviews: boolean;
  /** Rulings are stored, but their answers are lost on the way. */
  losesRulings: boolean;
  /** What the platform finds wrong with a review, or a ruling, that the browser had not seen. */
  invalid: { field: string; code: string }[] | null;
  /** Every request so far. */
  asked: ReviewAsked[];
  count: (part: ReviewPart, id?: string) => number;
  /** What the saves sent, in order. */
  saves: (n?: number) => ReviewDraftRequest[];
  /** The reviews that were sent, in order. */
  reviews: (n?: number) => ReviewSubmissionRequest[];
  /** The rulings that were sent, in order. */
  rulings: (n?: number) => ReviewArbitrationRequest[];
  /** Puts a unit in dispute, and he can rule on it; once more, the reviewer has changed his review. */
  dispute: (n: number, data: ArbitrationData) => void;
  /** Another arbiter rules on the unit, one choice for each item. */
  ruleElsewhere: (n: number, choices: ItemRulingRequest["choice"][]) => void;
  unit: (n: number) => FixtureUnit;
  /** Sends a review of a unit, as another window of his would. */
  reviewElsewhere: (
    n: number,
    outputs: Pick<ReviewSubmissionRequest["outputs"][number], "decision">[],
  ) => void;
  /** The annotator changes one output type and submits again. */
  answerAnew: (n: number, outputType: string, value: ReviewedOutputData["value"]) => void;
  /** Another window of his saves these decisions. */
  saveElsewhere: (
    n: number,
    decisions: Pick<ReviewDecisionRequest, "outputType" | "decision">[],
  ) => void;
  /** Holds back the answers to the matching requests until the function it returns is called. */
  hold: (matches: (asked: ReviewAsked) => boolean) => () => void;
  handlers: HttpHandler[];
}

function withMark(output: FixtureUnit["outputs"][number]): ReviewedOutputData {
  const { outputType, value, bypassed, bypassReason } = output;
  return {
    ...output,
    answerMark: markOf(JSON.stringify([bypassed, bypassReason, value, outputType])),
  };
}

/** The mark of what the annotator submitted for an output type. */
export function markNow(unit: FixtureUnit, outputType: string): string {
  const output = unit.outputs.find((each) => each.outputType === outputType);
  if (output === undefined) throw new Error(`no output ${outputType}`);
  return withMark(output).answerMark ?? "";
}

/** `items` items with `per` annotators each; every unit is his to review. */
export function reviewBackend(items: number, per = 1): ReviewBackend {
  const gates: { matches: (asked: ReviewAsked) => boolean; open: Promise<void> }[] = [];
  const revisionOf = ({ n, draft }: FixtureUnit) =>
    draft === null ? "none" : `draft-${String(n)}:${String(draft.version)}`;
  const listed = () => backend.units.filter(({ isListed }) => isListed);
  const byId = (id: string) => backend.units.find(({ n }) => unitIdOf(n) === id);
  const positionOf = (unit: FixtureUnit) => {
    const index = listed().indexOf(unit);
    return index < 0 ? null : index + 1;
  };

  async function reply(asked: ReviewAsked, answer: () => Response): Promise<Response> {
    backend.asked.push(asked);
    const trouble =
      backend.access ?? backend.trouble.get(asked.part) ?? backend.trouble.get(asked.id ?? "");
    const response = trouble === undefined ? answer() : troubleResponse(trouble);
    for (const gate of gates) if (gate.matches(asked)) await gate.open;
    return response;
  }
  function read(
    part: ReviewPart,
    request: Request,
    id: string | null,
    answer: (asked: ReviewAsked) => Response,
    {
      sent = null,
      review = null,
      ruling = null,
    }: Partial<Pick<ReviewAsked, "sent" | "review" | "ruling">> = {},
  ): Promise<Response> {
    const url = new URL(request.url);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const path = `${url.pathname}${url.search}`;
    const asked = { part, id, offset, url: path, sent, review, ruling };
    return reply(asked, () => answer(asked));
  }

  function currentOf(unit: FixtureUnit): ReviewCurrentUnitData {
    return {
      unitId: unitIdOf(unit.n),
      branch: null,
      datasetItemId: itemIdOf(unit.item),
      sampleId: backend.sampleId(unit.item),
      annotator: unit.annotator,
      position: positionOf(unit),
    };
  }
  /** What the platform opens for an address; the refusal comes before anything is looked for. */
  function opened(itemId: string | null, annotatorId: string | null) {
    const isOwed = [...backend.owed].some((item) => itemIdOf(item) === itemId);
    if (isOwed) return "owed" as const;
    const { empty } = backend;
    if (empty !== null && empty.datasetItemId === itemId) return empty;
    const ofItem = backend.units.filter(({ item }) => itemIdOf(item) === itemId);
    const named =
      annotatorId === null
        ? ofItem.find(({ isListed }) => isListed)
        : ofItem.find(({ annotator }) => annotator.annotatorId === annotatorId);
    const first = listed().find(({ item }) => !backend.owed.has(item));
    const unit = named ?? first;
    if (unit !== undefined) return currentOf(unit);
    return listed().length > 0 ? ("owed" as const) : null;
  }

  function save(id: string, sent: ReviewDraftRequest): Response {
    const unit = byId(id);
    if (unit === undefined) return troubleResponse("notFound");
    if (backend.owed.has(unit.item)) return troubleResponse("REVIEW_OWN_ITEM_PENDING");
    if (unit.branch !== "reviewable") return troubleResponse("REVIEW_UNIT_NOT_REVIEWABLE");
    const isSame = JSON.stringify(unit.draft?.decisions) === JSON.stringify(sent.decisions);
    if (!isSame) {
      if (sent.revision !== revisionOf(unit)) return troubleResponse("REVIEW_DRAFT_CONFLICT");
      unit.draft = { version: (unit.draft?.version ?? 0) + 1, decisions: sent.decisions };
    }
    return HttpResponse.json({
      ...ENVELOPE,
      data: { revision: revisionOf(unit) },
    } satisfies ReviewDraftSavedDataResponse);
  }

  const answerRevisionOf = (unit: FixtureUnit) =>
    markOf(JSON.stringify(unit.outputs.map((each) => withMark(each).answerMark)));
  const isHis = ({ branch }: FixtureUnit) => branch === "reviewable" || branch === "arbitration";
  const isActionable = (unit: FixtureUnit) => isHis(unit) && !backend.owed.has(unit.item);
  function remaining() {
    const units = listed();
    const hasBlocked = units.some((unit) => isHis(unit) && backend.owed.has(unit.item));
    return { count: units.filter(isActionable).length, hasBlocked };
  }

  /** Stores a review; the unit is settled once nothing differs from the annotator's. */
  function store(unit: FixtureUnit, outputs: ReviewSubmissionRequest["outputs"]) {
    const isSettled = outputs.every(({ decision, value, outputType }) => {
      const own = unit.outputs.find((each) => each.outputType === outputType);
      return decision === "accept" && sameValue(value, own?.value);
    });
    if (unit.review === null) backend.submittedCount += 1;
    unit.review = { version: (unit.review?.version ?? 0) + 1, outputs };
    unit.state = isSettled ? "finalized" : "disputed";
    unit.branch = isSettled ? "finalized" : "own_dispute";
    unit.draft = null;
  }

  function submit(id: string, sent: ReviewSubmissionRequest): Response {
    const unit = byId(id);
    if (unit === undefined) return troubleResponse("notFound");
    if (backend.owed.has(unit.item)) return troubleResponse("REVIEW_OWN_ITEM_PENDING");
    if (sent.answerRevision !== answerRevisionOf(unit))
      return troubleResponse("REVIEW_ANSWER_CHANGED");
    const isSame = sameValue(unit.review?.outputs, sent.outputs);
    if (!isSame) {
      if (sent.reviewRevision !== String(unit.review?.version ?? 0))
        return troubleResponse("REVIEW_SUBMISSION_CONFLICT");
      if (unit.branch !== "reviewable" && unit.branch !== "own_dispute")
        return troubleResponse("REVIEW_UNIT_NOT_REVIEWABLE");
      if (backend.invalid !== null) return refusal("REVIEW_INVALID", 400, backend.invalid);
      store(unit, sent.outputs);
    }
    return stored(unit);
  }

  /** What a review or a ruling that stands is answered with; a dispute comes after what is pending. */
  function stored(unit: FixtureUnit): Response {
    const left = listed().filter(isActionable);
    const next = left.find(({ branch }) => branch === "reviewable") ?? left[0];
    return HttpResponse.json({
      ...ENVELOPE,
      data: {
        state: unit.state === "finalized" ? "finalized" : "disputed",
        actionable: {
          ...remaining(),
          next:
            next === undefined
              ? null
              : {
                  unitId: unitIdOf(next.n),
                  datasetItemId: itemIdOf(next.item),
                  annotatorId: next.annotator.annotatorId,
                },
        },
      },
    } satisfies ReviewSubmissionDataResponse);
  }

  /** Stores a ruling; the unit is settled unless an item is left to the project leader. */
  function storeRuling(unit: FixtureUnit, items: readonly ItemRulingRequest[]) {
    const isSettled = items.every(({ choice }) => choice !== "neither");
    unit.ruled = items;
    unit.state = isSettled ? "finalized" : "disputed";
    if (isSettled) unit.branch = "finalized";
    else if (unit.branch === "arbitration") unit.branch = "ruled";
  }

  function rule(id: string, sent: ReviewArbitrationRequest): Response {
    const unit = byId(id);
    if (unit === undefined) return troubleResponse("notFound");
    if (backend.owed.has(unit.item)) return troubleResponse("REVIEW_OWN_ITEM_PENDING");
    if (sameValue(unit.ruled, sent.items)) return stored(unit);
    if (unit.ruled !== null) return troubleResponse("ARBITRATION_ALREADY_RULED");
    if (sent.reviewRevision !== String(unit.dispute?.version ?? 0))
      return troubleResponse("ARBITRATION_REVIEW_CHANGED");
    if (unit.branch !== "arbitration") return troubleResponse("ARBITRATION_NOT_ALLOWED");
    if (backend.invalid !== null) return refusal("ARBITRATION_INVALID", 400, backend.invalid);
    storeRuling(unit, sent.items);
    return stored(unit);
  }

  /** What became of each item, as every reviewer may read it. */
  function rulingOf({ dispute, ruled, state }: FixtureUnit): RulingData | null {
    if (ruled === null || state === "finalized") return null;
    const items = (dispute?.data.items ?? []).map((item, index): RulingData["items"][number] => {
      const choice = ruled[index]?.choice ?? "neither";
      return {
        ...{ outputType: item.outputType, isWhole: item.isWhole },
        item: item.isWhole ? null : (item.annotator.value ?? item.reviewer.value),
        outcome: choice === "neither" ? "pending" : choice,
        value: choice === "neither" ? null : { ...item[choice], relationUses: [] },
        by: "arbiter",
      };
    });
    return { pendingCount: items.filter(({ outcome }) => outcome === "pending").length, items };
  }

  /** The way a settled unit went, and its card; both null for any other. */
  function settledPartOf(unit: FixtureUnit) {
    const { review, conflicts, dispute, ruled } = unit;
    if (unit.state !== "finalized") return { route: null, finalCard: null };
    const isRevised = (review?.version ?? 0) > 1 || dispute !== null;
    const choices = new Set((ruled ?? []).map(({ choice }) => choice));
    const basis = (["annotator", "reviewer"] as const).flatMap((side) =>
      choices.has(side) ? [`arbitration_${side}` as const] : [],
    );
    const finalCard: ReviewFinalCardData = {
      conflicts,
      remaining: remaining(),
      results: unit.outputs.map((output) => ({ ...output, excluded: [] })),
      basis,
      leftOut: [],
      undecidableWith: [],
      ...unit.final,
    };
    const own = isRevised ? ("revised" as const) : ("direct" as const);
    return { route: ruled === null ? own : ("arbitration" as const), finalCard };
  }

  /** What became of a unit that was ruled on, and who ruled. */
  function ruledPartOf(unit: FixtureUnit) {
    const ruling = rulingOf(unit);
    return { ruling, ruledAs: ruling === null ? null : ("arbiter" as const) };
  }

  /** What the platform says of the review that was sent. */
  function reviewedPartOf(unit: FixtureUnit) {
    const { branch, state, review, dispute, ruled } = unit;
    const isRuling = branch === "arbitration";
    const canSend = branch === "reviewable" || (branch === "own_dispute" && ruled === null);
    const version = (isRuling ? dispute?.version : review?.version) ?? 0;
    return {
      entities: canSend ? backend.entities : [],
      reviewRevision: canSend || isRuling ? String(version) : null,
      review: review === null || state === "finalized" ? null : { outputs: ownOutputs(unit) },
      ...settledPartOf(unit),
      ...ruledPartOf(unit),
      arbitration: isRuling ? (dispute?.data ?? null) : null,
    };
  }

  function contentOf(unit: FixtureUnit): ReviewWorkspaceUnitContentData {
    const isReviewable = unit.branch === "reviewable";
    const outputs = unit.outputs.map(withMark);
    const saved = unit.draft?.decisions ?? [];
    const holds = saved.filter(({ outputType, answerMark }) =>
      outputs.some((each) => each.outputType === outputType && each.answerMark === answerMark),
    );
    return {
      unitId: unitIdOf(unit.n),
      datasetItemId: itemIdOf(unit.item),
      state: unit.state,
      branch: unit.branch,
      fields: backend.fields(unit.item),
      answer: {
        revision: answerRevisionOf(unit),
        outputs: isReviewable ? outputs : outputs.map((each) => ({ ...each, answerMark: null })),
      },
      ...reviewedPartOf(unit),
      draft: isReviewable
        ? {
            revision: revisionOf(unit),
            outdatedCount: saved.length - holds.length,
            decisions: holds.map(({ outputType, decision, reason, edited }) => ({
              outputType,
              decision,
              reason,
              edited,
            })),
          }
        : null,
    };
  }

  function rowOf(unit: FixtureUnit, position: number): ReviewWorkspaceUnitData {
    return {
      unitId: unitIdOf(unit.n),
      position,
      annotator: unit.annotator,
      state: unit.state,
      blocked: backend.owed.has(unit.item),
      sample: {
        datasetItemId: itemIdOf(unit.item),
        sampleId: backend.sampleId(unit.item),
        unitCount: listed().filter(({ item }) => item === unit.item).length,
        summary: `CANARY-摘要 ${String(unit.item)}`,
        turnCount: null,
        speakerCount: null,
      },
    };
  }

  /** What he sent, as the platform gives it back: every output type was decided. */
  const ownOutputs = ({ review }: FixtureUnit) =>
    (review?.outputs ?? []).flatMap(({ decision, ...output }) =>
      decision === null ? [] : [{ ...output, decision }],
    );

  const backend: ReviewBackend = {
    units: Array.from({ length: items * per }, (_, index) => {
      const n = index + 1;
      const who = (index % per) + 1;
      return {
        n,
        item: Math.floor(index / per) + 1,
        annotator: { annotatorId: annotatorIdOf(who), name: `標記員${String(who)}`, code: null },
        state: "pending",
        branch: "reviewable",
        isListed: true,
        outputs: [
          {
            outputType: SINGLE.key,
            value: { paths: [["negative"]] },
            bypassed: false,
            bypassReason: "",
          },
        ],
        draft: null,
        review: null,
        conflicts: [],
        dispute: null,
        ruled: null,
        final: {},
      };
    }),
    owed: new Set(),
    taskName: "CANARY-任務甲",
    roundNo: 2,
    submittedCount: 0,
    empty: null,
    outputTypes: [SINGLE],
    itemNames: [],
    guidelineId: "version-1",
    guidelineGroups: [
      { group: "annotator", text: "CANARY-甲", files: [] },
      { group: "reviewer", text: "CANARY-乙", files: [] },
    ],
    sampleId: (item) => `s-${String(item)}`,
    fields: (item) => [input("text", `CANARY-題目 ${String(item)}`)],
    entities: [],
    total: null,
    access: null,
    trouble: new Map(),
    losesAnswers: false,
    losesReviews: false,
    losesRulings: false,
    invalid: null,
    asked: [],
    count: (part, id) =>
      backend.asked.filter((asked) => asked.part === part && (id === undefined || asked.id === id))
        .length,
    saves: (n) =>
      backend.asked.flatMap(({ part, id, sent }) =>
        part === "draft" && sent !== null && (n === undefined || id === unitIdOf(n)) ? [sent] : [],
      ),
    reviews: (n) =>
      backend.asked.flatMap(({ id, review }) =>
        review !== null && (n === undefined || id === unitIdOf(n)) ? [review] : [],
      ),
    rulings: (n) =>
      backend.asked.flatMap(({ id, ruling }) =>
        ruling !== null && (n === undefined || id === unitIdOf(n)) ? [ruling] : [],
      ),
    dispute: (n, data) => {
      const unit = backend.unit(n);
      unit.dispute = { version: (unit.dispute?.version ?? 0) + 1, data };
      Object.assign(unit, { state: "disputed", branch: "arbitration" });
    },
    ruleElsewhere: (n, choices) => {
      const unit = backend.unit(n);
      const items = unit.dispute?.data.items ?? [];
      storeRuling(
        unit,
        items.map(({ outputType, itemKey }, index) => ({
          ...{ outputType, itemKey, choice: choices[index] ?? "neither", reason: "" },
        })),
      );
    },
    reviewElsewhere: (n, made) => {
      const unit = backend.unit(n);
      store(
        unit,
        unit.outputs.map((output, index) => ({
          ...output,
          reason: "",
          decision: made[index]?.decision ?? "accept",
        })),
      );
    },
    unit: (n) => {
      const unit = byId(unitIdOf(n));
      if (unit === undefined) throw new Error(`no unit ${String(n)}`);
      return unit;
    },
    answerAnew: (n, outputType, value) => {
      const unit = backend.unit(n);
      unit.outputs = unit.outputs.map((each) =>
        each.outputType === outputType ? { ...each, value } : each,
      );
    },
    saveElsewhere: (n, decisions) => {
      const unit = backend.unit(n);
      unit.draft = {
        version: (unit.draft?.version ?? 0) + 1,
        decisions: decisions.map((each) => ({
          ...each,
          reason: "",
          edited: false,
          answerMark: markNow(unit, each.outputType),
        })),
      };
    },
    hold: (matches) => {
      let release: () => void = () => undefined;
      const open = new Promise<void>((resolve) => {
        release = resolve;
      });
      gates.push({ matches, open });
      return release;
    },
    handlers: [
      // A session that has ended cannot be carried on either.
      http.post(`${TEST_API_BASE_URL}/api/v1/session-refreshes`, () =>
        errorResponse("AUTH_REQUIRED", 401),
      ),
      http.get(`${BASE}/review-workspace`, ({ request }) => {
        const query = new URL(request.url).searchParams;
        const itemId = query.get("datasetItemId");
        return read("frame", request, itemId, () => {
          const current = opened(itemId, query.get("annotatorId"));
          if (current === "owed") return troubleResponse("REVIEW_OWN_ITEM_PENDING");
          return HttpResponse.json({
            ...ENVELOPE,
            data: {
              taskName: backend.taskName,
              outputTypes: backend.outputTypes,
              itemNames: backend.itemNames,
              roundNo: query.get("runType") === "dry_run" ? backend.roundNo : null,
              unitCount: listed().length,
              submittedCount: backend.submittedCount,
              guidelineId: backend.guidelineId,
              guidelineGroups: backend.guidelineGroups,
              current,
            },
          } satisfies ReviewWorkspaceDataResponse);
        });
      }),
      http.get(`${BASE}/review-workspace-units`, ({ request }) =>
        read("queue", request, null, ({ offset }) => {
          const limit = Number(new URL(request.url).searchParams.get("limit") ?? 20);
          const total = backend.total ?? listed().length;
          const hasMore = offset + limit < total;
          return HttpResponse.json({
            ...ENVELOPE,
            data: {
              items: listed()
                .slice(offset, offset + limit)
                .map((unit, index) => rowOf(unit, offset + index + 1)),
              total,
              limit,
              offset,
              hasMore,
              nextOffset: hasMore ? offset + limit : null,
              totalPages: Math.ceil(total / limit),
            },
          } satisfies ReviewWorkspaceUnitDataPageResponse);
        }),
      ),
      http.get(`${BASE}/review-workspace-units/:unitId`, ({ request, params }) => {
        const id = String(params.unitId);
        return read("unit", request, id, () => {
          const unit = byId(id);
          if (unit === undefined) return troubleResponse("notFound");
          if (backend.owed.has(unit.item)) return troubleResponse("REVIEW_OWN_ITEM_PENDING");
          return HttpResponse.json({
            ...ENVELOPE,
            data: contentOf(unit),
          } satisfies ReviewWorkspaceUnitContentDataResponse);
        });
      }),
      http.put(`${BASE}/review-workspace-units/:unitId/review-draft`, async (context) => {
        const id = String(context.params.unitId);
        const sent = (await context.request.clone().json()) as ReviewDraftRequest;
        return read(
          "draft",
          context.request,
          id,
          () => {
            const answer = save(id, sent);
            return backend.losesAnswers ? HttpResponse.error() : answer;
          },
          { sent },
        );
      }),
      http.put(`${BASE}/review-workspace-units/:unitId/review-submission`, async (context) => {
        const id = String(context.params.unitId);
        const review = (await context.request.clone().json()) as ReviewSubmissionRequest;
        return read(
          "review",
          context.request,
          id,
          () => {
            const answer = submit(id, review);
            return backend.losesReviews ? HttpResponse.error() : answer;
          },
          { review },
        );
      }),
      http.put(`${BASE}/review-workspace-units/:unitId/review-arbitration`, async (context) => {
        const id = String(context.params.unitId);
        const ruling = (await context.request.clone().json()) as ReviewArbitrationRequest;
        return read(
          "ruling",
          context.request,
          id,
          () => {
            const answer = rule(id, ruling);
            return backend.losesRulings ? HttpResponse.error() : answer;
          },
          { ruling },
        );
      }),
      http.get(`${BASE}/review-guideline-files/:group/:index`, ({ request, params }) =>
        read("file", request, `${String(params.group)}/${String(params.index)}`, () => {
          const group = backend.guidelineGroups.find((each) => each.group === params.group);
          const file = group?.files.find(({ index }) => String(index) === params.index);
          const version = new URL(request.url).searchParams.get("guidelineId");
          if (file === undefined || version !== backend.guidelineId)
            return troubleResponse("notFound");
          return new HttpResponse(
            new TextEncoder().encode(`CANARY-檔案 ${String(params.group)} ${file.fileName}`),
            { headers: { "Content-Type": file.mediaType } },
          );
        }),
      ),
    ],
  };
  return backend;
}

/** The workspace's address for an item, and the annotator whose work is reviewed. */
export function reviewUrl(item: number, who: number | null = 1, more = ""): string {
  const annotator = who === null ? "" : `&annotator_id=${annotatorIdOf(who)}`;
  return `/annotation/annotation-workspace?task_id=${TASK_ID}&sample_id=${itemIdOf(item)}&role=reviewer&run_type=dry_run${annotator}${more}`;
}
