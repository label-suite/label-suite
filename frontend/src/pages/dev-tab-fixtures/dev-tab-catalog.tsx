import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { ITEM_LIST_HREF } from "./fixture-items";
import {
  FIXTURE_TASKS,
  hideFixtureName,
  removeFixtureTask,
  restoreFixtureTask,
  restoreFixtureTaskLater,
  revokeFixtureTask,
  type FixtureTask,
} from "./fixture-store";

const PLAIN_SLOTS = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;
const PAGE_KEYS = [
  ["profile", "profile"],
  ["task-list", "taskList"],
  ["task-new", "taskNew"],
  ["annotation-list", "annotationList"],
  ["dataset-analysis-list", "datasetAnalysisList"],
  ["user-management", "userManagement"],
  ["role-settings", "roleSettings"],
  ["data-import", "dataImport"],
] as const;

/** Props of {@link TaskControls}. */
interface TaskControlsProps {
  /** The sample task. */
  task: FixtureTask;
}

/** One sample task: its fixture links and the background controls. */
function TaskControls({ task }: TaskControlsProps) {
  const { t } = useTranslation("devTabFixtures");
  const secondsId = useId();
  const [seconds, setSeconds] = useState("3");
  const base = `/dev/tabs/tasks/${task.id}`;
  const links = [
    [`${base}/detail`, t("catalog.detail")],
    [`${base}/detail?stage=dry_run&round=1`, t("catalog.dryRun")],
    [`${base}/detail?stage=official`, t("catalog.official")],
    [`${base}/workspace?mode=annotate`, t("catalog.annotate")],
    [`${base}/workspace?mode=review`, t("catalog.review")],
    [`${base}/workspace?mode=exception`, t("catalog.exception")],
    [`${base}/analysis`, t("catalog.analysis")],
  ] as const;

  return (
    <li className="flex flex-col gap-(--space-sm) border-b border-border pb-(--space-md)">
      <h3 className="font-semibold">{`${task.id} ${task.name}`}</h3>
      <div className="flex flex-wrap gap-(--space-md)">
        {links.map(([to, label]) => (
          <Link key={to} to={to}>
            {label}
          </Link>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-(--space-sm)">
        {(
          [
            ["catalog.revoke", revokeFixtureTask],
            ["catalog.remove", removeFixtureTask],
            ["catalog.restore", restoreFixtureTask],
            ["catalog.hideName", hideFixtureName],
          ] as const
        ).map(([key, action]) => (
          <Button
            key={key}
            type="button"
            size="sm"
            variant="outline"
            aria-label={`${t(key)} ${task.id}`}
            onClick={() => {
              action(task.id);
            }}
          >
            {t(key)}
          </Button>
        ))}
        <div className="flex flex-col gap-(--space-xs)">
          <Label htmlFor={secondsId}>{`${t("catalog.seconds")} ${task.id}`}</Label>
          <Input
            id={secondsId}
            type="number"
            min={0}
            value={seconds}
            onChange={(event) => {
              setSeconds(event.target.value);
            }}
            className="w-24"
          />
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={`${t("catalog.restoreLater")} ${task.id}`}
          onClick={() => {
            restoreFixtureTaskLater(task.id, Number(seconds) || 0);
          }}
        >
          {t("catalog.restoreLater")}
        </Button>
      </div>
    </li>
  );
}

/** The fixtures' catalog at /dev/tabs: links to every fixture and the task controls. */
export function DevTabCatalog() {
  const { t } = useTranslation(["devTabFixtures", "appShell", "common"]);
  const pageName = t("pageName.catalog");
  const documentTitle = t("documentTitle", { ns: "common", page: pageName });

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  return (
    <div className="flex flex-col gap-(--space-lg) p-(--space-lg) md:p-(--space-2xl)">
      <h1 className="text-(length:--text-h1) font-bold">{pageName}</h1>
      <p className="text-muted-foreground">{t("catalog.description")}</p>
      <section className="flex flex-col gap-(--space-sm)">
        <h2 className="font-semibold">{t("catalog.plainHeading")}</h2>
        <div className="flex flex-wrap gap-(--space-md)">
          {PLAIN_SLOTS.map((slot) => (
            <Link key={slot} to={`/dev/tabs/plain/${slot}`}>
              {t(`pageName.plain${slot.toUpperCase()}`)}
            </Link>
          ))}
          <Link to="/dev/tabs/task-new">{t("catalog.taskNew")}</Link>
          <Link to="/dev/tabs/analysis-list">{t("catalog.analysisList")}</Link>
          <Link to={ITEM_LIST_HREF}>{t("pageName.itemList")}</Link>
        </div>
      </section>
      <section className="flex flex-col gap-(--space-sm)">
        <h2 className="font-semibold">{t("catalog.pagesHeading")}</h2>
        <div className="flex flex-wrap gap-(--space-md)">
          {PAGE_KEYS.map(([key, name]) => (
            <Link key={key} to={`/dev/tabs/pages/${key}`}>
              {t(`workspaceTabs.pageName.${name}`, { ns: "appShell" })}
            </Link>
          ))}
        </div>
      </section>
      <section className="flex flex-col gap-(--space-sm)">
        <h2 className="font-semibold">{t("catalog.taskHeading")}</h2>
        <ul className="flex flex-col gap-(--space-md)">
          {FIXTURE_TASKS.map((task) => (
            <TaskControls key={task.id} task={task} />
          ))}
        </ul>
      </section>
    </div>
  );
}
