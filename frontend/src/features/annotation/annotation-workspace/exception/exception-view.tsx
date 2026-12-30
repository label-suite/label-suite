import { useEffect, useRef, type RefObject } from "react";
import { useTranslation } from "react-i18next";

import { useSampleShortcuts, type SampleShortcut } from "../use-sample-shortcuts";
import { useScrollRoom } from "../use-scroll-room";
import { useStickyTops } from "../use-sticky-tops";
import {
  useArrival,
  useWasOpen,
  useWorkspaceFocus,
  type AttentionScreen,
} from "../use-workspace-attention";
import { WorkspaceBreadcrumb } from "../workspace-breadcrumb";
import { WorkspaceLoadError } from "../workspace-load-error";
import type { NotifyWorkspace } from "../workspace-notice";
import { WorkspaceRefusal } from "../workspace-refusal";
import { ExceptionColumns } from "./exception-columns";
import type { ExceptionScreen } from "./exception-model";
import { useException } from "./use-exception";
import { useExceptionWords } from "./use-exception-words";
import type { ExceptionWorkspaceModel } from "./use-exceptions";

/** Props of {@link ExceptionView}. */
export interface ExceptionViewProps {
  /** What the workspace's hook decided. */
  model: ExceptionWorkspaceModel;
  /** Shows a notice. */
  notify: NotifyWorkspace;
}

/** The screen as the focus and the status line go by it. */
function attentionOf(screen: ExceptionScreen): AttentionScreen {
  if (screen.kind !== "open") return screen;
  const { exception, queue, exceptionId } = screen;
  return {
    kind: "open",
    sample: exceptionId ?? "",
    question: exception.kind === "ready" ? { kind: "ready", confirmed: true } : exception,
    queue,
  };
}

/** Takes the focus to the name of an exception he has come to; the first one leaves it where it is. */
function useNameFocus(screen: ExceptionScreen, title: RefObject<HTMLElement | null>): void {
  const isThere = screen.kind === "open" && screen.exception.kind === "ready";
  const shown = isThere ? screen.exceptionId : null;
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (shown === null || shown === last.current) return;
    const hasMoved = last.current !== null;
    last.current = shown;
    if (hasMoved) title.current?.focus({ preventScroll: true });
  }, [shown, title]);
}

/** Takes the focus to the name once it was read again: 「重新載入」 is gone with what it was for. */
function useReloadFocus(screen: ExceptionScreen, title: RefObject<HTMLElement | null>): void {
  const key =
    screen.kind === "open" && screen.exception.kind === "ready" ? screen.exception.key : "";
  const isChanged = useException(key)?.isChanged ?? false;
  const before = useRef({ key, isChanged });
  useEffect(() => {
    const was = before.current;
    before.current = { key, isChanged };
    if (was.key === key && was.isChanged && !isChanged) title.current?.focus();
  }, [key, isChanged, title]);
}

/** The buttons the keys press: nothing here is saved or sent with a key, only kept from the browser. */
function useButtons(): Readonly<Record<SampleShortcut, RefObject<HTMLButtonElement | null>>> {
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  const submit = useRef<HTMLButtonElement>(null);
  return { previous, next, save, submit };
}

/**
 * A project leader's workspace (spec 04-02 §例外處置畫面的外殼; final-exceptions
 * ui-design §例外處置): the breadcrumb, then what is left to him, the open one
 * and the guidelines, or one block that says why there are none. It is laid out
 * as a reviewer's is and shares its parts.
 */
export function ExceptionView({ model, notify }: ExceptionViewProps) {
  const { screen, task } = model;
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const root = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const name = useRef<HTMLHeadingElement>(null);
  const buttons = useButtons();
  const { root: crumb, trail, place, heading } = useExceptionWords(screen, task);
  const attention = attentionOf(screen);
  const words = useArrival(attention, place);
  const ask = useWorkspaceFocus(attention, { root, title, question: name });
  useNameFocus(screen, name);
  useReloadFocus(screen, name);
  const wasOpen = useWasOpen(screen.kind);
  useStickyTops(root, bar);
  useScrollRoom(bar, "top");
  useSampleShortcuts(buttons);

  const isOpening = screen.kind === "loading" || screen.kind === "leave";
  return (
    <div ref={root} data-testid="ws-root">
      <h1 ref={title} tabIndex={-1} className="sr-only">
        {heading}
      </h1>
      <p role="status" data-testid="ws-status" className="sr-only">
        {isOpening ? t("annotation.loading", { ns: "common" }) : words}
      </p>
      <WorkspaceBreadcrumb
        ref={bar}
        root={crumb}
        trail={trail}
        className="sticky top-(--ws-top) z-[calc(var(--z-raised)+1)]"
      />
      {screen.kind === "open" || isOpening ? (
        <ExceptionColumns
          open={screen.kind === "open" ? screen : null}
          titleRef={name}
          onRetry={ask}
          onConfirm={model.confirm}
          {...{ buttons, notify }}
        />
      ) : (
        <div className="p-(--space-md) md:p-(--space-lg)">
          {screen.kind === "failed" ? (
            <WorkspaceLoadError
              title={t("loadError.title")}
              description={t("loadError.description")}
              retrying={screen.retrying}
              onRetry={() => {
                ask("page");
                screen.retry();
              }}
            />
          ) : (
            <WorkspaceRefusal kind={screen.kind} taskId={task?.taskId ?? ""} focus={wasOpen} />
          )}
        </div>
      )}
    </div>
  );
}
