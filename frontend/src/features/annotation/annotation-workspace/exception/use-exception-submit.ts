/**
 * 「確認處置」 (final-exceptions ui-design §寫入的結果): looks at the decision
 * before it goes out, sends the snapshot on the screen, and does what its result
 * asks for. A decision belongs to its exception, not to the page: he may have
 * gone on to another one, or to another tab, before the answer comes, and then
 * the result changes its own exception only.
 */
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";

import { NEVER_GIVEN_UP } from "../../guarded-read";
import { failureOf } from "../../read-failure";
import type { WorkspaceScope } from "../annotation-workspace-cache";
import { shownPages } from "../shown-page";
import type { WorkspacePage } from "../submission/use-answer-writes";
import { useLeadTime } from "../submission/use-lead-time";
import type { WorkspaceNotice } from "../workspace-notice";
import { faultsOfCustom } from "./custom-faults";
import { dropSettled, rereadExceptions } from "./exception-cache";
import { outcomeOf } from "./exception-outcome";
import { exceptionKey, readFrame } from "./exception-reads";
import { personName } from "./exception-rules";
import { misfitOf } from "./misfit-of";
import { sendResolution, type ResolutionResult } from "./send-resolution";
import {
  beginException,
  discardException,
  endException,
  getException,
  tellOf,
  updateException,
  workspaceOf,
  writtenOf,
  type KeptException,
} from "./unsaved-exceptions";
import { useException } from "./use-exception";
import type { ExceptionClosure } from "./use-exception-stage";

/** Where a result may take him. */
export interface ResolutionPorts {
  /** Puts another exception in the address. */
  go: (exceptionId: string) => void;
  /** Nothing of the task is shown any more. */
  close: (why: ExceptionClosure) => void;
  /** Reads the exception on the page again; its refusal leads on. */
  reread: () => void;
}

/** What {@link useExceptionSubmit} needs. */
export interface ExceptionSubmitOptions {
  /** The task, the role and the stage. */
  scope: WorkspaceScope;
  /** The key of the exception he is at. */
  key: string;
  /** What is kept is of this opening. */
  isOpen: boolean;
  page: WorkspacePage;
  ports: ResolutionPorts;
}

type T = TFunction<"annotationWorkspace">;

/** What keeps the decision here: his own answer is not one, or his side does not fit. */
function problemOf(exception: KeptException): ResolutionResult | null {
  const { content, outputTypes, action } = exception;
  const written = writtenOf(exception);
  if (written !== null && written.errors.length > 0)
    return { kind: "invalid", errors: written.errors };
  if (action === null) return null;
  const [code] = outcomeOf(content, outputTypes, action, written?.answer ?? null)?.misfits ?? [];
  return code === undefined ? null : { kind: "misfit", code };
}

/** What is told of a result; null for one the page shows by itself. */
function noticeOf(result: ResolutionResult, of: KeptException, t: T): WorkspaceNotice | null {
  switch (result.kind) {
    case "stands": {
      const message = t("exception.notice.done");
      const isOwed = result.nextId === null && result.hasBlocked;
      const more = isOwed ? { description: t("exception.ownFirst") } : {};
      return { variant: "success", message, ...more };
    }
    case "changed":
      return { variant: "error", message: t("exception.notice.changed") };
    case "entitiesChanged":
      return { variant: "error", message: t("exception.notice.entitiesChanged") };
    case "invalid":
      return { variant: "warning", ...faultsOfCustom(result.errors, of, t).notice };
    case "tooLarge":
      return { variant: "error", message: t("notice.tooLarge") };
    case "unsure":
      return { variant: "error", message: t("notice.unsure"), traceId: result.traceId };
    default:
      return null;
  }
}

/** A notice about an exception he has left begins with its name. */
function named(notice: WorkspaceNotice, { content }: KeptException, t: T): WorkspaceNotice {
  const { sampleId: sample, annotator } = content;
  const place = t("exception.place", { sample, annotator: personName(annotator, t) });
  return { ...notice, message: t("review.notice.of", { place, message: notice.message }) };
}

/**
 * Takes a result into what is kept and what was read of the exception, before
 * anything is told: the page that sent it may be gone by now.
 */
async function settle(
  client: QueryClient,
  scope: WorkspaceScope,
  key: string,
  { content, action }: KeptException,
  result: ResolutionResult,
): Promise<void> {
  if (result.kind === "stands")
    await dropSettled(client, scope, content, action, result.pendingCount);
  if (result.kind === "entitiesChanged") {
    const queryKey = exceptionKey(scope, content.exceptionId);
    // A reading that began before may be older than this one and come after it.
    await client.cancelQueries({ queryKey, exact: true });
    if (client.getQueryState(queryKey) !== undefined) client.setQueryData(queryKey, result.reading);
  }
  endException(key);
  if (result.kind === "stands") discardException(key);
  else if (result.kind === "entitiesChanged") updateException(key, result.reading);
  else if (result.kind === "changed") tellOf(key, { isChanged: true });
  else if (result.kind === "misfit") tellOf(key, { misfit: result.code });
  else if (result.kind === "invalid") tellOf(key, { faults: result.errors });
}

/** Does what a result asks of the workspace. */
function follow(
  result: ResolutionResult,
  notice: WorkspaceNotice | null,
  { go, close, reread }: ResolutionPorts,
  t: T,
): void {
  if (result.kind === "stands") {
    if (result.nextId !== null) go(result.nextId);
    // What he is told is told where he comes to.
    else close({ kind: "leave", notice });
  } else if (result.kind === "owed")
    close({ kind: "leave", notice: { variant: "error", message: t("exception.ownFirst") } });
  else if (result.kind === "denied") close({ kind: "denied" });
  else if (result.kind === "gone") reread();
}

