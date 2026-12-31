/**
 * The annotation module's one address rule (annotation-list-shell design D7;
 * ui-design §網址參數, §進工作區與回來): it reads the list's URL, tidies it,
 * and builds the list's URL, the link into the workspace and the link back.
 * The sidebar, the dashboard (#736) and the annotation module all use it, so
 * the way back always equals the way out.
 *
 * The URL is the only place the task, the role, the annotation stage, the
 * identities and the list's four view states live. A link never carries the
 * entry mark, `notice`, the original task type or the shown sample code
 * (Hard Rule 5): the item in a workspace link is the platform's item id.
 */
import { ANNOTATION_LIST_PATH, taskDetailHref } from "./route-paths";
import {
  readPageParams,
  tidyPageSearch,
  writePageParams,
  type PageParams,
} from "./use-page-params";

/** The workspace's path, without a query string. */
export const ANNOTATION_WORKSPACE_PATH = "/annotation/annotation-workspace";

/** The acting role the URL names; it only chooses which view to read. */
export type AnnotationRole = "annotator" | "reviewer";

/**
 * The acting role a workspace's URL names. Only the workspace knows the third
 * one: a project leader settles exceptions there and has no annotation list.
 */
export type WorkspaceRole = AnnotationRole | "project_leader";

/** The annotation stage the URL names. */
export type AnnotationRunType = "dry_run" | "official_run";

/**
 * The notices a reviewer's URL can carry, one at a time: 「快速審核」 found nothing
 * left to review, or a unit was opened of an item he has to annotate first.
 */
export type ListNotice = "no_actionable_review" | "own_annotation_first";

/** The annotator's three completion states, the only ones the backend takes. */
export type AnnotatorStatus = "submitted" | "saved" | "pending";

/** The three states of a review unit, the only ones a reviewer's list is filtered by. */
export type ReviewState = "pending" | "disputed" | "finalized";

/** The four view states of the list; defaults are not written to the URL. */
export interface ListView extends PageParams {
  /** The acting role's status filter, or none: a completion state or a review state. */
  status: string | null;
  /** The search text, trimmed; empty for none. */
  q: string;
}

/** What a list URL says, after the rules of each parameter. */
export interface ListAddress {
  /** The task, or none. */
  taskId: string | null;
  /** True for the entry mark (`entry=nav`); only counts when there is no task. */
  entry: boolean;
  /** One of the notices that are known, or none. */
  notice: ListNotice | null;
  /** The acting role; the annotator for a missing or unknown value. */
  role: AnnotationRole;
  /** The annotation stage; the dry run for a missing or unknown value. */
  runType: AnnotationRunType;
  /** The annotator identity, only kept and forwarded; never sent for reading. */
  annotatorId: string | null;
  /** The reviewer identity, only kept and forwarded; never sent for reading. */
  reviewerId: string | null;
  /** The four view states. */
  view: ListView;
}

/** A list address that names a task: what a link can be built from. */
export type TaskAddress = Omit<ListAddress, "taskId" | "entry"> & {
  /** The task. */
  taskId: string;
};

const ROLES: readonly AnnotationRole[] = ["annotator", "reviewer"];
/** The three roles of the workspace. */
export const WORKSPACE_ROLES: readonly WorkspaceRole[] = [...ROLES, "project_leader"];
const RUN_TYPES: readonly AnnotationRunType[] = ["dry_run", "official_run"];
/** The annotator's completion states, in the order the filter lists them. */
export const ANNOTATOR_STATUSES: readonly AnnotatorStatus[] = ["submitted", "saved", "pending"];
/** The states of a review unit, in the order the filter lists them. */
export const REVIEW_STATES: readonly ReviewState[] = ["pending", "disputed", "finalized"];
/** The longest search, in characters (Unicode code points), without the blanks around it. */
export const SEARCH_MAX_LENGTH = 200;
const NOTICES: readonly ListNotice[] = ["no_actionable_review", "own_annotation_first"];
const ENTRY_NAV = "nav";
/** The parameter that names the item a workspace shows. */
const SAMPLE_ID = "sample_id";
/** The parameter that names the exception a project leader's workspace shows. */
const EXCEPTION_ID = "exception_id";
const PROJECT_LEADER = "project_leader";
/** The id of the block where the task detail page lists what is left to the project leader. */
export const EXCEPTION_POOL_ID = "final-exception-pool";
const EXCEPTION_POOL = `&tab=annotation-progress#${EXCEPTION_POOL_ID}`;

function readRole(value: string | null): AnnotationRole {
  return ROLES.find((role) => role === value) ?? "annotator";
}

function readRunType(value: string | null): AnnotationRunType {
  return RUN_TYPES.find((runType) => runType === value) ?? "dry_run";
}

