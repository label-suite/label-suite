import { useRef, useState, type RefObject } from "react";
import { Trans, useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

import { BlockedIdentifier, BlockedScreen } from "@/components/blocked-screen";
import {
  ANNOTATION_WORKSPACE_PATH,
  listHrefFromWorkspace,
  replaceSample,
  type TaskAddress,
} from "@/lib/annotation-address";
import { DASHBOARD_HREF } from "@/lib/route-paths";
import { cn } from "@/lib/utils";

import {
  CONTENT_PLACE,
  DRAWER_ROOM,
  GUIDE_PLACE,
  LIST_HALF,
  LIST_PLACE,
  NAVIGATION_PLACE,
  WORKSPACE_COLUMNS,
  WORKSPACE_COLUMNS_WITHOUT_GUIDE,
} from "./dimensions";
import { GuidelineColumn } from "./guideline-column";
import { GuidelineDrawer } from "./guideline-drawer";
import { GuidelineLayer } from "./guideline-layer";
import { countText } from "./numbers";
import { QuestionArea } from "./question-area";
import { SampleColumn } from "./sample-column";
import { SampleNavigation } from "./sample-navigation";
import type { AnnotationWorkspaceModel } from "./use-annotation-workspace";
import type { AnswerWrites } from "./submission/use-answer-writes";
import { useScrollRoom } from "./use-scroll-room";
import { useSampleShortcuts, type SampleShortcut } from "./use-sample-shortcuts";
import { useStickyTops } from "./use-sticky-tops";
import {
  useArrival,
  useLedOn,
  useWorkspaceFocus,
  type RetryTarget,
} from "./use-workspace-attention";
import { WorkspaceBreadcrumb, type WorkspaceTrail } from "./workspace-breadcrumb";
import { WorkspaceLoadError } from "./workspace-load-error";
import type { OpenWorkspace, WorkspaceScreen } from "./workspace-model";

/** Props of {@link AnnotationWorkspaceView}. */
export interface AnnotationWorkspaceViewProps {
  /** What the workspace's hook decided. */
  model: AnnotationWorkspaceModel;
  /** The page is about to go to the list: nothing but the skeleton is drawn. */
  leaving: boolean;
}

/** The words that name the task and the place, on the screen and for the page's title. */
interface PlaceWords {
  /** What stands in the breadcrumb. */
  trail: WorkspaceTrail;
  /** 「樣本 2 / 10」; null while the place is not known. */
  place: string | null;
  /** The page's title. */
  heading: string;
}

/** Words the breadcrumb and the page's title from the same place, so they never differ. */
function usePlaceWords(screen: WorkspaceScreen, task: TaskAddress | null): PlaceWords {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const [search] = useSearchParams();
  const name = t("pageName");
  const bare = { place: null, heading: name };
  if (screen.kind === "notFound" || screen.kind === "denied") {
    return { ...bare, trail: { kind: "none" } };
  }
  if (task === null || screen.kind === "leave" || screen.kind === "loading") {
    return { ...bare, trail: { kind: "loading" } };
  }
  const stage = t(`runStage.${task.runType}`, { ns: "common" });
  const listHref = listHrefFromWorkspace(search);
  const named = (of: string) =>
    t("annotation.breadcrumb.current", { ns: "common", task: of, stage });
  if (screen.kind === "failed") {
    return {
      ...bare,
      trail: { kind: "task", task: named(task.taskId), listHref, place: null },
    };
  }
  const place =
    screen.position === null
      ? null
      : t("place", {
          position: countText(screen.position),
          total: countText(screen.itemCount),
        });
  return {
    place,
    heading: place === null ? name : t("heading", { task: screen.taskName, stage, place }),
    trail: { kind: "task", task: named(screen.taskName), listHref, place },
  };
}

/** Props of {@link Refusal}. */
interface RefusalProps {
  /** Which of the two. */
  kind: "notFound" | "denied";
  /** The task's code as the address has it. */
  taskId: string;
  /** The page was open before: the focus goes to the title. */
  focus: boolean;
}

/** The task cannot be shown: one block with one way back, in place of everything under the breadcrumb. */
function Refusal({ kind, taskId, focus }: RefusalProps) {
  const { t } = useTranslation("annotationWorkspace");
  const { t: tCommon } = useTranslation("common");
  const denied = kind === "denied";
  return (
    <BlockedScreen
      kind={kind}
      headingLevel={2}
      focusOnMount={focus}
      title={denied ? t("denied.title") : tCommon("annotation.notFound.title")}
      description={
        denied ? (
          t("denied.description")
        ) : (
          <Trans
            t={tCommon}
            i18nKey="annotation.notFound.description"
            components={{ identifier: <BlockedIdentifier value={taskId} /> }}
          />
        )
      }
      backTo={DASHBOARD_HREF}
      backLabel={denied ? t("denied.back") : tCommon("annotation.notFound.back")}
    />
  );
}

/** Props of {@link WorkspaceColumns}. */
interface WorkspaceColumnsProps {
  /** The open workspace; null while its frame is read. */
  open: OpenWorkspace | null;
  /** The buttons the keys press. */
  buttons: Readonly<Record<SampleShortcut, RefObject<HTMLButtonElement | null>>>;
  /** Saves and submits. */
  writes: AnswerWrites;
  /** The question's title, which may get the focus. */
  questionTitle: RefObject<HTMLHeadingElement | null>;
  /** Tells that 「重試」 of a part was pressed. */
  onRetry: (target: RetryTarget) => void;
}

/** What each column shows; the skeleton of each while the frame is read. */
function columnsOf(open: OpenWorkspace | null) {
  if (open === null) {
    return {
      guide: null,
      queue: { kind: "loading" },
      question: { kind: "loading" },
      progress: null,
      itemCount: null,
      sample: "",
      canGoBack: false,
      canGoOn: false,
    } as const;
  }
  return {
    guide: {
      taskName: open.taskName,
      instructions: open.guidelineText,
      files: open.guidelines.files,
    },
    queue: open.queue,
    question: open.question,
    progress: { submitted: open.submittedCount, total: open.itemCount },
    itemCount: open.itemCount,
    sample: open.sample,
    canGoBack: open.previous !== null,
    canGoOn: open.next !== null,
  };
}

/** A part whose 「重試」 also says that it was pressed, so the focus can follow. */
function retrying<Part extends { kind: string; retry?: () => void }>(
  part: Part,
  onRetry: () => void,
): Part {
  const { retry } = part;
  if (retry === undefined) return part;
  return {
    ...part,
    retry: () => {
      onRetry();
      retry();
    },
  };
}

/**
 * The list, the question and the guidelines. Whether the guidelines are open
 * lives here, so moving on never changes it; the skeleton has the same
 * layout, so nothing jumps when the frame arrives.
 */
function WorkspaceColumns(props: WorkspaceColumnsProps) {
  const { open, buttons, writes, questionTitle, onRetry } = props;
  const [search] = useSearchParams();
  const [guideOpen, setGuideOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const shown = columnsOf(open);

  return (
    <GuidelineLayer guidelines={open?.guidelines ?? null} notify={writes.notify}>
      <div className="@container/workspace">
        <div className={guideOpen ? WORKSPACE_COLUMNS : WORKSPACE_COLUMNS_WITHOUT_GUIDE}>
          <SampleColumn
            className={cn(LIST_PLACE, guideOpen && LIST_HALF)}
            queue={retrying(shown.queue, () => {
              onRetry("queue");
            })}
            itemCount={shown.itemCount}
            current={shown.sample}
            hrefOf={(id) => `${ANNOTATION_WORKSPACE_PATH}?${replaceSample(search, id).toString()}`}
            onPick={(id) => open?.pick(id)}
          />
          <div
            data-testid="ws-content-scroll"
            className={cn(CONTENT_PLACE, DRAWER_ROOM[drawerOpen ? "open" : "closed"])}
          >
            <SampleNavigation
              className={NAVIGATION_PLACE}
              previousRef={buttons.previous}
              nextRef={buttons.next}
              canGoBack={shown.canGoBack}
              canGoOn={shown.canGoOn}
              progress={shown.progress}
              onStep={(by) => open?.step(by)}
              guideOpen={guideOpen}
              onToggleGuide={() => {
                setGuideOpen(!guideOpen);
              }}
            />
            <QuestionArea
              sample={shown.sample}
              question={retrying(shown.question, () => {
                onRetry("question");
              })}
              position={open?.position ?? null}
              writes={writes}
              buttons={buttons}
              titleRef={questionTitle}
            />
          </div>
          <GuidelineColumn className={GUIDE_PLACE} open={guideOpen} guide={shown.guide} />
        </div>
      </div>
      <GuidelineDrawer
        guide={shown.guide}
        open={drawerOpen}
        onToggle={() => {
          setDrawerOpen(!drawerOpen);
        }}
      />
    </GuidelineLayer>
  );
}

/** Whether the page showed the task, or tried to, before it turned into a refusal. */
function useWasOpen(kind: WorkspaceScreen["kind"]): boolean {
  const seen = useRef(false);
  if (kind === "open" || kind === "failed") seen.current = true;
  return seen.current;
}

/**
 * The annotation workspace (spec 04-02; annotation-workspace-open ui-design):
 * the breadcrumb, then his own list, the question and the guidelines, or one
 * block that says why there are none. It has no page header of its own; the
 * title is for screen readers.
 */
export function AnnotationWorkspaceView({ model, leaving }: AnnotationWorkspaceViewProps) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const screen: WorkspaceScreen = leaving ? { kind: "leave" } : model.screen;
  const root = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const question = useRef<HTMLHeadingElement>(null);
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const save = useRef<HTMLButtonElement>(null);
  const submit = useRef<HTMLButtonElement>(null);
  const buttons = { previous, next, save, submit };
  const { trail, place, heading } = usePlaceWords(screen, model.task);
  const words = useArrival(screen, place);
  const ask = useWorkspaceFocus(screen, { root, title, question });
  const wasOpen = useWasOpen(screen.kind);
  useStickyTops(root, bar);
  useScrollRoom(bar, "top");
  useSampleShortcuts(buttons);
  useLedOn(screen, model.ledTo, ask);

  const opening = screen.kind === "loading" || screen.kind === "leave";
  const refused = screen.kind === "notFound" || screen.kind === "denied";

  return (
    <div ref={root} data-testid="ws-root">
      <h1 ref={title} tabIndex={-1} className="sr-only">
        {heading}
      </h1>
      <p role="status" data-testid="ws-status" className="sr-only">
        {opening ? t("annotation.loading", { ns: "common" }) : words}
      </p>
      <WorkspaceBreadcrumb
        ref={bar}
        trail={trail}
        className="sticky top-(--ws-top) z-[calc(var(--z-raised)+1)]"
      />
      {screen.kind === "open" || opening ? (
        <WorkspaceColumns
          open={screen.kind === "open" ? screen : null}
          buttons={buttons}
          writes={model.writes}
          questionTitle={question}
          onRetry={ask}
        />
      ) : (
        <div className="p-(--space-md) md:p-(--space-lg)">
          {refused ? (
            <Refusal kind={screen.kind} taskId={model.task?.taskId ?? ""} focus={wasOpen} />
          ) : null}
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
          ) : null}
        </div>
      )}
    </div>
  );
}
