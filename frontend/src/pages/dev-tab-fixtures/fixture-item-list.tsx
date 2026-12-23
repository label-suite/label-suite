import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";

import { ITEM_COUNT, ITEM_TASK_ID, itemHref } from "./fixture-items";
import { FixtureRows } from "./fixture-rows";
import {
  holdFixtureReads,
  releaseFixtureReads,
  restoreFixtureTask,
  revokeFixtureTask,
} from "./fixture-store";
import { useFixtureDocumentTitle } from "./use-fixture-document-title";

/**
 * The item list fixture (workspace-tab-content design D7), the place the item
 * workspace is opened from and goes back to: links to the items of one task,
 * to the same item without a mode and with an unknown one, and to a task that
 * does not exist, with the controls of that task. The links are at the end of
 * a long page, so the list can be left while scrolled.
 */
export function FixtureItemList() {
  const { t } = useTranslation("devTabFixtures");
  const heading = t("pageName.itemList");
  useFixtureDocumentTitle(heading);
  const links = [
    ...Array.from({ length: ITEM_COUNT }, (_, index) => ({
      to: itemHref(index + 1),
      label: t("items.open", { task: ITEM_TASK_ID, n: String(index + 1) }),
    })),
    { to: itemHref(5, ITEM_TASK_ID, null), label: t("items.openWithoutRole") },
    { to: itemHref(5, ITEM_TASK_ID, "nobody"), label: t("items.openUnknownRole") },
    { to: itemHref(1, "T-9999"), label: t("items.openMissing") },
  ];
  const controls = [
    {
      label: `${t("catalog.revoke")} ${ITEM_TASK_ID}`,
      press: () => {
        revokeFixtureTask(ITEM_TASK_ID);
      },
    },
    {
      label: `${t("catalog.restore")} ${ITEM_TASK_ID}`,
      press: () => {
        restoreFixtureTask(ITEM_TASK_ID);
      },
    },
    { label: t("items.hold"), press: holdFixtureReads },
    { label: t("items.release"), press: releaseFixtureReads },
  ];

  return (
    <div className="flex flex-col gap-(--space-lg) p-(--space-lg) md:p-(--space-2xl)">
      <h1 className="text-(length:--text-h1) font-bold">{heading}</h1>
      <FixtureRows />
      <div className="flex flex-wrap gap-(--space-md)">
        {links.map(({ to, label }) => (
          <Link key={to} to={to}>
            {label}
          </Link>
        ))}
      </div>
      <div className="flex flex-wrap gap-(--space-sm)">
        {controls.map(({ label, press }) => (
          <Button key={label} type="button" size="sm" variant="outline" onClick={press}>
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}