function nonEmpty(value: string | null): string | null {
  return value === null || value === "" ? null : value;
}

/** The status the list may keep: one of the acting role's own three. */
function readStatus(value: string | null, role: AnnotationRole): string | null {
  const known: readonly string[] = role === "reviewer" ? REVIEW_STATES : ANNOTATOR_STATUSES;
  return known.find((status) => status === value) ?? null;
}

/** The search, trimmed; one that is too long counts as none (spec 04-01-S224). */
function readSearch(value: string | null): string {
  const q = (value ?? "").trim();
  return Array.from(q).length > SEARCH_MAX_LENGTH ? "" : q;
}

/**
 * Reads a list URL's query.
 *
 * @param search The URL's query; not changed.
 */
export function readListAddress(search: URLSearchParams): ListAddress {
  const taskId = nonEmpty(search.get("task_id"));
  const role = readRole(search.get("role"));
  return {
    taskId,
    entry: taskId === null && search.get("entry") === ENTRY_NAV,
    notice: NOTICES.find((notice) => notice === search.get("notice")) ?? null,
    role,
    runType: readRunType(search.get("run_type")),
    annotatorId: nonEmpty(search.get("annotator_id")),
    reviewerId: nonEmpty(search.get("reviewer_id")),
    view: {
      status: readStatus(search.get("status"), role),
      q: readSearch(search.get("q")),
      ...readPageParams(search),
    },
  };
}

/**
 * The item a workspace URL names (`datasetItemId`), or none.
 *
 * @param search The URL's query; not changed.
 */
export function readSample(search: URLSearchParams): string | null {
  return nonEmpty(search.get(SAMPLE_ID));
}

/**
 * The address of a list address that names a task, or none when it names none.
 *
 * @param address What a list URL says.
 */
export function toTaskAddress(address: ListAddress): TaskAddress | null {
  if (address.taskId === null) return null;
  return {
    taskId: address.taskId,
    notice: address.notice,
    role: address.role,
    runType: address.runType,
    annotatorId: address.annotatorId,
    reviewerId: address.reviewerId,
    view: address.view,
  };
}

/**
 * The address of a URL that names a task, or none when it names none.
 *
 * @param search The URL's query; not changed.
 */
export function readTaskAddress(search: URLSearchParams): TaskAddress | null {
  return toTaskAddress(readListAddress(search));
}

/** Writes `value` under `key`, or takes the key off when there is none. */
function setOrDelete(search: URLSearchParams, key: string, value: string | null): void {
  if (value === null) search.delete(key);
  else if (search.get(key) !== value || search.getAll(key).length > 1) search.set(key, value);
}

/** The rule for the list's own parameters; the page and page size are written by the shared helper. */
export function tidyListOwn(search: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(search);
  const read = readListAddress(search);

  if (read.taskId === null) {
    next.delete("task_id");
    setOrDelete(next, "entry", read.entry ? ENTRY_NAV : null);
  } else {
    setOrDelete(next, "task_id", read.taskId);
    setOrDelete(next, "role", read.role);
    setOrDelete(next, "run_type", read.runType);
    next.delete("entry");
  }
  setOrDelete(next, "annotator_id", read.annotatorId);
  setOrDelete(next, "reviewer_id", read.reviewerId);
  setOrDelete(next, "status", read.view.status);
  setOrDelete(next, "q", read.view.q === "" ? null : read.view.q);
  setOrDelete(
    next,
    "notice",
    read.taskId !== null && read.role === "reviewer" ? read.notice : null,
  );
  return next;
}

/** The list's own parameters of a write that changes the view: the notice goes (ui-design 「什麼時候消失」). */
export function tidyListOwnForWrite(search: URLSearchParams): URLSearchParams {
  const next = tidyListOwn(search);
  next.delete("notice");
  return next;
}

/**
 * The rule that writes `change` over the status and the search the URL holds:
 * the tidy form without the notice, defaults left out.
 *
 * @param change The status and the search to set.
 */
export function rewriteListOwn(
  change: Partial<Pick<ListView, "status" | "q">>,
): (search: URLSearchParams) => URLSearchParams {
  return (search) => {
    const next = tidyListOwnForWrite(search);
    if (change.status !== undefined) setOrDelete(next, "status", change.status);
    if (change.q !== undefined) setOrDelete(next, "q", change.q === "" ? null : change.q);
    return next;
  };
}

/**
 * The query after a change of the view: {@link rewriteListOwn}, with the given
 * page values written over the current ones.
 *
 * @param search The URL's query; not changed.
 * @param change The status, the search, the page and the page size to change.
 */
export function writeListSearch(
  search: URLSearchParams,
  { status, q, ...pages }: Partial<ListView>,
): URLSearchParams {
  return writePageParams(rewriteListOwn({ status, q })(search), {
    ...readPageParams(search),
    ...pages,
  });
}

