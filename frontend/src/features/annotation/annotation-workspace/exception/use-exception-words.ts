/** Words the exception's place for the breadcrumb and the page's title, so they never differ. */
import { useTranslation } from "react-i18next";

import { exceptionPoolHref, type ExceptionAddress } from "@/lib/annotation-address";

import type { WorkspaceTrail } from "../workspace-breadcrumb";
import type { ExceptionScreen, ExceptionTitle } from "./exception-model";
import { personName } from "./exception-rules";

/** The words that name the task and the exception, on the screen and for the page's title. */
export interface ExceptionWords {
  /** 「例外處置」, the first level of the breadcrumb. */
  root: string;
  /** What stands behind it. */
  trail: WorkspaceTrail;
  /** 「例外項目 s-1 · 王小明」; null while it is not known. */
  place: string | null;
  /** The page's title. */
  heading: string;
}

/** The words for a screen. */
export function useExceptionWords(
  screen: ExceptionScreen,
  task: ExceptionAddress | null,
): ExceptionWords {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const root = t("exception.documentName");
  const bare = { root, place: null, heading: root };
  if (screen.kind === "notFound" || screen.kind === "denied")
    return { ...bare, trail: { kind: "none" } };
  if (task === null || screen.kind === "leave" || screen.kind === "loading")
    return { ...bare, trail: { kind: "loading" } };
  const stage = t(`runStage.${task.runType}`, { ns: "common" });
  const named = (of: string) =>
    t("annotation.breadcrumb.current", { ns: "common", task: of, stage });
  const listHref = exceptionPoolHref(task.taskId);
  if (screen.kind === "failed")
    return { ...bare, trail: { kind: "task", task: named(task.taskId), listHref, place: null } };
  const placeOf = ({ sampleId, annotator }: ExceptionTitle) =>
    t("exception.place", { sample: sampleId, annotator: personName(annotator, t) });
  const place = screen.title === null ? null : placeOf(screen.title);
  return {
    root,
    place,
    heading: place === null ? root : t("exception.heading", { task: screen.taskName, place }),
    trail: { kind: "task", task: named(screen.taskName), listHref, place },
  };
}
