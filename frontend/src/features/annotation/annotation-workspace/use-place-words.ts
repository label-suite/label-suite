/** Words the workspace's place for the breadcrumb and the page's title. */
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";

import { listHrefFromWorkspace, type TaskAddress } from "@/lib/annotation-address";

import { countText } from "./numbers";
import type { WorkspaceTrail } from "./workspace-breadcrumb";
import type { WorkspaceScreen } from "./workspace-model";

/** The words that name the task and the place, on the screen and for the page's title. */
export interface PlaceWords {
  /** What stands in the breadcrumb. */
  trail: WorkspaceTrail;
  /** 「樣本 2 / 10」; null while the place is not known. */
  place: string | null;
  /** The page's title. */
  heading: string;
}

/** Words the breadcrumb and the page's title from the same place, so they never differ. */
export function usePlaceWords(screen: WorkspaceScreen, task: TaskAddress | null): PlaceWords {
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
