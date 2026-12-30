/**
 * What a project leader's workspace does by itself when a read says something
 * (final-exceptions ui-design §寫入的結果, §頁面與路由): an address without an
 * exception, or with one that is settled, leads to the first he can open; when
 * there is none the page goes back to where the task lists its exceptions.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { dropWorkspace, frameKey, type WorkspaceScope } from "../annotation-workspace-cache";
import { answerItem } from "../answering/answer-blocks";
import type { QueueEdge } from "../workspace-model";
import type { NotifyWorkspace } from "../workspace-notice";
import { pageOf } from "../workspace-rules";
import { isFinal } from "../workspace-screen";
import {
  exceptionKey,
  readException,
  refusalOf,
  type ExceptionFrameAnswer,
  type ExceptionReads,
} from "./exception-reads";
import type { ExceptionStanding } from "./exception-rules";
import {
  discardException,
  discardTabExceptions,
  leaveException,
  openException,
  tellOf,
} from "./unsaved-exceptions";
import { useIsSendingException } from "./use-exception";
import type { ChangeExceptionStage, ExceptionClosure, ExceptionStage } from "./use-exception-stage";

/** What happened, and what to do it with. */
export interface ExceptionEvents {
  scope: WorkspaceScope;
  language: string;
  /** The workspace tab; what he holds is kept for it. */
  tabId: string;
  notify: NotifyWorkspace;
  stage: ExceptionStage;
  change: ChangeExceptionStage;
  reads: ExceptionReads;
  /** Why nothing may be shown any more. */
  closed: ExceptionClosure | null;
  /** The exception of the address. */
  exceptionId: string | null;
  /** The key of what is kept of it. */
  key: string;
  /** What the task's settings hold, as one string. */
  settings: string;
  /** What is kept of it is of this opening. */
  isOpen: boolean;
  /** It is among the loaded rows. */
  isListed: boolean;
  standing: ExceptionStanding;
  reach: (edge: QueueEdge) => void;
  /** Puts another exception in the address. */
  go: (exceptionId: string) => void;
}

/** Nothing of the task may be shown any more: everything of it goes, also what he had not confirmed. */
function useClosing({ scope, stage, change, tabId, closed }: ExceptionEvents) {
  const client = useQueryClient();
  const close = useCallback(
    (why: ExceptionClosure) => {
      change(() => ({ closed: why }));
      dropWorkspace(client, scope);
      discardTabExceptions(tabId);
    },
    [change, client, scope, tabId],
  );
  const isNew = closed !== null && stage.closed === null;
  useEffect(() => {
    if (isNew) close(closed);
  }, [isNew, closed, close]);
  return close;
}

/** Leads to the first exception he can open, or away when there is none. */
function useLead(events: ExceptionEvents, close: (why: ExceptionClosure) => void) {
  const { t } = useTranslation("annotationWorkspace");
  return ({ frame }: ExceptionFrameAnswer, from: string | null, isHandled: boolean) => {
    const { firstId, pendingCount } = frame;
    if (firstId === null) {
      // What is left waits for his own annotation.
      const message = t(pendingCount > 0 ? "exception.ownFirst" : "exception.notice.empty");
      const variant = pendingCount > 0 ? "error" : "info";
      close({ kind: "leave", notice: { variant, message } });
      return;
    }
    if (firstId === from) {
      events.change(() => ({ failed: from }));
      return;
    }
    if (isHandled) events.notify({ variant: "info", message: t("exception.notice.handled") });
    events.go(firstId);
  };
}

/** The address names no exception, or one that cannot be opened. */
function useLeading(events: ExceptionEvents, close: (why: ExceptionClosure) => void): void {
  const { reads, closed, exceptionId, key, change, scope, language } = events;
  const client = useQueryClient();
  const { t } = useTranslation("annotationWorkspace");
  const lead = useLead(events, close);
  const { frame, item } = reads;
  const latest = useRef({ lead, frame, exceptionId, close, t });
  latest.current = { lead, frame, exceptionId, close, t };

  const answer = closed === null && isFinal(frame) ? frame.data : undefined;
  useEffect(() => {
    if (answer !== undefined && exceptionId === null) latest.current.lead(answer, null, false);
  }, [answer, exceptionId]);

  // While his own decision is on its way, what became of the item is the result's to tell.
  const isSending = useIsSendingException(key);
  const refusal = closed === null && !item.isFetching && !isSending ? refusalOf(item) : null;
  const { error } = item;
  useEffect(() => {
    if (refusal === null) return;
    // What he held of it could not be confirmed any more.
    discardException(key);
    if (refusal === "owed") {
      const message = latest.current.t("exception.ownFirst");
      latest.current.close({ kind: "leave", notice: { variant: "error", message } });
      return;
    }
    const { exceptionId: refused } = latest.current;
    let isCurrent = true;
    // The frame may be older than what became of it.
    void latest.current.frame.refetch().then(() => {
      if (!isCurrent || latest.current.exceptionId !== refused) return;
      const now = client.getQueryState<ExceptionFrameAnswer>(frameKey(scope, language));
      if (now?.data !== undefined && now.error === null)
        latest.current.lead(now.data, refused, refusal === "handled");
      else change(() => ({ failed: refused }));
    });
    return () => {
      isCurrent = false;
    };
  }, [refusal, error, key, change, client, scope, language]);
}

