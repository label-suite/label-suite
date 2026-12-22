import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useMatches, useParams } from "react-router";

import { reportBlocked, reportTaskName } from "@/features/app-shell";

import { DevTabCatalog } from "./dev-tab-catalog";
import { FixtureBlocked } from "./fixture-blocked";
import { FixtureItemList } from "./fixture-item-list";
import { FixtureItemWorkspace } from "./fixture-item-workspace";
import type { FixtureKind } from "./fixture-kind";
import { useFixtureTask } from "./fixture-store";
import { FixtureUnsaved } from "./fixture-unsaved";
import { FixtureViewControls } from "./fixture-view-controls";
import { useFixtureDocumentTitle } from "./use-fixture-document-title";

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

/** Props of {@link FixtureBody}. */
interface FixtureBodyProps {
  /** Which fixture. */
  kind: FixtureKind;
  /** The heading text. */
  heading: string;
}

/** The fixture's content: heading, the unsaved sample or the view controls. */
function FixtureBody({ kind, heading }: FixtureBodyProps) {
  useFixtureDocumentTitle(heading);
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
    reportTaskName(data.nameUnavailable ? "unavailable" : { name: data.task.name });
  }, [data]);

  if (data === undefined) {
    return (
      <p role="status" className="p-(--space-lg)">
        {t("view.loading")}
      </p>
    );
  }
  if (data.kind !== "visible") {
    // The role is in the workspace's address: without it there is no such workspace (07-02-S86).
    const blocked = kind === "workspace" ? "notFound" : data.kind;
    return <FixtureBlocked kind={blocked} taskId={taskId} />;
  }
  const kindName = t(KIND_NAME_KEYS[kind] ?? "", { ns: "appShell" });
  const name = data.nameUnavailable ? taskId : data.task.name;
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
  if (kind === "itemList") return <FixtureItemList />;
  if (kind === "itemWorkspace") return <FixtureItemWorkspace />;
  if (TASK_KINDS.includes(kind)) return <TaskFixture kind={kind} />;
  return <PageFixture kind={kind} />;
}
