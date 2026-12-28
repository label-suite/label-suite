/** Words the unit's place for the breadcrumb and the page's title, so they never differ. */
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

import { listHrefFromWorkspace, type TaskAddress } from "@/lib/annotation-address";

import type { WorkspaceTrail } from "../workspace-breadcrumb";
import type { ReviewScreen } from "./review-model";
import { unitName } from "./unit-name";

/** The words that name the task and the unit, on the screen and for the page's title. */
export interface ReviewWords {
  /** 「審核作業」, the first level of the breadcrumb. */
  root: string;
  /** What stands behind it. */
  trail: WorkspaceTrail;
  /** 「審核單位 s-1 · 王小明」; null while no unit is known. */
  place: string | null;
  /** The page's title. */
  heading: string;
}

/** The words for a screen. */
export function useReviewWords(screen: ReviewScreen, task: TaskAddress | null): ReviewWords {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const [search] = useSearchParams();
  const root = t("annotation.breadcrumb.reviewer", { ns: "common" });
  const bare = { root, place: null, heading: root };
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
    return { ...bare, trail: { kind: "task", task: named(task.taskId), listHref, place: null } };
  }
  const unit = unitName(screen.title, t);
  const place = t("review.place", { unit });
  return {
    root,
    place,
    heading: t("review.heading", { task: screen.taskName, unit }),
    trail: { kind: "task", task: named(screen.taskName), listHref, place },
  };
}
