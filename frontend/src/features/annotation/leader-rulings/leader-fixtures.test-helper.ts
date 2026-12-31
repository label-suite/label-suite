/**
 * A stand-in for the platform's side of a project leader's two blocks
 * (leader-rulings api-contract.md): the units that wait for his ruling and the
 * pool, which a test may change while the page is open. Bodies are built with
 * the generated types, so a renamed field fails type checking. Who may read and
 * rule on what is proved by the backend's own tests (testing-agent-rules T1).
 * Every text is made up, and nothing here is a ground truth, a split or test set
 * data (Hard Rule 6).
 */
import { http, HttpResponse, type HttpHandler } from "msw";

import type {
  AnnotationWorkspaceOutputTypeData,
  ArbitrationData,
  ExceptionPersonData,
  ExceptionWorkspaceDataResponse,
  FinalExceptionData,
  FinalExceptionDataPageResponse,
  ItemFieldData,
  LeaderRulingDataResponse,
  LeaderRulingListData,
  LeaderRulingPageDataResponse,
  LeaderRulingUnitDataResponse,
  ReviewArbitrationRequest,
  ReviewedOutputData,
  RulingOpening,
} from "@/api/generated/label-suite.schemas";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";

import { TASK_ID, errorResponse } from "../annotation-list/annotation-fixtures.test-helper";
import { ENTITY } from "../annotation-workspace/answering/answering-fixtures.test-helper";
import {
  ABSENT,
  FIELDS,
  dispute,
  entity,
  sideWith,
} from "../annotation-workspace/review/arbitration/arbitration-fixtures.test-helper";
import { reviewed } from "../annotation-workspace/review/review-unit-data.test-helper";
import { refusal } from "../annotation-workspace/workspace-fixtures.test-helper";

export { TASK_ID };

const BASE = `${TEST_API_BASE_URL}/api/v1/tasks/:taskId/acting-roles/project_leader`;
const ENVELOPE = {
  success: true,
  code: "OK",
  message: "Success",
  timestamp: "2026-12-31T08:00:00.000Z",
  traceId: "6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d",
} as const;

