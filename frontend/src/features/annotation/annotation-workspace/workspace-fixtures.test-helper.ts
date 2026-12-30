/**
 * A stand-in for the workspace's three reads (annotation-workspace-open
 * api-contract.md): one annotator's own share of a stage, which a test may
 * change while the page is open. Bodies are built with the generated types, so
 * a renamed field fails type checking. It only drives the screen; who may read
 * what is proved by the backend's own tests (testing-agent-rules T1). Every text
 * is marked `CANARY-`, and nothing here is an answer, a split or test set data
 * (Hard Rule 6).
 */
import { http, HttpResponse, type HttpHandler } from "msw";

import type {
  AnnotationAnswerLock,
  AnnotationOutputData,
  AnnotationSubmissionDataResponse,
  AnnotationWorkspaceDataResponse,
  AnnotationWorkspaceItemContentDataResponse,
  AnnotationWorkspaceItemData,
  AnnotationWorkspaceItemDataPageResponse,
  AnnotationWorkspaceOutputTypeData,
  AnnotationWorkspacePrefillData,
  AnnotationWriteDataResponse,
  AnnotationWriteRequest,
  GuidelineConfirmationDataResponse,
  GuidelineConfirmationUpdate,
  GuidelineFileData,
  ItemFieldData,
} from "@/api/generated/label-suite.schemas";
import { TEST_API_BASE_URL } from "@/test/envelope-fixtures";

import { TASK_ID, errorResponse } from "../annotation-list/annotation-fixtures.test-helper";

export { TASK_ID };

const BASE = `${TEST_API_BASE_URL}/api/v1/tasks/:taskId/acting-roles/:actingRole`;

const ENVELOPE = {
  success: true,
  code: "OK",
  message: "Success",
  timestamp: "2026-12-23T08:00:00.000Z",
  traceId: "6a7b8c9d-0e1f-4a2b-8c3d-4e5f6a7b8c9d",
} as const;