/**
 * The tidy form of a list URL's query: with a task, `role` and `run_type` are
 * always written in full; the entry mark goes once there is a task; unknown
 * values are taken off; defaults of the four view states are left out. A
 * parameter it does not know stays where it is. Tidying twice gives the same.
 * A page past the last one is the page's own decision, not decided here.
 *
 * @param search The URL's query; not changed.
 */
export function tidyListSearch(search: URLSearchParams): URLSearchParams {
  return tidyPageSearch(search, { tidyOwn: tidyListOwn });
}

/**
 * The completion state to send for reading, or none. Only an annotator's list
 * has one; a reviewer's is {@link reviewStateFilter}.
 *
 * @param address What the URL says.
 */
export function annotatorStatusFilter(
  address: Pick<ListAddress, "role" | "view">,
): AnnotatorStatus | undefined {
  if (address.role !== "annotator") return undefined;
  return ANNOTATOR_STATUSES.find((status) => status === address.view.status);
}

/**
 * The state of a review unit to send for reading, or none. Only a reviewer's
 * list has one.
 *
 * @param address What the URL says.
 */
export function reviewStateFilter(
  address: Pick<ListAddress, "role" | "view">,
): ReviewState | undefined {
  if (address.role !== "reviewer") return undefined;
  return REVIEW_STATES.find((state) => state === address.view.status);
}

/** The parameters every link carries, after the task and the optional item. */
function contextParams(address: TaskAddress, sampleId: string | null): URLSearchParams {
  const search = new URLSearchParams({ task_id: address.taskId });
  if (sampleId !== null) search.set(SAMPLE_ID, sampleId);
  search.set("role", address.role);
  search.set("run_type", address.runType);
  if (address.annotatorId !== null) search.set("annotator_id", address.annotatorId);
  if (address.reviewerId !== null) search.set("reviewer_id", address.reviewerId);
  if (address.view.status !== null) search.set("status", address.view.status);
  if (address.view.q !== "") search.set("q", address.view.q);
  const pages: PageParams = { page: address.view.page, limit: address.view.limit };
  return writePageParams(search, pages);
}

function withQuery(path: string, search: URLSearchParams): string {
  const query = search.toString();
  return query === "" ? path : `${path}?${query}`;
}

/**
 * The list's URL for a task, in the tidy form and in one fixed order. It has
 * no entry mark and no `notice`.
 *
 * @param address The task, role, stage, identities and the four view states.
 */
export function listHref(address: TaskAddress): string {
  return withQuery(ANNOTATION_LIST_PATH, contextParams(address, null));
}

/**
 * The link into the workspace for one item; the list's rows, 「編輯」 and
 * the quick entries all use it. It has no `notice`, task type or output type.
 *
 * @param address The task, role, stage, identities and the four view states.
 * @param datasetItemId The item's platform id (`datasetItemId`, or `resumeDatasetItemId`);
 *   never the shown `sampleId`, which only looks like it.
 */
export function workspaceHref(address: TaskAddress, datasetItemId: string): string {
  return withQuery(ANNOTATION_WORKSPACE_PATH, contextParams(address, datasetItemId));
}

/** What `getNextReviewUnit` answers, as far as an address needs it. */
export interface QuickEntry {
  /** The reviewer's own membership of the task. */
  reviewerId: string;
  /** What he can review now. */
  actionable: {
    /** Items wait that he has to annotate himself first. */
    hasBlocked: boolean;
    /** The unit to go on with; none when there is nothing to review. */
    next: {
      /** The item's platform id. */
      datasetItemId: string;
      /** The membership of the annotator whose work it is. */
      annotatorId: string;
    } | null;
  };
}

/**
 * Where 「快速審核」 leads: the unit to go on with in the workspace, or the task's
 * list saying why there is none. The list and the dashboard (#736) both use it.
 *
 * @param address The task, stage, identities and the four view states.
 * @param entry What the platform found when the button was pressed.
 */
export function reviewEntryHref(address: TaskAddress, entry: QuickEntry): string {
  const { next, hasBlocked } = entry.actionable;
  if (next === null) {
    return noticeHref(address, hasBlocked ? "own_annotation_first" : "no_actionable_review");
  }
  const { annotatorId, datasetItemId } = next;
  return workspaceHref({ ...address, annotatorId, reviewerId: entry.reviewerId }, datasetItemId);
}

/** The list's URL for a reviewer's task, saying `notice`. */
function noticeHref(address: TaskAddress, notice: ListNotice): string {
  return `${listHref(address)}&${new URLSearchParams({ notice }).toString()}`;
}

