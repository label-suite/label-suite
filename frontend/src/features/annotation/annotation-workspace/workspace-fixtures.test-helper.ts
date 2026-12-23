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
  AnnotationWorkspaceDataResponse,
  AnnotationWorkspaceItemContentDataResponse,
  AnnotationWorkspaceItemData,
  AnnotationWorkspaceItemDataPageResponse,
  AnnotationWorkspaceOutputTypeData,
  AnnotationWorkspacePrefillData,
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

/** Which of the three reads. */
export type Part = "frame" | "queue" | "item";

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
}

/** How a read is refused or fails. */
export type Trouble = "notFound" | "denied" | "broken" | "signedOut";

function troubleResponse(trouble: Trouble): Response {
  if (trouble === "notFound") return errorResponse("NOT_FOUND", 404);
  if (trouble === "denied") return errorResponse("PERMISSION_DENIED", 403);
  if (trouble === "signedOut") return errorResponse("AUTH_REQUIRED", 401);
  return errorResponse("INTERNAL_ERROR", 500);
}

/** The stand-in: change it at any time, and the next request is answered accordingly. */
export interface WorkspaceBackend {
  /** The run's numbers of his own items, in the list's order. */
  share: number[];
  /** What the frame says besides the share. */
  taskName: string;
  guidelineText: string;
  outputTypes: AnnotationWorkspaceOutputTypeData[];
  itemNames: string[];
  /** The run's numbers he has submitted. */
  submitted: Set<number>;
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
  fields: [{ key: "label_options", kind: "label_list", dimensionKeys: null }],
  settings: { label_options: [{ name: "positive", color: "#10B981" }] },
};

/** A share of `count` items, numbered from 1. */
export function workspaceBackend(count: number): WorkspaceBackend {
  const gates: { matches: (asked: Asked) => boolean; open: Promise<void> }[] = [];

  /** Records the request, words the answer now, and gives it when no gate holds it any more. */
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
    };
    return reply(asked, () => answer(asked));
  }

  const backend: WorkspaceBackend = {
    share: Array.from({ length: count }, (_, index) => index + 1),
    taskName: "CANARY-任務甲",
    guidelineText: "CANARY-指引 第一行\n第二行",
    outputTypes: [SINGLE_LABEL],
    itemNames: [],
    submitted: new Set(),
    access: null,
    trouble: new Map(),
    total: null,
    fields: (n) => [
      { name: "text", role: "input", format: "text", text: `CANARY-題目 ${String(n)}` },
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
              currentItem:
                opened === undefined
                  ? null
                  : { datasetItemId: idOf(opened), position: Math.max(0, index) + 1 },
            },
          };
          return HttpResponse.json(body);
        });
      }),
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
                  status: backend.submitted.has(n) ? "submitted" : "pending",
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
            data: { datasetItemId: id, fields: backend.fields(n), prefills: backend.prefills(n) },
          };
          return HttpResponse.json(body);
        });
      }),
    ],
  };
  return backend;
}

/** The workspace's address for the n-th item of the run. */
export function workspaceUrl(n: number, more = ""): string {
  return `/annotation/annotation-workspace?task_id=${TASK_ID}&sample_id=${idOf(n)}&role=annotator&run_type=dry_run${more}`;
}
