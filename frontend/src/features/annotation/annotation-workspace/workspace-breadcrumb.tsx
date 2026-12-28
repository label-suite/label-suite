import { useLayoutEffect, useRef, useState, type Ref, type RefObject } from "react";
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

/** Whether there is more of the trail than fits; the name of an annotator can be longer than a phone. */
function useIsLonger(trail: RefObject<HTMLElement | null>, place: string | null): boolean {
  const [isLonger, setIsLonger] = useState(false);
  useLayoutEffect(() => {
    const element = trail.current;
    if (element === null) return;
    const measure = () => {
      setIsLonger(element.scrollWidth > element.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [trail, place]);
  return isLonger;
}

/**
 * The bar at the top of the workspace (annotation-workspace-open ui-design
 * §麵包屑). The place is always whole: when there is no room, the task's name
 * is cut, and its hover title has all of it. A place that is longer than the
 * bar itself is scrolled to, and never widens the page
 * (annotation-review-unit ui-design §版面與控制項對照).
 */
export function WorkspaceBreadcrumb({
  root: given,
  trail,
  ref,
  className,
}: WorkspaceBreadcrumbProps) {
  const { t } = useTranslation("common");
  const root = given ?? t("annotation.breadcrumb.annotator");
  const nav = useRef<HTMLElement>(null);
  const isLonger = useIsLonger(nav, trail.kind === "task" ? trail.place : null);

  return (
    <div
      ref={ref}
      data-testid="ws-crumb-bar"
      className={cn("border-b border-border bg-card px-(--space-md) py-2.5", className)}
    >
      <Breadcrumb
        ref={nav}
        aria-label={t("annotation.breadcrumb.label")}
        data-testid="entry-breadcrumb"
        tabIndex={isLonger ? 0 : undefined}
        // The room around it is for the focus rings, which a box that scrolls cuts off.
        className="-m-1 overflow-x-auto p-1 [scrollbar-width:none] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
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
              <BreadcrumbItem className="min-w-12 shrink">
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