/**
 * A workspace URL's query with the role and the stage written in full. Nothing
 * else is judged or taken off: the workspace does not read the list's view
 * states, it only carries them back.
 *
 * @param search The workspace URL's query; not changed.
 */
export function tidyWorkspaceSearch(search: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(search);
  setOrDelete(next, "role", readWorkspaceRole(search));
  setOrDelete(next, "run_type", readRunType(search.get("run_type")));
  return next;
}

/** The role a workspace's URL names; the annotator for a missing or unknown value. */
export function readWorkspaceRole(search: URLSearchParams): WorkspaceRole {
  return WORKSPACE_ROLES.find((role) => role === search.get("role")) ?? "annotator";
}

/** What the URL of a project leader's workspace names. */
export interface ExceptionAddress {
  /** The task. */
  taskId: string;
  /** The annotation stage. */
  runType: AnnotationRunType;
  /** The exception's platform id; null for the first one he can open. */
  exceptionId: string | null;
}

/**
 * Reads the URL of a project leader's workspace; none when it names no task.
 *
 * @param search The workspace URL's query; not changed.
 */
export function readExceptionAddress(search: URLSearchParams): ExceptionAddress | null {
  const taskId = nonEmpty(search.get("task_id"));
  if (taskId === null) return null;
  const runType = readRunType(search.get("run_type"));
  return { taskId, runType, exceptionId: nonEmpty(search.get(EXCEPTION_ID)) };
}

/**
 * The link to an exception for its project leader. Nothing links there before
 * the task detail page lists them (#1259).
 *
 * @param address The task, the stage and the exception.
 */
export function exceptionHref({ taskId, runType, exceptionId }: ExceptionAddress): string {
  const search = new URLSearchParams({ task_id: taskId, role: PROJECT_LEADER, run_type: runType });
  if (exceptionId !== null) search.set(EXCEPTION_ID, exceptionId);
  return withQuery(ANNOTATION_WORKSPACE_PATH, search);
}

/**
 * A workspace URL's query with another exception in it; nothing else changes.
 *
 * @param search The workspace URL's query; not changed.
 * @param exceptionId The exception's platform id.
 */
export function replaceException(search: URLSearchParams, exceptionId: string): URLSearchParams {
  const next = new URLSearchParams(search);
  next.set(EXCEPTION_ID, exceptionId);
  return next;
}

/** Where a project leader comes from and goes back to: the task's exceptions. */
export function exceptionPoolHref(taskId: string): string {
  return `${taskDetailHref(taskId)}${EXCEPTION_POOL}`;
}

/**
 * A workspace URL's query with another item in it. Only the item changes: every
 * other parameter keeps its value and its place, those this module does not
 * know and those with the same name too, and nothing is filled in.
 *
 * @param search The workspace URL's query; not changed.
 * @param datasetItemId The item to show (`datasetItemId`).
 */
export function replaceSample(search: URLSearchParams, datasetItemId: string): URLSearchParams {
  const next = new URLSearchParams(search);
  next.set(SAMPLE_ID, datasetItemId);
  return next;
}

/**
 * A workspace URL's query with another review unit in it: the item and the
 * annotator whose work it is change together, and nothing else does.
 *
 * @param search The workspace URL's query; not changed.
 * @param datasetItemId The item (`datasetItemId`).
 * @param annotatorId The annotator's membership.
 */
export function replaceUnit(
  search: URLSearchParams,
  datasetItemId: string,
  annotatorId: string,
): URLSearchParams {
  const next = replaceSample(search, datasetItemId);
  next.set("annotator_id", annotatorId);
  return next;
}

/**
 * The link from a workspace URL back to its list: takes the item off, keeps
 * everything else and gives the list's tidy URL. The sidebar, the redirect
 * for a task that cannot be read and the breadcrumb's second level all use it.
 *
 * @param workspaceSearch The workspace URL's query; not changed.
 * @returns The list's URL; the entry mark alone when the query names no task.
 */
export function listHrefFromWorkspace(workspaceSearch: URLSearchParams): string {
  const address = readTaskAddress(workspaceSearch);
  if (address === null)
    return withQuery(ANNOTATION_LIST_PATH, new URLSearchParams({ entry: ENTRY_NAV }));
  return listHref({ ...address, notice: null });
}

/**
 * {@link listHrefFromWorkspace} with why the reviewer is sent back. An annotator
 * is told nothing, and neither is an address without a task.
 *
 * @param workspaceSearch The workspace URL's query; not changed.
 * @param notice Why.
 */
export function listHrefWithNotice(workspaceSearch: URLSearchParams, notice: ListNotice): string {
  const address = readTaskAddress(workspaceSearch);
  if (address?.role !== "reviewer") return listHrefFromWorkspace(workspaceSearch);
  return noticeHref(address, notice);
}
