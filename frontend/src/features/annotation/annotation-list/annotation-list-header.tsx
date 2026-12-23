import type { ReactNode } from "react";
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
import type { AnnotationRole } from "@/lib/annotation-address";
import { DASHBOARD_HREF } from "@/lib/route-paths";

/** What the breadcrumb's second level shows. */
export type TrailEnd =
  | { kind: "none" }
  | { kind: "loading" }
  | {
      /** The task, with its stage. */
      kind: "task";
      /** The task's name. */
      name: string;
      /** The stage's name in the current language. */
      stage: string;
    };

/** Props of {@link AnnotationListHeader}. */
export interface AnnotationListHeaderProps {
  /** Which guide sentence goes under the title: the role's, or the one for picking a task. */
  guide: "annotator" | "reviewer" | "picker";
  /** The role of the address; it words the breadcrumb's first level. */
  role: AnnotationRole;
  /** The breadcrumb's second level. */
  end: TrailEnd;
  /** Drawn between the guide and the breadcrumb; nothing by default. */
  children?: ReactNode;
}

/**
 * The page header (annotation-list-shell ui-design §頁首與麵包屑): the one h1
 * 「標記清單」, the guide for the role, then the breadcrumb. The first level
 * links to the dashboard only when there is a second one below it; alone it
 * is the current level and has no link (spec §路由上下文與回退 第 8 條).
 */
export function AnnotationListHeader({ guide, role, end }: AnnotationListHeaderProps) {
  const { t } = useTranslation("annotationList");
  const { t: tCommon } = useTranslation("common");
  const root = tCommon(`annotation.breadcrumb.${role}`);

  return (
    <header className="flex min-w-0 flex-col gap-(--space-xs)">
      <h1 className="font-heading text-(length:--text-h2) leading-(--leading-snug) font-bold text-foreground">
        {t("title")}
      </h1>
      <p className="text-(length:--text-caption) text-muted-foreground">{t(`guide.${guide}`)}</p>
      <Breadcrumb
        aria-label={tCommon("annotation.breadcrumb.label")}
        data-testid="entry-breadcrumb"
      >
        <BreadcrumbList>
          <BreadcrumbItem>
            {end.kind === "none" ? (
              <BreadcrumbPage>{root}</BreadcrumbPage>
            ) : (
              <BreadcrumbLink asChild>
                <Link to={DASHBOARD_HREF}>{root}</Link>
              </BreadcrumbLink>
            )}
          </BreadcrumbItem>
          {end.kind === "none" ? null : (
            <>
              <BreadcrumbSeparator>›</BreadcrumbSeparator>
              <BreadcrumbItem>
                {end.kind === "loading" ? (
                  <Skeleton animation="shimmer" className="h-4 w-40" />
                ) : (
                  <BreadcrumbPage>
                    {tCommon("annotation.breadcrumb.current", { task: end.name, stage: end.stage })}
                  </BreadcrumbPage>
                )}
              </BreadcrumbItem>
            </>
          )}
        </BreadcrumbList>
      </Breadcrumb>
    </header>
  );
}
