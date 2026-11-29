import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router-dom";

import { Button } from "@/components/ui/button";

/** The URL with `changes` applied to its query (an empty value removes the parameter). */
function withQuery(pathname: string, search: string, changes: Record<string, string>): string {
  const query = new URLSearchParams(search);
  for (const [name, value] of Object.entries(changes)) {
    if (value === "") query.delete(name);
    else query.set(name, value);
  }
  const text = query.toString();
  return text === "" ? pathname : `${pathname}?${text}`;
}

/** The current page number: `page` absent or invalid reads as 1, never below 1. */
function pageOf(search: string): number {
  const page = Number(new URLSearchParams(search).get("page"));
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

/**
 * The view-state controls of the plain and task-detail fixtures (workspace-
 * tabs design D9): links that write the sub-tab `view`, the filter `q` and
 * the page `page` into the URL; an expandable section whose state lives only
 * in this component, never in the URL; and a long list so the page scrolls.
 */
export function FixtureViewControls() {
  const { t } = useTranslation("devTabFixtures");
  const { pathname, search } = useLocation();
  const [expanded, setExpanded] = useState(false);
  const query = new URLSearchParams(search);
  const page = pageOf(search);
  const none = t("view.none");
  const to = (changes: Record<string, string>) => withQuery(pathname, search, changes);

  return (
    <div className="flex flex-col gap-(--space-md)">
      <p data-testid="fixture-view-state">
        {t("view.state", {
          view: query.get("view") ?? none,
          q: query.get("q") ?? none,
          page: String(page),
        })}
      </p>
      <nav aria-label={t("view.tabs")} className="flex flex-wrap gap-(--space-md)">
        <Link to={to({ view: "overview" })}>{t("view.overview")}</Link>
        <Link to={to({ view: "members" })}>{t("view.members")}</Link>
        <Link to={to({ q: "alpha" })}>{t("view.filterAlpha")}</Link>
        <Link to={to({ page: String(Math.max(1, page - 1)) })}>{t("view.previous")}</Link>
        <Link to={to({ page: String(page + 1) })}>{t("view.next")}</Link>
      </nav>
      <div>
        <Button
          type="button"
          variant="outline"
          aria-expanded={expanded}
          onClick={() => {
            setExpanded((value) => !value);
          }}
        >
          {t("view.section")}
        </Button>
        {expanded ? <p className="mt-(--space-sm)">{t("view.sectionBody")}</p> : null}
      </div>
      <ol className="flex flex-col gap-(--space-sm)">
        {Array.from({ length: 60 }, (_, index) => (
          <li key={index}>{t("view.row", { n: String(index + 1) })}</li>
        ))}
      </ol>
    </div>
  );
}
