import { useEffect } from "react";
import { useTranslation } from "react-i18next";

/** Sets the browser title to the fixture's own name (the fixture sets it, workspace-tabs design D9). */
export function useFixtureDocumentTitle(name: string): void {
  const { t } = useTranslation("common");
  const title = t("documentTitle", { page: name });
  useEffect(() => {
    document.title = title;
  }, [title]);
}