/** Opens the exception once it was read for this opening. */
function useOpening(events: ExceptionEvents): void {
  const { reads, key, settings, closed, exceptionId, change, isListed, scope } = events;
  const client = useQueryClient();
  const { item, frame } = reads;
  const { outputTypes, itemNames } = frame.data?.frame ?? { outputTypes: [], itemNames: [] };
  const latest = useRef({ outputTypes, itemNames, isListed });
  latest.current = { outputTypes, itemNames, isListed };
  const hasOutputs = outputTypes.length > 0;
  const reading = closed === null && isFinal(item) && hasOutputs ? item.data : undefined;
  useEffect(() => {
    if (reading === undefined) return;
    const { content, readAt } = reading;
    const now = latest.current;
    openException(key, {
      ...{ content, readAt, settings, outputTypes: now.outputTypes },
      item: answerItem(content.item, now.itemNames),
    });
  }, [reading, key, settings]);

  // The page of the left column it is on; an exception that cannot be read has the first.
  const isWithout = item.isError && !item.isFetching;
  useEffect(() => {
    if (reading === undefined && !isWithout) return;
    const page = reading === undefined ? 0 : pageOf(reading.content.position);
    change(({ range }) => {
      if (range !== null && (reading === undefined || latest.current.isListed)) return {};
      return { range: { first: page, last: page } };
    });
  }, [reading, isWithout, change]);

  const before = useRef<{ key: string; exceptionId: string } | null>(null);
  const { taskId, role, runType } = scope;
  useEffect(() => {
    const was = before.current;
    if (was !== null && was.key !== key) {
      leaveException(was.key);
      const of = { taskId, role, runType };
      client.removeQueries({ queryKey: exceptionKey(of, was.exceptionId) });
    }
    before.current = exceptionId === null ? null : { key, exceptionId };
  }, [key, exceptionId, client, taskId, role, runType]);
}

/**
 * Finds the open exception again when the left column was read and does not have
 * it: what others settled before it moves it to another page. When it is not left
 * any more itself, he stays with what he wrote and has to read it again.
 */
function useLocating(events: ExceptionEvents, version: string | null): void {
  const { scope, exceptionId, key, isOpen, isListed, closed, change } = events;
  const client = useQueryClient();
  const isSending = useIsSendingException(key);
  const isAbsent = closed === null && isOpen && !isListed && !isSending;
  useEffect(() => {
    if (!isAbsent || version === null || exceptionId === null) return;
    const given = new AbortController();
    readException(client, scope, exceptionId, given.signal).then(
      ({ content }) => {
        if (given.signal.aborted) return;
        const page = pageOf(content.position);
        change(() => ({ range: { first: page, last: page } }));
      },
      (error: unknown) => {
        if (given.signal.aborted) return;
        const refusal = refusalOf({ isError: true, error });
        if (refusal !== "handled" && refusal !== "unknown") return;
        tellOf(key, { isChanged: true });
        change(() => ({ settled: exceptionId }));
      },
    );
    return () => {
      given.abort();
    };
  }, [isAbsent, version, exceptionId, key, client, scope, change]);
}

/** The left column: more of it near an end, and read again, once, when it and the frame count differently. */
function useColumn(events: ExceptionEvents): void {
  const { reads, stage, closed, standing, reach } = events;
  const { frame, pages } = reads;
  const totals = pages.flatMap((page) =>
    isFinal(page) && page.data ? [page.data.data.total] : [],
  );
  const isSettled =
    closed === null && isFinal(frame) && pages.length > 0 && totals.length === pages.length;
  const count = frame.data?.frame.pendingCount;
  const isAgreed = totals.every((total) => total === count);
  const latest = useRef(reads);
  latest.current = reads;
  useEffect(() => {
    if (!isSettled) return;
    if (isAgreed) stage.may.agree = true;
    else if (stage.may.agree) {
      stage.may.agree = false;
      void latest.current.frame.refetch();
      for (const page of latest.current.pages) void page.refetch();
    }
  }, [isSettled, isAgreed, stage.may]);

  const version = isSettled ? pages.map(({ dataUpdatedAt }) => dataUpdatedAt).join() : null;
  useLocating(events, version);

  const { before, after } = standing.near;
  useEffect(() => {
    if (before) reach("before");
    if (after) reach("after");
  }, [before, after, reach]);
}

/**
 * Runs every event of the workspace.
 *
 * @returns What ends it, for a write that says so.
 */
export function useExceptionEvents(events: ExceptionEvents): (why: ExceptionClosure) => void {
  const close = useClosing(events);
  useLeading(events, close);
  useOpening(events);
  useColumn(events);
  return close;
}