const numbered = (first: string, n: number) =>
  `${first}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** The id of the n-th unit. */
export const unitIdOf = (n: number): string => numbered("a", n);

/** Somebody by the name; two of one name have a code each. */
export const person = (name: string, shortCode: string | null = null): ExceptionPersonData => ({
  ...{ name, shortCode, deletedCode: null },
});

/** One unit that waits for his ruling. */
export interface FixtureUnit {
  /** Its number, that of its id. */
  n: number;
  /** The number of its item of the dataset. */
  item: number;
  annotator: ExceptionPersonData;
  reviewer: ExceptionPersonData;
  fields: ItemFieldData[];
  answer: ReviewedOutputData[];
  arbitration: ArbitrationData;
  /** Which review of it is the last. */
  revision: string;
}

/** An entity only the annotator has. */
export const removed = (text: string, reason = "CANARY-審核理由") =>
  dispute(ENTITY, sideWith({ spans: [entity(text)] }), ABSENT, { reviewerReason: reason });

/** One unit with one item in dispute, unless it says otherwise. */
export function leaderUnit(
  more: Partial<Omit<FixtureUnit, "arbitration">> &
    Pick<FixtureUnit, "n"> & { items?: ArbitrationData["items"]; arbitration?: ArbitrationData },
): FixtureUnit {
  const { items = [removed("心房")], ...rest } = more;
  const words = ["左心耳", "心房", "淤滯"];
  return {
    item: more.n,
    annotator: person("王小明"),
    reviewer: person("陳怡"),
    fields: FIELDS,
    answer: [reviewed(ENTITY, { spans: words.map((text) => entity(text)) }, { answerMark: null })],
    arbitration: { items, agreedRelations: [] },
    revision: "1",
    ...rest,
  };
}

/** One row of the pool. */
export function poolRow(n: number, more: Partial<FinalExceptionData> = {}): FinalExceptionData {
  return {
    exceptionId: numbered("e", n),
    sampleId: `s-${String(n)}`,
    outputType: ENTITY.key,
    annotator: person("王小明"),
    reviewer: person("陳怡"),
    ruledAs: "arbiter",
    arbiter: person("李雅婷"),
    reason: "兩邊的範圍都不對",
    enteredAt: "2026-12-30T08:20:00.000Z",
    isBlocked: false,
    ...more,
  };
}

/** Which of the requests. */
export type LeaderPart = "rulings" | "unit" | "ruling" | "pool" | "frame";

/** A request the stand-in was sent. */
export interface LeaderAsked {
  part: LeaderPart;
  /** The unit; null for a list. */
  id: string | null;
  offset: number;
  limit: number;
  runType: string | null;
  sent: ReviewArbitrationRequest | null;
}

/** How a request is refused or fails. */
export type LeaderTrouble =
  | "notFound"
  | "denied"
  | "broken"
  | "signedOut"
  | "offline"
  | "tooLarge"
  | "invalid"
  | "REVIEW_OWN_ITEM_PENDING"
  | "ARBITRATION_ALREADY_RULED"
  | "ARBITRATION_REVIEW_CHANGED"
  | "LEADER_RULING_NOT_OPEN"
  | "ARBITRATION_CONFLICT";

function troubleResponse(trouble: LeaderTrouble): Response {
  switch (trouble) {
    case "notFound":
      return errorResponse("NOT_FOUND", 404);
    case "denied":
      return errorResponse("PERMISSION_DENIED", 403);
    case "broken":
      return errorResponse("INTERNAL_ERROR", 500);
    case "signedOut":
      return errorResponse("AUTH_REQUIRED", 401);
    case "offline":
      return HttpResponse.error();
    case "tooLarge":
      return refusal("ANNOTATION_REQUEST_TOO_LARGE", 413);
    case "invalid":
      return refusal("VALIDATION_FAILED", 422);
    default:
      return refusal(trouble, 409);
  }
}

/** The stand-in: change it at any time, and the next request is answered accordingly. */
export interface LeaderBackend {
  units: FixtureUnit[];
  pool: FinalExceptionData[];
  /** Why he rules; without units and with somebody who can, there is no reason. */
  opening: RulingOpening;
  /** The numbers of the items he still has to annotate himself. */
  owed: Set<number>;
  outputTypes: AnnotationWorkspaceOutputTypeData[];
  itemNames: string[];
  /** Every request is refused or fails like this. */
  access: LeaderTrouble | null;
  /** One kind of request, or one unit by its id. */
  trouble: Map<string, LeaderTrouble>;
  /** Why a unit is not his any more, by its number, for a ruling on it. */
  gone: Map<number, LeaderTrouble>;
  /** Rulings are stored, but their answers are lost on the way. */
  losesAnswers: boolean;
  /** What the platform finds wrong that the browser had not seen. */
  invalid: { field: string; code: string }[] | null;
  asked: LeaderAsked[];
  count: (part: LeaderPart, id?: string) => number;
  /** What was ruled, by the number of the unit. */
  ruled: Map<number, ReviewArbitrationRequest>;
  unit: (n: number) => FixtureUnit;
  /** A unit leaves the list. */
  drop: (n: number, why?: LeaderTrouble) => void;
  /** Holds back the answers to the matching requests until the function it returns is called. */
  hold: (matches: (asked: LeaderAsked) => boolean) => () => void;
  handlers: HttpHandler[];
}

function pageOf<Row>(rows: readonly Row[], { offset, limit }: LeaderAsked) {
  const total = rows.length;
  const hasMore = offset + limit < total;
  return {
    items: rows.slice(offset, offset + limit),
    ...{ total, limit, offset, hasMore, totalPages: Math.ceil(total / limit) },
    nextOffset: hasMore ? offset + limit : null,
  };
}

/** The stand-in with these units and rows, of a task with entities and no arbiter. */
export function leaderBackend(
  units: FixtureUnit[] = [],
  pool: FinalExceptionData[] = [],
): LeaderBackend {
  const gates: { matches: (asked: LeaderAsked) => boolean; open: Promise<void> }[] = [];
  const sampleOf = ({ item }: FixtureUnit) => `s-${String(item)}`;
  const isOwed = ({ item }: FixtureUnit) => backend.owed.has(item);
  const find = (id: string) => backend.units.find(({ n }) => unitIdOf(n) === id);

  async function reply(
    part: LeaderPart,
    request: Request,
    id: string | null,
    answer: (asked: LeaderAsked) => Response,
    sent: ReviewArbitrationRequest | null = null,
  ): Promise<Response> {
    const { searchParams } = new URL(request.url);
    const asked = {
      ...{ part, id, sent, runType: searchParams.get("runType") },
      offset: Number(searchParams.get("offset") ?? 0),
      limit: Number(searchParams.get("limit") ?? 20),
    };
    backend.asked.push(asked);
    const trouble = backend.access ?? backend.trouble.get(part) ?? backend.trouble.get(id ?? "");
    const response = trouble === undefined ? answer(asked) : troubleResponse(trouble);
    for (const gate of gates) if (gate.matches(asked)) await gate.open;
    return response;
  }

  const rowOf = (unit: FixtureUnit): LeaderRulingListData => ({
    unitId: unitIdOf(unit.n),
    datasetItemId: numbered("d", unit.item),
    sampleId: sampleOf(unit),
    annotator: unit.annotator,
    reviewer: unit.reviewer,
    itemCount: unit.arbitration.items.length,
    isBlocked: isOwed(unit),
  });

  function list(asked: LeaderAsked): Response {
    const body: LeaderRulingPageDataResponse = {
      ...ENVELOPE,
      data: {
        ...pageOf(backend.units.map(rowOf), asked),
        itemCount: backend.units.reduce((sum, each) => sum + each.arbitration.items.length, 0),
        opening: backend.opening,
        outputTypes: backend.outputTypes,
        itemNames: backend.itemNames,
      },
    };
    return HttpResponse.json(body);
  }

  function unitBody(unit: FixtureUnit): LeaderRulingUnitDataResponse {
    const isBlocked = isOwed(unit);
    const { items } = unit.arbitration;
    const types = [...new Set(items.map(({ outputType }) => outputType))];
    return {
      ...ENVELOPE,
      data: {
        unitId: unitIdOf(unit.n),
        fields: unit.fields,
        answer: isBlocked ? null : unit.answer,
        arbitration: isBlocked ? null : unit.arbitration,
        reviewRevision: isBlocked ? null : unit.revision,
        isBlocked,
        hiddenItems: isBlocked
          ? types.map((outputType) => ({
              outputType,
              count: items.filter((each) => each.outputType === outputType).length,
            }))
          : [],
      },
    };
  }

  function rule(id: string, sent: ReviewArbitrationRequest): Response {
    const unit = find(id);
    const n = unit?.n ?? Number(id.slice(-12));
    if (unit === undefined) {
      const before = backend.ruled.get(n);
      const isSame = JSON.stringify(before?.items) === JSON.stringify(sent.items);
      if (before === undefined || !isSame)
        return troubleResponse(backend.gone.get(n) ?? "ARBITRATION_ALREADY_RULED");
    } else {
      if (isOwed(unit)) return troubleResponse("REVIEW_OWN_ITEM_PENDING");
      if (sent.reviewRevision !== unit.revision)
        return troubleResponse("ARBITRATION_REVIEW_CHANGED");
      if (backend.invalid !== null) return refusal("ARBITRATION_INVALID", 400, backend.invalid);
      backend.ruled.set(n, sent);
      backend.units = backend.units.filter((each) => each !== unit);
      const left = sent.items.filter(({ choice }) => choice === "neither");
      for (const { reason, outputType } of left)
        backend.pool.push(
          poolRow(9000 + backend.pool.length, {
            ...{ sampleId: sampleOf(unit), annotator: unit.annotator, reviewer: unit.reviewer },
            ...{ outputType, reason, arbiter: null, ruledAs: "leader_no_arbiter" },
          }),
        );
    }
    if (backend.losesAnswers) return HttpResponse.error();
    const exceptionCount = sent.items.filter(({ choice }) => choice === "neither").length;
    const body: LeaderRulingDataResponse = {
      ...ENVELOPE,
      data: { state: exceptionCount > 0 ? "disputed" : "finalized", exceptionCount },
    };
    return HttpResponse.json(body);
  }

  const backend: LeaderBackend = {
    units,
    pool,
    opening: "no_arbiter",
    owed: new Set(),
    outputTypes: [ENTITY],
    itemNames: [],
    access: null,
    trouble: new Map(),
    gone: new Map(),
    losesAnswers: false,
    invalid: null,
    asked: [],
    ruled: new Map(),
    count: (part, id) =>
      backend.asked.filter((each) => each.part === part && (id === undefined || each.id === id))
        .length,
    unit: (n) => {
      const found = backend.units.find((each) => each.n === n);
      if (found === undefined) throw new Error(`there is no unit ${String(n)}`);
      return found;
    },
    drop: (n, why) => {
      if (why !== undefined) backend.gone.set(n, why);
      backend.units = backend.units.filter((each) => each.n !== n);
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
      http.get(`${BASE}/leader-rulings`, ({ request }) => reply("rulings", request, null, list)),
      http.get<{ unitId: string }>(`${BASE}/leader-rulings/:unitId`, ({ request, params }) =>
        reply("unit", request, params.unitId, () => {
          const unit = find(params.unitId);
          return unit === undefined
            ? troubleResponse("notFound")
            : HttpResponse.json(unitBody(unit));
        }),
      ),
      http.put<{ unitId: string }, ReviewArbitrationRequest>(
        `${BASE}/leader-rulings/:unitId/leader-ruling`,
        async ({ request, params }) => {
          const sent = await request.json();
          return reply("ruling", request, params.unitId, () => rule(params.unitId, sent), sent);
        },
      ),
      http.get(`${BASE}/final-exceptions`, ({ request }) =>
        reply("pool", request, null, (asked) => {
          const data = pageOf(backend.pool, asked);
          const body: FinalExceptionDataPageResponse = { ...ENVELOPE, data };
          return HttpResponse.json(body);
        }),
      ),
      http.get(`${BASE}/exception-workspace`, ({ request }) =>
        reply("frame", request, null, () => {
          const body: ExceptionWorkspaceDataResponse = { ...ENVELOPE, data: frame() };
          return HttpResponse.json(body);
        }),
      ),
    ],
  };
  const frame = (): ExceptionWorkspaceDataResponse["data"] => ({
    ...{ outputTypes: backend.outputTypes, itemNames: backend.itemNames },
    ...{ firstId: null, guidelineGroups: [], guidelineId: null, pendingCount: backend.pool.length },
    ...{ roundNo: null, runType: "official_run", taskName: "CANARY-任務甲" },
  });
  return backend;
}