/** The platform id of the n-th item of the run; `n` never changes when the share does. */
export function idOf(n: number): string {
  return `d0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

/** Which of the four reads, or of the three writes; the id of a file is its place, of a confirmation its version. */
export type Part = "frame" | "queue" | "item" | "file" | "draft" | "submission" | "confirmation";

/** A request the stand-in was sent. */
export interface Asked {
  /** Which read. */
  part: Part;
  /** The item in the request, if it names one. */
  id: string | null;
  /** The rows skipped, for the left column. */
  offset: number;
  /** The language asked for. */
  language: string;
  /** Path and query. */
  url: string;
  /** What a write sent. */
  sent: AnnotationWriteRequest | null;
}

/** The stored answer to an item. */
export interface Stored {
  status: "saved" | "submitted";
  savedAt: string;
  /** Which version it is. */
  version: number;
  outputs: AnnotationOutputData[];
}

/** How a read is refused or fails. */
export type Trouble =
  | "notFound"
  | "denied"
  | "broken"
  | "signedOut"
  /** The connection breaks before an answer comes. */
  | "offline"
  /** A refusal of a write, by its code. */
  | "ANNOTATION_VERSION_CONFLICT"
  | "ANNOTATION_ROUND_CLOSED"
  | "ANNOTATION_ALREADY_SUBMITTED"
  | "ANNOTATION_SUBMISSION_FINAL"
  | "ANNOTATION_IN_REVIEW"
  | "ANNOTATION_FINALIZED"
  | "ANNOTATION_REQUEST_TOO_LARGE";

/** A refusal of a write; its trace id is the one of the test's error. */
export function refusal(code: string, status: number, errors?: { field: string; code: string }[]) {
  return HttpResponse.json(
    {
      ...ENVELOPE,
      success: false,
      code,
      message: code,
      data: null,
      traceId: "9c1d7e2a",
      ...(errors === undefined
        ? {}
        : { errors: errors.map((each) => ({ location: "body", message: each.code, ...each })) }),
    },
    { status },
  );
}

function troubleResponse(trouble: Trouble): Response {
  if (trouble === "notFound") return errorResponse("NOT_FOUND", 404);
  if (trouble === "denied") return errorResponse("PERMISSION_DENIED", 403);
  if (trouble === "signedOut") return errorResponse("AUTH_REQUIRED", 401);
  if (trouble === "offline") return HttpResponse.error();
  if (trouble === "ANNOTATION_REQUEST_TOO_LARGE") return refusal(trouble, 413);
  if (trouble !== "broken") return refusal(trouble, 409);
  return errorResponse("INTERNAL_ERROR", 500);
}

/** The stand-in: change it at any time, and the next request is answered accordingly. */
export interface WorkspaceBackend {
  /** The run's numbers of his own items, in the list's order. */
  share: number[];
  /** What the frame says besides the share. */
  taskName: string;
  guidelineText: string;
  /** The version of the instructions; a file is only given for this one. */
  guidelineId: string;
  guidelineFiles: GuidelineFileData[];
  /** The task asks him to read the instructions before he starts. */
  asksToRead: boolean;
  /** The versions he has confirmed. */
  confirmed: Set<string>;
  /** The bytes of a file, by its place. */
  fileContent: (index: number) => Uint8Array<ArrayBuffer>;
  /** Answers for a file by its place; `gone` is a 404, undefined leaves it to the stand-in. */
  answerFile: ((index: number) => Response | "gone" | undefined) | null;
  outputTypes: AnnotationWorkspaceOutputTypeData[];
  itemNames: string[];
  /** The run's numbers he has submitted. */
  submitted: Set<number>;
  /** The stored answers, by the run's number. A write is stored here. */
  stored: Map<number, Stored>;
  /** The round; another one gives every item another revision. */
  round: string;
  /** Whether a submitted item may be changed: he has no other role in the task. */
  changeable: boolean;
  /** Why an item cannot be changed, by the run's number; an item that is not here can. */
  locks: Map<number, AnnotationAnswerLock>;
  /** The platform's time now. */
  now: string;
  /** Answers a write instead of the stand-in's own rules; undefined leaves it to them. */
  answerWrite: ((asked: Asked) => Response | undefined) | null;
  /** Writes are stored, but their answers are lost on the way. */
  losesAnswers: boolean;
  /** Every read is refused or fails like this. */
  access: Trouble | null;
  /** One kind of read is refused or fails, or one item, by its id. */
  trouble: Map<string, Trouble>;
  /** The left column's total, when it is to disagree with the frame. */
  total: number | null;
  /** The content of an item, by the run's number. */
  fields: (n: number) => ItemFieldData[];
  /** What an item starts with, by the run's number. */
  prefills: (n: number) => AnnotationWorkspacePrefillData[];
  /** Every request so far. */
  asked: Asked[];
  /** How many requests of a kind, or of one item. */
  count: (part: Part, id?: string) => number;
  /** Holds back the answers to the matching requests until the function it returns is called. */
  hold: (matches: (asked: Asked) => boolean) => () => void;
  /** The MSW handlers. */
  handlers: HttpHandler[];
}

/** One row of the left column, as the stand-in words it. */
export function rowOf(
  n: number,
  position: number,
  overrides: Partial<AnnotationWorkspaceItemData> = {},
): AnnotationWorkspaceItemData {
  return {
    datasetItemId: idOf(n),
    position,
    status: "pending",
    summary: `CANARY-摘要 ${String(n)}`,
    turnCount: null,
    speakerCount: null,
    ...overrides,
  };
}

/** The one output type of the stand-in's task, unless a test gives others. */
const SINGLE_LABEL: AnnotationWorkspaceOutputTypeData = {
  key: "single_label",
  name: "單一標籤",
  group: "single",
  preview: "single_choice",
  showsPreviewTitle: true,
  rendersInput: false,
  rendersEvidence: false,
  entitySource: null,
  allowsBypass: true,
  answerRules: {
    labelSetting: "label_options",
    lengthSetting: null,
    maxPaths: 1,
    overlapSetting: null,
    positionsRequired: false,
    selectionSetting: null,
  },
  fields: [{ key: "label_options", kind: "label_list", dimensionKeys: null }],
  settings: { label_options: [{ name: "positive", color: "#10B981" }] },
};

/** What a write of an answer that is locked is refused with. */
const LOCK_REFUSALS = {
  finalized: "ANNOTATION_FINALIZED",
  round_closed: "ANNOTATION_ROUND_CLOSED",
  in_review: "ANNOTATION_IN_REVIEW",
} as const satisfies Record<AnnotationAnswerLock, Trouble>;

/** A share of `count` items, numbered from 1. */
export function workspaceBackend(count: number): WorkspaceBackend {
  const gates: { matches: (asked: Asked) => boolean; open: Promise<void> }[] = [];

  /** The round as the platform names it: published again it is another cycle, and the official run has no rounds. */
  function roundNow(request: Request): { cycleNo: number; roundNo: number | null } {
    const isOfficial = new URL(request.url).searchParams.get("runType") === "official_run";
    return {
      cycleNo: Number(/\d+$/.exec(backend.round)?.[0] ?? 1),
      roundNo: isOfficial ? null : 1,
    };
  }

  /** Records the request, words the answer now, and gives it when no gate holds it any more. */
  function revisionOf(n: number): string {
    return `${backend.round}:${String(n)}:${String(backend.stored.get(n)?.version ?? 0)}`;
  }

  /** Why the platform would not store a write; null when it would. */
  function refusalOf(
    n: number,
    part: "draft" | "submission",
    isSame: boolean,
    { revision }: AnnotationWriteRequest,
  ): Trouble | null {
    const wasSubmitted = backend.submitted.has(n) || backend.stored.get(n)?.status === "submitted";
    const lock = backend.locks.get(n);
    if (lock !== undefined && !(isSame && part === "submission")) return LOCK_REFUSALS[lock];
    if (wasSubmitted && !backend.changeable && !(isSame && part === "submission"))
      return "ANNOTATION_SUBMISSION_FINAL";
    if (wasSubmitted && part === "draft") return "ANNOTATION_ALREADY_SUBMITTED";
    return !isSame && revision !== revisionOf(n) ? "ANNOTATION_VERSION_CONFLICT" : null;
  }

  /** Stores a write as the platform does; what is wrong with an answer is the platform's own tests' business. */
  function store(part: "draft" | "submission", id: string, sent: AnnotationWriteRequest): Response {
    const n = backend.share.find((own) => idOf(own) === id);
    if (n === undefined || !sent.revision.startsWith(`${backend.round}:`))
      return troubleResponse("notFound");
    const before = backend.stored.get(n);
    const isSame = JSON.stringify(before?.outputs) === JSON.stringify(sent.outputs);
    const refused = refusalOf(n, part, isSame, sent);
    if (refused !== null) return troubleResponse(refused);
    const status: Stored["status"] = part === "draft" ? "saved" : "submitted";
    const stored =
      before !== undefined && isSame && before.status === status
        ? before
        : ({
            status,
            savedAt: backend.now,
            version: (before?.version ?? 0) + 1,
            outputs: sent.outputs,
          } as const);
    backend.stored.set(n, stored);
    if (status === "submitted") backend.submitted.add(n);
    const at = backend.share.indexOf(n);
    const next = [...backend.share.slice(at + 1), ...backend.share.slice(0, at)].find(
      (own) => !backend.submitted.has(own),
    );
    const written = { status, savedAt: stored.savedAt, revision: revisionOf(n) };
    const envelope = { ...ENVELOPE, timestamp: backend.now };
    const nextItemId = next === undefined ? null : idOf(next);
    return HttpResponse.json(
      part === "submission"
        ? ({
            ...envelope,
            data: { ...written, nextItemId },
          } satisfies AnnotationSubmissionDataResponse)
        : ({ ...envelope, data: written } satisfies AnnotationWriteDataResponse),
    );
  }

  async function reply(asked: Asked, answer: () => Response): Promise<Response> {
    backend.asked.push(asked);
    const ofItem = asked.part === "item" ? backend.trouble.get(asked.id ?? "") : undefined;
    const trouble = backend.access ?? backend.trouble.get(asked.part) ?? ofItem;
    const response = trouble === undefined ? answer() : troubleResponse(trouble);
    for (const gate of gates) if (gate.matches(asked)) await gate.open;
    return response;
  }

  function read(
    part: Part,
    request: Request,
    id: string | null,
    answer: (asked: Asked) => Response,
  ): Promise<Response> {
    const url = new URL(request.url);
    const asked: Asked = {
      part,
      id,
      offset: Number(url.searchParams.get("offset") ?? 0),
      language: request.headers.get("Accept-Language") ?? "",
      url: `${url.pathname}${url.search}`,
      sent: null,
    };
    return reply(asked, () => answer(asked));
  }

  async function write(
    part: "draft" | "submission",
    request: Request,
    id: string,
  ): Promise<Response> {
    const sent = (await request.clone().json()) as AnnotationWriteRequest;
    return read(part, request, id, (asked) => {
      asked.sent = sent;
      const answer = backend.answerWrite?.(asked) ?? store(part, id, sent);
      return backend.losesAnswers ? HttpResponse.error() : answer;
    });
  }

  const backend: WorkspaceBackend = {
    share: Array.from({ length: count }, (_, index) => index + 1),
    taskName: "CANARY-任務甲",
    guidelineText: "CANARY-指引 第一行\n第二行",
    guidelineId: "version-1",
    guidelineFiles: [],
    asksToRead: false,
    answerFile: null,
    confirmed: new Set(),
    fileContent: (index) => new TextEncoder().encode(`CANARY-檔案 ${String(index)}`),
    outputTypes: [SINGLE_LABEL],
    itemNames: [],
    submitted: new Set(),
    stored: new Map(),
    round: "round-1",
    changeable: true,
    locks: new Map(),
    now: "2026-12-23T06:05:00.000Z",
    answerWrite: null,
    losesAnswers: false,
    access: null,
    trouble: new Map(),
    total: null,
    fields: (n) => [
      {
        name: "text",
        role: "input",
        format: "text",
        text: `CANARY-題目 ${String(n)}`,
        turns: null,
      },
    ],
    prefills: () => [],
    asked: [],
    count: (part, id) =>
      backend.asked.filter((asked) => asked.part === part && (id === undefined || asked.id === id))
        .length,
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
      http.get(`${BASE}/annotation-workspace`, ({ request }) => {
        const id = new URL(request.url).searchParams.get("datasetItemId");
        return read("frame", request, id, () => {
          const index = backend.share.findIndex((n) => idOf(n) === id);
          const opened = backend.share[Math.max(0, index)];
          const body: AnnotationWorkspaceDataResponse = {
            ...ENVELOPE,
            data: {
              taskName: backend.taskName,
              outputTypes: backend.outputTypes,
              itemNames: backend.itemNames,
              itemCount: backend.share.length,
              submittedCount: backend.share.filter((n) => backend.submitted.has(n)).length,
              guidelineText: backend.guidelineText,
              guidelineId: backend.guidelineId,
              guidelineFiles: backend.guidelineFiles,
              guidelineConfirmationRequired:
                backend.asksToRead && !backend.confirmed.has(backend.guidelineId),
              ...roundNow(request),
              currentItem:
                opened === undefined
                  ? null
                  : { datasetItemId: idOf(opened), position: Math.max(0, index) + 1 },
            },
          };
          return HttpResponse.json(body);
        });
      }),
      http.put(`${BASE}/annotation-guideline-confirmation`, async ({ request }) => {
        const { guidelineId } = (await request.clone().json()) as GuidelineConfirmationUpdate;
        return read("confirmation", request, guidelineId, () => {
          if (guidelineId !== backend.guidelineId) return troubleResponse("notFound");
          backend.confirmed.add(guidelineId);
          return HttpResponse.json({
            ...ENVELOPE,
            data: { guidelineConfirmationRequired: false },
          } satisfies GuidelineConfirmationDataResponse);
        });
      }),
      http.get(`${BASE}/annotation-guideline-files/:index`, ({ request, params }) =>
        read("file", request, String(params.index), ({ id }) => {
          const file = backend.guidelineFiles.find(({ index }) => String(index) === id);
          const version = new URL(request.url).searchParams.get("guidelineId");
          if (file === undefined || version !== backend.guidelineId)
            return troubleResponse("notFound");
          const answer = backend.answerFile?.(file.index);
          if (answer !== undefined) return answer === "gone" ? troubleResponse("notFound") : answer;
          return new HttpResponse(backend.fileContent(file.index), {
            headers: { "Content-Type": file.mediaType },
          });
        }),
      ),
      http.get(`${BASE}/annotation-workspace-items`, ({ request }) =>
        read("queue", request, null, ({ offset, language }) => {
          const limit = Number(new URL(request.url).searchParams.get("limit") ?? 20);
          const total = backend.total ?? backend.share.length;
          const hasMore = offset + limit < total;
          const body: AnnotationWorkspaceItemDataPageResponse = {
            ...ENVELOPE,
            data: {
              items: backend.share.slice(offset, offset + limit).map((n, index) =>
                rowOf(n, offset + index + 1, {
                  status: backend.submitted.has(n)
                    ? "submitted"
                    : (backend.stored.get(n)?.status ?? "pending"),
                  summary: `CANARY-${language.startsWith("en") ? "summary" : "摘要"} ${String(n)}`,
                }),
              ),
              total,
              limit,
              offset,
              hasMore,
              nextOffset: hasMore ? offset + limit : null,
              totalPages: Math.ceil(total / limit),
            },
          };
          return HttpResponse.json(body);
        }),
      ),
      http.get(`${BASE}/annotation-workspace-items/:datasetItemId`, ({ request, params }) => {
        const id = String(params.datasetItemId);
        return read("item", request, id, () => {
          const n = backend.share.find((own) => idOf(own) === id);
          if (n === undefined) return troubleResponse("notFound");
          const body: AnnotationWorkspaceItemContentDataResponse = {
            ...ENVELOPE,
            timestamp: backend.now,
            data: {
              datasetItemId: id,
              fields: backend.fields(n),
              prefills: backend.prefills(n),
              ...roundNow(request),
              answer: {
                revision: revisionOf(n),
                status: backend.stored.get(n)?.status ?? "pending",
                savedAt: backend.stored.get(n)?.savedAt ?? null,
                outputs: backend.stored.get(n)?.outputs ?? null,
                changeableAfterSubmission: backend.changeable,
                lock: backend.locks.get(n) ?? null,
              },
            },
          };
          return HttpResponse.json(body);
        });
      }),
      http.put(`${BASE}/annotation-workspace-items/:datasetItemId/annotation-draft`, (context) =>
        write("draft", context.request, String(context.params.datasetItemId)),
      ),
      http.put(
        `${BASE}/annotation-workspace-items/:datasetItemId/annotation-submission`,
        (context) => write("submission", context.request, String(context.params.datasetItemId)),
      ),
    ],
  };
  return backend;
}

/** The workspace's address for the n-th item of the run. */
export function workspaceUrl(n: number, more = ""): string {
  return `/annotation/annotation-workspace?task_id=${TASK_ID}&sample_id=${idOf(n)}&role=annotator&run_type=dry_run${more}`;
}
