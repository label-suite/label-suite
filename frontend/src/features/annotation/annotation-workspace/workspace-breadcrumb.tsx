import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { DASHBOARD_HREF } from "@/lib/route-paths";

/** What stands behind the breadcrumb's first level. */
export type WorkspaceTrail =
  | {
      /** Nothing: the task cannot be shown, so not even a link leads to it. */
      kind: "none";
    }
  | { kind: "loading" }
  | {
      kind: "task";
      /** 「任務（試標）」; the task's code when its name is not known. */
      task: string;
      /** The task's list. */
      listHref: string;
      /** 「樣本 2 / 10」; null while the place is not known. */
      place: string | null;
    };

/** Props of {@link WorkspaceBreadcrumb}. */
export interface WorkspaceBreadcrumbProps {
  /** The first level; 「標記作業」 when it is left out. */
  root?: string;
  /** What stands behind the first level. */
  trail: WorkspaceTrail;
  /** The bar, for the page that puts the columns under it. */
  ref?: Ref<HTMLDivElement>;
  /** Extra classes, for its place in the layout. */
  className?: string;
}

/**
 * The bar at the top of the workspace (annotation-workspace-open ui-design
 * §麵包屑). The place is always whole: when there is no room, only the task's
 * name is cut, and its hover title has all of it.
 */
export function WorkspaceBreadcrumb({
  root: given,
  trail,
  ref,
  className,
}: WorkspaceBreadcrumbProps) {
  const { t } = useTranslation("common");
  const root = given ?? t("annotation.breadcrumb.annotator");

  return (
    <div
      ref={ref}
      data-testid="ws-crumb-bar"
      className={cn("border-b border-border bg-card px-(--space-md) py-2.5", className)}
    >
      <Breadcrumb aria-label={t("annotation.breadcrumb.label")} data-testid="entry-breadcrumb">
        <BreadcrumbList>
          <BreadcrumbItem>
            {trail.kind === "none" ? (
              <BreadcrumbPage>{root}</BreadcrumbPage>
            ) : (
              <BreadcrumbLink asChild>
                <Link to={DASHBOARD_HREF}>{root}</Link>
              </BreadcrumbLink>
            )}
          </BreadcrumbItem>
          {trail.kind === "none" ? null : (
            <>
              <BreadcrumbSeparator>›</BreadcrumbSeparator>
              <BreadcrumbItem className="min-w-0 shrink">
                {trail.kind === "loading" ? (
                  <Skeleton className="h-4 w-40" />
                ) : (
                  <BreadcrumbLink asChild className="block min-w-0 truncate">
                    <Link to={trail.listHref} title={trail.task}>
                      {trail.task}
                    </Link>
                  </BreadcrumbLink>
                )}
              </BreadcrumbItem>
            </>
          )}
          {trail.kind === "loading" || (trail.kind === "task" && trail.place !== null) ? (
            <>
              <BreadcrumbSeparator>›</BreadcrumbSeparator>
              <BreadcrumbItem className="has-[[aria-current=page]]:shrink-0">
                {trail.kind === "loading" ? (
                  <Skeleton className="h-4 w-20" />
                ) : (
                  <BreadcrumbPage>{trail.place ?? ""}</BreadcrumbPage>
                )}
              </BreadcrumbItem>
            </>
          ) : null}
        </BreadcrumbList>
      </Breadcrumb>
    </div>
  );
}
