import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

/** An expandable section whose state lives only here, never in the URL. */
export function FixtureSection() {
  const { t } = useTranslation("devTabFixtures");
  const [expanded, setExpanded] = useState(false);
  return (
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
  );
}
