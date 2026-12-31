/**
 * A stand-in for the platform's side of a project leader's workspace
 * (final-exceptions api-contract.md): what is left to him in one stage, which a
 * test may change while the page is open. It refuses and goes on in the order of
 * `exception_plan.py` and `exception_resolution.py`, so a page that sends what
 * the platform would not take fails here, too. Bodies are built with the
 * generated types, so a renamed field fails type checking. Who may read and
 * resolve what is proved by the backend's own tests (testing-agent-rules T1).
 * Every text is made up, and nothing here is a ground truth, a split or test set
 * data (Hard Rule 6).
 */
import { http, HttpResponse, type HttpHandler } from "msw";

import type {
  AgreedRelationsData,
  AnnotationWorkspaceOutputTypeData,
  AnswerMarkData,
  ExceptionDisputeData,
  ExceptionItemContentData,
  ExceptionItemContentDataResponse,
  ExceptionItemData,
  ExceptionItemDataPageResponse,
  ExceptionPersonData,
  ExceptionResolutionDataResponse,
  ExceptionResolutionRequest,
  ExceptionRulerDataRuledAs,
  ExceptionWorkspaceDataResponse,
  FinalExceptionDataPageResponse,
  ItemFieldData,
  LeaderRulingPageDataResponse,
  ReviewAnnotatorData,
  ReviewGuidelineGroupData,
  ReviewedOutputData,
  SettledCustomData,
} from "@/api/generated/label-suite.schemas";
import {
  connector,
  finalAnswer,
  type AnsweredOutput,
  type FinalAnswer,
  type ItemChoice,
} from "@/lib/final-answer";
import { sameValue } from "@/lib/same-value";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";

import { TASK_ID, errorResponse } from "../../annotation-list/annotation-fixtures.test-helper";
import { ENTITY } from "../answering/answering-fixtures.test-helper";
import { ruledTypeOf } from "../review/arbitration/disputes";
import {
  ABSENT,
  FIELDS,
  dispute,
  entity,
  sideWith,
} from "../review/arbitration/arbitration-fixtures.test-helper";
import { reviewed } from "../review/review-unit-data.test-helper";
import { refusal } from "../workspace-fixtures.test-helper";

export { TASK_ID };

const BASE = `${TEST_API_BASE_URL}/api/v1/tasks/:taskId/acting-roles/:actingRole`;

const ENVELOPE = {
  success: true,
  code: "OK",
  message: "Success",
  timestamp: "2026-12-30T08:00:00.000Z",
  traceId: "6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d",
} as const;