/** What the page has by now for telling a result. */
interface Told extends Pick<ExceptionSubmitOptions, "page" | "ports"> {
  t: T;
  shared: TFunction<"common">;
}

/** Tells a result where he still is at the exception, and does what it asks for. */
function reportHere(
  result: ResolutionResult,
  sent: KeptException,
  { page, ports, t }: Told,
  onBlocked: () => void,
): void {
  const notice = noticeOf(result, sent, t);
  const isLast = result.kind === "stands" && result.nextId === null;
  if (notice !== null && !isLast) page.notify(notice);
  follow(result, notice, ports, t);
  if (result.kind === "misfit" || result.kind === "invalid") onBlocked();
}

/** The same for an exception he has left: it never takes him away from where he is. */
function reportElsewhere(
  result: ResolutionResult,
  sent: KeptException,
  { page, ports, t, shared }: Told,
  isOfPage: boolean,
): void {
  // At the exception the sentence stands under the decisions themselves.
  const notice: WorkspaceNotice | null =
    result.kind === "misfit"
      ? { variant: "warning", message: misfitOf(sent, result.code, shared) }
      : noticeOf(result, sent, t);
  if (notice !== null) page.notify(named(notice, sent, t));
  if (isOfPage && result.kind === "denied") ports.close({ kind: "denied" });
}

/** How many decisions of each tab's task and stage were stored, as far as their answers came. */
const stored = new Map<string, number>();

/**
 * Where a decision leads to was found out when it was stored. When another one
 * was answered while it was on its way, that may be settled by now, so it is
 * asked for again. So it is before he is sent away because nothing is left: the
 * task may have been published again since, and the new round has exceptions of
 * its own. When asking fails, what the decision said holds.
 */
async function broughtUpToDate(
  client: QueryClient,
  scope: WorkspaceScope,
  result: ResolutionResult,
): Promise<ResolutionResult> {
  if (result.kind !== "stands") return result;
  try {
    const { firstId, pendingCount } = await readFrame(client, scope, NEVER_GIVEN_UP);
    const hasBlocked = pendingCount > 0 && firstId === null;
    return { ...result, nextId: firstId, pendingCount, hasBlocked };
  } catch (error: unknown) {
    return failureOf(error) === "pending" ? { kind: "ended" } : result;
  }
}

/** The results after which what was read of the workspace is out of date. */
const MOVES_ON: readonly ResolutionResult["kind"][] = ["stands", "changed", "gone"];

/**
 * The page that shows each tab's task and stage now. A result goes to it and not
 * to the page that asked: he may have left the tab and opened it again before
 * the answer came, and nothing else would take him on from what is settled.
 */
const { useShown, shownNow } = shownPages<ExceptionSubmitOptions>();

/**
 * Confirms the decision on the exception on the page.
 *
 * @returns Called when 「確認處置」 is pressed; it is given what to do when
 *   something about the decision itself keeps it.
 */
export function useExceptionSubmit(
  options: ExceptionSubmitOptions,
): (onBlocked: () => void) => void {
  const { scope, key, isOpen } = options;
  const client = useQueryClient();
  const { i18n } = useTranslation("annotationWorkspace");
  const exception = useException(key);
  useLeadTime(isOpen ? (exception?.clock ?? null) : null);

  const latest = useRef(options);
  latest.current = options;
  const workspace = workspaceOf(key);
  useShown(workspace, latest);

  return useCallback(
    (onBlocked) => {
      const drawn = getException(key);
      if (drawn === null || drawn.isChanged) return;
      const problem = problemOf(drawn);
      if (problem?.kind === "misfit") tellOf(key, { misfit: problem.code });
      if (problem?.kind === "invalid") tellOf(key, { faults: problem.errors });
      // The language may be another one once the answer comes.
      const words = () => ({
        t: i18n.getFixedT(i18n.language, "annotationWorkspace"),
        shared: i18n.getFixedT(i18n.language, "common"),
      });
      if (problem !== null) {
        const { page } = latest.current;
        const notice = noticeOf(problem, drawn, words().t);
        if (notice !== null) page.notify(notice);
        onBlocked();
        return;
      }
      const sent = beginException(key);
      if (sent === null) return;
      const before = stored.get(workspace) ?? 0;
      void sendResolution(client, scope, sent).then(async (answered) => {
        const others = stored.get(workspace) ?? 0;
        if (answered.kind === "stands") stored.set(workspace, others + 1);
        const isLast = answered.kind === "stands" && answered.nextId === null;
        const result =
          others === before && !isLast ? answered : await broughtUpToDate(client, scope, answered);
        await settle(client, scope, key, sent, result);
        // Nothing of him is to be told or shown any more.
        if (result.kind === "ended") return;
        // The page that asked may be gone, and the tab may have been opened again since.
        const now = shownNow(workspace);
        const told = { ...(now ?? latest.current), ...words() };
        if (now?.key === key) reportHere(result, sent, told, onBlocked);
        else reportElsewhere(result, sent, told, now !== null);
        if (MOVES_ON.includes(result.kind)) rereadExceptions(client, scope);
      });
    },
    [client, scope, key, workspace, i18n],
  );
}
