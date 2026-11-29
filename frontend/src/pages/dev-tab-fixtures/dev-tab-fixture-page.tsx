import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useMatches, useParams } from "react-router-dom";

import { reportBlocked, reportTaskName } from "@/features/app-shell";

import { DevTabCatalog } from "./dev-tab-catalog";
import { FixtureBlocked } from "./fixture-blocked";
import type { FixtureKind } from "./fixture-kind";
import { useFixtureTask } from "./fixture-store";
import { FixtureUnsaved } from "./fixture-unsaved";
import { FixtureViewControls } from "./fixture-view-controls";

/** Props of {@link DevTabFixturePage}. */
export interface DevTabFixturePageProps {
  /** Which fixture the route draws. */
  kind: FixtureKind;
}

const TASK_KINDS: readonly FixtureKind[] = ["detail", "workspace", "analysis"];
const KIND_NAME_KEYS: Partial<Record<FixtureKind, string>> = {
  detail: "workspaceTabs.kindName.taskDetail",
  workspace: "workspaceTabs.kindName.annotationWorkspace",
  analysis: "workspaceTabs.kindName.datasetAnalysisDetail",
};

/** The page-name key the route declares, for a fixture without a task. */
function useDeclaredTitleKey(): string {
  const handle: unknown = useMatches().at(-1)?.handle;
  if (typeof handle !== "object" || handle === null || !("workspaceTab" in handle)) return "";
  const declared: unknown = handle.workspaceTab;
  if (typeof declared !== "object" || declared === null || !("title" in declared)) return "";
  return typeof declared.title === "string" ? declared.title : "";
}

/** Sets the browser title to the fixture's own name (the fixture sets it, design D9). */
function useDocumentTitle(name: string): void {
  const { t } = useTranslation("common");
  const title = t("documentTitle", { page: name });
  useEffect(() => {
    document.title = title;
  }, [title]);
}

/** Props of {@link FixtureBody}. */
interface FixtureBodyProps {
  /** Which fixture. */
  kind: FixtureKind;
  /** The heading text. */
  heading: string;
}

/** The fixture's content: heading, the unsaved sample or the view controls. */
function FixtureBody({ kind, heading }: FixtureBodyProps) {
  useDocumentTitle(heading);
  return (
    <div className="flex flex-col gap-(--space-lg) p-(--space-lg) md:p-(--space-2xl)">
      <h1 className="text-(length:--text-h1) font-bold">{heading}</h1>
      {kind === "workspace" || kind === "taskNew" ? <FixtureUnsaved /> : null}
      {kind === "plain" || kind === "detail" ? <FixtureViewControls /> : null}
    </div>
  );
}

/** A fixture about one sample task: reads it, reports its name, or shows the blocked screen. */
function TaskFixture({ kind }: DevTabFixturePageProps) {
  const { t } = useTranslation(["devTabFixtures", "appShell"]);
  const { taskId = "" } = useParams();
  const { data } = useFixtureTask(taskId);

  useEffect(() => {
    if (data === undefined) return;
    if (data.kind !== "visible") return;
    reportBlocked(false);
    reportTaskName(data.nameUnavailable ? "unavailable" : { zh: data.task.zh, en: data.task.en });
  }, [data]);

  if (data === undefined) {
    return (
      <p role="status" className="p-(--space-lg)">
        {t("view.loading")}
      </p>
    );
  }
  if (data.kind !== "visible") return <FixtureBlocked kind={data.kind} taskId={taskId} />;
  const kindName = t(KIND_NAME_KEYS[kind] ?? "", { ns: "appShell" });
  const name = data.nameUnavailable ? taskId : (data.task.zh ?? data.task.en ?? taskId);
  return <FixtureBody kind={kind} heading={`${kindName} ${name}`} />;
}

/** A fixture without a task: named by its route's declared page name. */
function PageFixture({ kind }: DevTabFixturePageProps) {
  const { t } = useTranslation("appShell");
  const heading = t(useDeclaredTitleKey());
  return <FixtureBody kind={kind} heading={heading} />;
}

/**
 * The workspace-tab fixtures (workspace-tabs design D9): one page component
 * drawn by the route's fixture kind. Development only; never in a
 * production build.
 */
export function DevTabFixturePage({ kind }: DevTabFixturePageProps) {
  if (kind === "catalog") return <DevTabCatalog />;
  if (TASK_KINDS.includes(kind)) return <TaskFixture kind={kind} />;
  return <PageFixture kind={kind} />;
}