const numbered = (first: string, n: number) =>
  `${first}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** The id of the k-th item in dispute of the n-th unit, both from 1. */
export const exceptionIdOf = (n: number, k = 1): string => numbered("e", n * 1000 + k);
const unitIdOf = (n: number) => numbered("a", n);
const itemIdOf = (n: number) => numbered("d", n);

/** The address of a project leader's workspace, at an exception or at none. */
export function exceptionUrl(
  exceptionId: string | null = exceptionIdOf(1),
  runType: "dry_run" | "official_run" = "official_run",
): string {
  const at = exceptionId === null ? "" : `&exception_id=${exceptionId}`;
  return `/annotation/annotation-workspace?task_id=${TASK_ID}&role=project_leader&run_type=${runType}${at}`;
}

/** Somebody by the name; two of one name have a code each. */
export const person = (name: string, shortCode: string | null = null): ExceptionPersonData => ({
  ...{ name, shortCode, deletedCode: null },
});

/** An item in dispute; `taken` is the side the arbiter took, and without one it is left to him. */
export interface FixtureDispute extends Omit<ExceptionDisputeData, "outcome"> {
  taken?: "annotator" | "reviewer";
  /** Why the arbiter took neither side. */
  why?: string;
}

/** One confirmation. */
interface Batch {
  numbers: number[];
  request: Pick<ExceptionResolutionRequest, "action" | "reason" | "customAnswer">;
  digest: string;
}

/** One unit in dispute. */
export interface FixtureUnit {
  /** Its number, that of its id. */
  n: number;
  /** The number of its item of the dataset. */
  item: number;
  annotator: ReviewAnnotatorData;
  reviewer: ExceptionPersonData;
  ruler: ExceptionPersonData;
  /** As what he ruled; an arbiter unless it says otherwise. */
  ruledAs?: ExceptionRulerDataRuledAs;
  answer: ReviewedOutputData[];
  disputes: FixtureDispute[];
  agreedRelations: AgreedRelationsData[];
  /** What was confirmed, in order. */
  batches: Batch[];
}

/** Which of the requests. */
export type ExceptionPart = "frame" | "queue" | "item" | "file" | "resolution";

/** A request the stand-in was sent. */
export interface ExceptionAsked {
  part: ExceptionPart;
  /** The exception; `group/index` of a file. */
  id: string | null;
  url: string;
  offset: number;
  sent: ExceptionResolutionRequest | null;
}

/** How a request is refused or fails. */
export type ExceptionTrouble =
  | "notFound"
  | "denied"
  | "broken"
  | "signedOut"
  | "offline"
  | "tooLarge"
  | "invalid"
  | "REVIEW_OWN_ITEM_PENDING"
  | "EXCEPTION_ALREADY_RESOLVED"
  | "EXCEPTION_ENTITIES_CHANGED"
  | "EXCEPTION_CONFLICT";

function troubleResponse(trouble: ExceptionTrouble): Response {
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
export interface ExceptionBackend {
  units: FixtureUnit[];
  /** The numbers of the items he still has to annotate himself. */
  owed: Set<number>;
  taskName: string;
  roundNo: number;
  outputTypes: AnnotationWorkspaceOutputTypeData[];
  itemNames: string[];
  guidelineGroups: ReviewGuidelineGroupData[];
  fields: (item: number) => ItemFieldData[];
  summary: (item: number) => string | null;
  /** What the dataset has to connect, for a task that marks no entities. */
  shownEntities: AnswerMarkData[];
  /** Every request is refused or fails like this. */
  access: ExceptionTrouble | null;
  /** One kind of request, or one exception by its id. */
  trouble: Map<string, ExceptionTrouble>;
  /** Resolutions are stored, but their answers are lost on the way. */
  losesAnswers: boolean;
  /** What the platform finds wrong that the browser had not seen. */
  invalid: { field: string; code: string }[] | null;
  asked: ExceptionAsked[];
  count: (part: ExceptionPart, id?: string) => number;
  /** What was sent to be resolved, in order. */
  sent: () => ExceptionResolutionRequest[];
  unit: (n: number) => FixtureUnit;
  /** What is left, in the list's order. */
  left: () => string[];
  /** Another window resolves an item. */
  resolveElsewhere: (
    n: number,
    k: number,
    request: Partial<ExceptionResolutionRequest> & Pick<ExceptionResolutionRequest, "action">,
  ) => void;
  /** Holds back the answers to the matching requests until the function it returns is called. */
  hold: (matches: (asked: ExceptionAsked) => boolean) => () => void;
  /** The same, but until then the requests have not even arrived: nothing is stored or looked up. */
  delay: (matches: (asked: ExceptionAsked) => boolean) => () => void;
  handlers: HttpHandler[];
}

const NOTHING: readonly SettledCustomData[] = [];

/** What holds of a unit after `until` confirmations. */
function standing(unit: FixtureUnit, until = unit.batches.length) {
  const choices = unit.disputes.map(({ taken }): ItemChoice => taken ?? "neither");
  let customs: readonly SettledCustomData[] = NOTHING;
  for (const { numbers, request } of unit.batches.slice(0, until)) {
    for (const number of numbers) choices[number] = request.action;
    const outputType = unit.disputes[numbers[0] ?? 0]?.outputType ?? "";
    if (request.customAnswer !== null)
      customs = [
        ...customs.filter((each) => each.outputType !== outputType),
        { outputType, ...request.customAnswer },
      ];
  }
  return { choices, customs };
}

/** The marks of an output type that are settled: what is open is not among them. */
function settledMarks(unit: FixtureUnit, source: string, until?: number): AnswerMarkData[] {
  const { choices, customs } = standing(unit, until);
  const spansOf = (value: ReviewedOutputData["value"]) =>
    value !== null && "spans" in value ? value.spans : [];
  const custom = customs.find(({ outputType }) => outputType === source);
  if (custom !== undefined) return spansOf(custom.value);
  const own = unit.disputes.flatMap((each, number) =>
    each.outputType === source ? [{ ...each, choice: choices[number] }] : [],
  );
  const taken = own.flatMap(({ choice, ...each }) =>
    choice === "annotator" || choice === "reviewer" ? spansOf(each[choice].value) : [],
  );
  if (own.some(({ isWhole }) => isWhole)) return taken;
  const disputed = own.flatMap(({ annotator }) => spansOf(annotator.value));
  const agreed = spansOf(
    unit.answer.find(({ outputType }) => outputType === source)?.value ?? null,
  );
  return [...agreed.filter((each) => !disputed.some((other) => sameValue(each, other))), ...taken];
}

const PERSON: ReviewAnnotatorData = {
  ...{ annotatorId: numbered("b", 1), name: "王小明", code: null },
};

/** One unit; its items are left to him unless they say otherwise. */
export function exceptionUnit(more: Partial<FixtureUnit> & Pick<FixtureUnit, "n">): FixtureUnit {
  const words = ["左心耳", "心房", "淤滯"];
  return {
    item: more.n,
    annotator: PERSON,
    reviewer: person("陳怡"),
    ruler: person("李雅婷"),
    answer: [reviewed(ENTITY, { spans: words.map((text) => entity(text)) }, { answerMark: null })],
    disputes: [left("心房")],
    agreedRelations: [],
    batches: [],
    ...more,
  };
}

/** An entity only the annotator has, left to the project leader. */
export function left(text: string, more: Partial<FixtureDispute> = {}): FixtureDispute {
  return { ...dispute(ENTITY, sideWith({ spans: [entity(text)] }), ABSENT), why: "", ...more };
}

/** The stand-in with these units, of a task with entities. */
export function exceptionBackend(
  units: FixtureUnit[] = [exceptionUnit({ n: 1 })],
): ExceptionBackend {
  type Gate = { matches: (asked: ExceptionAsked) => boolean; open: Promise<void> };
  const gates: Gate[] = [];
  const delays: Gate[] = [];
  const gateIn = (list: Gate[]) => (matches: Gate["matches"]) => {
    let release: () => void = () => undefined;
    const open = new Promise<void>((resolveGate) => {
      release = resolveGate;
    });
    list.push({ matches, open });
    return release;
  };
  const pending = () =>
    backend.units.flatMap((unit) => {
      const { choices } = standing(unit);
      return unit.disputes.flatMap((of, number) =>
        choices[number] === "neither" ? [{ unit, of, number }] : [],
      );
    });
  type Pending = ReturnType<typeof pending>[number];
  const idOf = ({ unit, number }: Pick<Pending, "unit" | "number">) =>
    exceptionIdOf(unit.n, number + 1);
  const located = (id: string) =>
    backend.units
      .flatMap((unit) => unit.disputes.map((of, number) => ({ unit, of, number })))
      .find((each) => each.of.taken === undefined && idOf(each) === id);
  const isOpenTo = ({ unit }: Pending) => !backend.owed.has(unit.item);
  const typeOf = (key: string) => backend.outputTypes.find((each) => each.key === key);
  const isDry = (request: Request) =>
    new URL(request.url).searchParams.get("runType") === "dry_run";

  async function reply(
    part: ExceptionPart,
    request: Request,
    id: string | null,
    answer: (asked: ExceptionAsked) => Response,
    sent: ExceptionResolutionRequest | null = null,
  ): Promise<Response> {
    const url = new URL(request.url);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const asked = { part, id, offset, url: `${url.pathname}${url.search}`, sent };
    backend.asked.push(asked);
    for (const gate of delays) if (gate.matches(asked)) await gate.open;
    const trouble = backend.access ?? backend.trouble.get(part) ?? backend.trouble.get(id ?? "");
    const response = trouble === undefined ? answer(asked) : troubleResponse(trouble);
    for (const gate of gates) if (gate.matches(asked)) await gate.open;
    return response;
  }

  function rowOf(each: Pending, position: number): ExceptionItemData {
    const { unit, of } = each;
    const isBlocked = !isOpenTo(each);
    return {
      exceptionId: idOf(each),
      unitId: unitIdOf(unit.n),
      datasetItemId: itemIdOf(unit.item),
      sampleId: `s-${String(unit.item)}`,
      position,
      summary: backend.summary(unit.item),
      itemExceptionCount: pending().filter((other) => other.unit.item === unit.item).length,
      annotator: unit.annotator,
      outputType: of.outputType,
      item: of.isWhole || isBlocked ? null : (of.annotator.value ?? of.reviewer.value),
      isBlocked,
    };
  }

  const refusedBecause = ({ unit, of }: Pick<Pending, "unit" | "of">, dry: boolean) => {
    const { choices } = standing(unit);
    const isExcluded = unit.disputes.some(
      ({ outputType }, at) => outputType === of.outputType && choices[at] === "exclude",
    );
    return dry ? "dry_run" : isExcluded ? "excluded" : null;
  };
  /** What an answer of his own could connect after `until` confirmations. */
  const connectable = ({ unit, of }: Pick<Pending, "unit" | "of">, until?: number) => {
    const type = typeOf(of.outputType);
    if (type?.preview !== "relation_triples") return null;
    const source = type.entitySource ?? "";
    return typeOf(source) === undefined ? backend.shownEntities : settledMarks(unit, source, until);
  };

  function contentOf(at: Pending, dry: boolean): ExceptionItemContentData {
    const { unit, of, number } = at;
    const { choices, customs } = standing(unit);
    const { name, code } = unit.annotator;
    const refused = refusedBecause(at, dry);
    return {
      exceptionId: idOf(at),
      unitId: unitIdOf(unit.n),
      datasetItemId: itemIdOf(unit.item),
      sampleId: `s-${String(unit.item)}`,
      position: pending().findIndex((each) => idOf(each) === idOf(at)) + 1,
      item: backend.fields(unit.item),
      answer: unit.answer,
      annotator: {
        name,
        shortCode: name === null ? null : code,
        deletedCode: name === null ? code : null,
      },
      reviewer: unit.reviewer,
      ruler: {
        ...unit.ruler,
        role: (unit.ruledAs ?? "arbiter") === "arbiter" ? "arbiter" : "project_leader",
        ruledAs: unit.ruledAs ?? "arbiter",
      },
      rulingReason: of.why ?? "",
      resolutionRevision: unit.batches.length,
      openItem: number,
      items: unit.disputes.map((each, index): ExceptionDisputeData => {
        const choice = choices[index] ?? "neither";
        return {
          ...{ outputType: each.outputType, isWhole: each.isWhole },
          ...{ annotator: each.annotator, reviewer: each.reviewer },
          ...{ reviewerDecision: each.reviewerDecision, reviewerReason: each.reviewerReason },
          outcome: choice === "neither" ? "pending" : choice === "exclude" ? "excluded" : choice,
        };
      }),
      agreedRelations: unit.agreedRelations,
      settledCustom: [...customs],
      connectableEntities: refused === null ? connectable(at) : null,
      customAnswer: { isOffered: refused === null, refusedBecause: refused },
    };
  }

  /** The numbers a request resolves: with an answer of his own, all of the output type. */
  const numbersOf = ({ unit, of, number }: Pending, { action }: ExceptionResolutionRequest) =>
    action === "custom"
      ? unit.disputes.flatMap(({ outputType }, at) => (outputType === of.outputType ? [at] : []))
      : [number];

  /** What a decision leads to when it is applied to what held after `until` confirmations. */
  function resultOf(at: Pending, request: ExceptionResolutionRequest, until: number): FinalAnswer {
    const { unit, of } = at;
    const { choices, customs } = standing(unit, until);
    for (const number of numbersOf(at, request)) choices[number] = request.action;
    const custom: AnsweredOutput[] = customs.filter(
      ({ outputType }) => request.customAnswer === null || outputType !== of.outputType,
    );
    if (request.customAnswer !== null)
      custom.push({ outputType: of.outputType, ...request.customAnswer });
    const { disputes: items, agreedRelations } = unit;
    const rules = backend.outputTypes.map(ruledTypeOf);
    return finalAnswer(unit.answer, { items, agreedRelations }, choices, rules, custom);
  }

  /** The relations of an answer of his own whose ends are no entity he was ever given. */
  function notConnectable(at: Pending, request: ExceptionResolutionRequest) {
    const value = request.customAnswer?.value ?? null;
    if (value === null || !("triples" in value)) return [];
    const ever = Array.from(
      { length: request.resolutionRevision + 1 },
      (_, until) => connectable(at, until) ?? [],
    ).flat();
    const { typesOf } = connector(ever);
    return value.triples.flatMap(({ subject, object }, index) =>
      [subject, object].some((end) => typesOf(end).size === 0)
        ? [{ field: `customAnswer.value.triples.${String(index)}`, code: "not_connectable" }]
        : [],
    );
  }

  /** Why a request is not taken, in the platform's order; null when it is. */
  function refused(
    at: Pending,
    request: ExceptionResolutionRequest,
    dry: boolean,
  ): Response | null {
    const { unit, of, number } = at;
    const now = unit.batches.length;
    const seen = request.resolutionRevision;
    const since = unit.batches.slice(seen).flatMap(({ numbers }) => numbers);
    const isOver = standing(unit).choices[number] !== "neither" || seen > now;
    const ofType = since.some((each) => unit.disputes[each]?.outputType === of.outputType);
    if (isOver || (request.action === "custom" && ofType))
      return troubleResponse("EXCEPTION_ALREADY_RESOLVED");
    const invalid = (errors: { field: string; code: string }[]) =>
      refusal("EXCEPTION_INVALID", 400, errors);
    if (request.customAnswer !== null) {
      if (refusedBecause(at, dry) !== null)
        return invalid([{ field: "action", code: "custom_not_offered" }]);
      const wrong = notConnectable(at, request);
      if (wrong.length > 0) return invalid(wrong);
    }
    if (backend.invalid !== null) return invalid(backend.invalid);
    const after = resultOf(at, request, now);
    if (after.misfits.length > 0)
      return invalid(
        [...new Set(after.misfits.map(({ code }) => code))].map((code) => ({
          ...{ field: "action", code },
        })),
      );
    const told = (until: number) => {
      const { leaving, undecidableWith } = resultOf(at, request, until);
      return [leaving, undecidableWith, dry ? null : connectable(at, until)];
    };
    return sameValue(told(seen), told(now)) ? null : troubleResponse("EXCEPTION_ENTITIES_CHANGED");
  }

  /** What a resolution that stands is answered with. */
  function stands(unit: FixtureUnit): Response {
    const rest = pending();
    const open = rest.filter(isOpenTo);
    const next = open.find((each) => each.unit === unit) ?? open[0];
    return HttpResponse.json({
      ...ENVELOPE,
      data: {
        pendingCount: rest.length,
        nextId: next === undefined ? null : idOf(next),
        hasBlocked: rest.length > 0 && open.length === 0,
      },
    } satisfies ExceptionResolutionDataResponse);
  }

  function store(at: Pending, request: ExceptionResolutionRequest, digest: string): void {
    const { action, reason, customAnswer } = request;
    at.unit.batches.push({
      ...{ numbers: numbersOf(at, request), request: { action, reason, customAnswer }, digest },
    });
  }

  function resolve(id: string, sent: ExceptionResolutionRequest, dry: boolean): Response {
    const at = located(id);
    if (at === undefined) return troubleResponse("notFound");
    if (!isOpenTo(at)) return troubleResponse("REVIEW_OWN_ITEM_PENDING");
    const { resolutionRevision, action, reason, customAnswer } = sent;
    const digest = JSON.stringify([id, resolutionRevision, action, reason, customAnswer]);
    if (at.unit.batches.some((each) => each.digest === digest)) return stands(at.unit);
    const refusal = refused(at, sent, dry);
    if (refusal !== null) return refusal;
    store(at, sent, digest);
    return stands(at.unit);
  }

  const backend: ExceptionBackend = {
    units,
    owed: new Set(),
    taskName: "CANARY-任務甲",
    roundNo: 2,
    outputTypes: [ENTITY],
    itemNames: [],
    guidelineGroups: [
      { group: "annotator", text: "CANARY-甲", files: [] },
      { group: "reviewer", text: "CANARY-乙", files: [] },
    ],
    fields: () => FIELDS,
    summary: (item) => `CANARY-摘要 ${String(item)}`,
    shownEntities: [],
    access: null,
    trouble: new Map(),
    losesAnswers: false,
    invalid: null,
    asked: [],
    count: (part, id) =>
      backend.asked.filter((asked) => asked.part === part && (id === undefined || asked.id === id))
        .length,
    sent: () => backend.asked.flatMap(({ sent }) => (sent === null ? [] : [sent])),
    unit: (n) => {
      const unit = backend.units.find((each) => each.n === n);
      if (unit === undefined) throw new Error(`no unit ${String(n)}`);
      return unit;
    },
    left: () => pending().map(idOf),
    resolveElsewhere: (n, k, request) => {
      const at = located(exceptionIdOf(n, k));
      if (at === undefined) throw new Error("no such exception");
      const {
        resolutionRevision = at.unit.batches.length,
        reason = "",
        customAnswer = null,
      } = request;
      const { startedAt = ENVELOPE.timestamp, leadTimeMs = 1 } = request;
      const whole = { resolutionRevision, reason, customAnswer, startedAt, leadTimeMs };
      store(at, { ...whole, action: request.action }, "elsewhere");
    },
    hold: gateIn(gates),
    delay: gateIn(delays),
    handlers: [
      http.post(`${TEST_API_BASE_URL}/api/v1/session-refreshes`, () =>
        errorResponse("AUTH_REQUIRED", 401),
      ),
      http.get(`${BASE}/exception-workspace`, ({ request }) =>
        reply("frame", request, null, () => {
          const dry = isDry(request);
          const first = pending().find(isOpenTo);
          return HttpResponse.json({
            ...ENVELOPE,
            data: {
              taskName: backend.taskName,
              runType: dry ? "dry_run" : "official_run",
              roundNo: dry ? backend.roundNo : null,
              outputTypes: backend.outputTypes,
              itemNames: backend.itemNames,
              guidelineId: "version-1",
              guidelineGroups: backend.guidelineGroups,
              pendingCount: pending().length,
              firstId: first === undefined ? null : idOf(first),
            },
          } satisfies ExceptionWorkspaceDataResponse);
        }),
      ),
      // The task's page, where he comes from and goes back to, lists the same.
      http.get(`${BASE}/final-exceptions`, () => {
        const items = pending().map(({ unit, of, number }) => ({
          ...{ exceptionId: idOf({ unit, number }), sampleId: `s-${String(unit.item)}` },
          ...{ outputType: of.outputType, reviewer: unit.reviewer, arbiter: unit.ruler },
          annotator: person(unit.annotator.name ?? "", unit.annotator.code),
          ...{ ruledAs: "arbiter" as const, reason: of.why ?? "", isBlocked: false },
          enteredAt: ENVELOPE.timestamp,
        }));
        const page = { total: items.length, limit: 20, offset: 0, totalPages: 1 };
        return HttpResponse.json({
          ...ENVELOPE,
          data: { items, ...page, hasMore: false, nextOffset: null },
        } satisfies FinalExceptionDataPageResponse);
      }),
      http.get(`${BASE}/leader-rulings`, () =>
        HttpResponse.json({
          ...ENVELOPE,
          data: {
            ...{ items: [], total: 0, limit: 20, offset: 0, totalPages: 0 },
            ...{ hasMore: false, nextOffset: null, itemCount: 0, opening: "none" },
            ...{ outputTypes: backend.outputTypes, itemNames: backend.itemNames },
          },
        } satisfies LeaderRulingPageDataResponse),
      ),
      http.get(`${BASE}/exception-items`, ({ request }) =>
        reply("queue", request, null, ({ offset }) => {
          const limit = Number(new URL(request.url).searchParams.get("limit") ?? 20);
          const rows = pending();
          return HttpResponse.json({
            ...ENVELOPE,
            data: {
              items: rows
                .slice(offset, offset + limit)
                .map((each, index) => rowOf(each, offset + index + 1)),
              total: rows.length,
              ...{ limit, offset },
              hasMore: offset + limit < rows.length,
              nextOffset: offset + limit < rows.length ? offset + limit : null,
              totalPages: Math.ceil(rows.length / limit),
            },
          } satisfies ExceptionItemDataPageResponse);
        }),
      ),
      http.get(`${BASE}/exception-items/:id`, ({ request, params }) => {
        const id = String(params.id);
        return reply("item", request, id, () => {
          const at = located(id);
          if (at === undefined) return troubleResponse("notFound");
          if (!isOpenTo(at)) return troubleResponse("REVIEW_OWN_ITEM_PENDING");
          if (standing(at.unit).choices[at.number] !== "neither")
            return troubleResponse("EXCEPTION_ALREADY_RESOLVED");
          return HttpResponse.json({
            ...ENVELOPE,
            data: contentOf(at, isDry(request)),
          } satisfies ExceptionItemContentDataResponse);
        });
      }),
      http.put(`${BASE}/exception-items/:id/exception-resolution`, async ({ request, params }) => {
        const id = String(params.id);
        const sent = (await request.json()) as ExceptionResolutionRequest;
        return reply(
          "resolution",
          request,
          id,
          () => {
            if (
              (sent.customAnswer !== null) !== (sent.action === "custom") ||
              sent.reason.length > 500
            )
              return troubleResponse("invalid");
            const response = resolve(id, sent, isDry(request));
            return backend.losesAnswers ? HttpResponse.error() : response;
          },
          sent,
        );
      }),
      http.get(`${BASE}/review-guideline-files/:group/:index`, ({ request, params }) =>
        reply("file", request, `${String(params.group)}/${String(params.index)}`, () => {
          const group = backend.guidelineGroups.find((each) => each.group === params.group);
          const file = group?.files.find(({ index }) => String(index) === params.index);
          if (file === undefined) return troubleResponse("notFound");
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
