import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

import type { MissingAnswers } from "./publication-errors";

/** What follows the first sentence: ordinary text on the red ground. */
const DETAIL = "text-(length:--text-meta) text-foreground";

/** Props of {@link MissingAnswerAlert}. */
export interface MissingAnswerAlertProps {
  /** What the platform refused the publication for. */
  missing: MissingAnswers;
}

/**
 * Why a trial round was not published when the test set lacks answers
 * (dataset-classify ui-design §發布試標被擋, N22; spec 05-03 §誰讀得到什麼 第 6
 * 條): how many records, what to do, and which ones, by the files' order only,
 * never by name. Only the first sentence is read out by itself. It is drawn
 * from the refusal alone and kept nowhere.
 */
export function MissingAnswerAlert({ missing }: MissingAnswerAlertProps) {
  const { t, i18n } = useTranslation("taskDetail");
  const format = new Intl.NumberFormat(i18n.language);
  const { total, files } = missing;
  const listed = files.reduce((sum, file) => sum + file.rows.length, 0);
  const n = format.format(total);
  const text = (key: string, values: Record<string, unknown> = {}) =>
    t(`overview.publish.missingAnswers.${key}`, values);

  return (
    <Alert
      variant="error"
      role="group"
      aria-label={text("title", { count: total, n })}
      data-testid="missing-answer-alert"
    >
      <CircleAlert aria-hidden="true" />
      <div className="col-start-2 flex min-w-0 flex-col gap-(--space-xs)">
        <p role="alert" className="font-semibold">
          {text("title", { count: total, n })}
        </p>
        <p className={DETAIL}>{text("fix")}</p>
        {listed === 0 ? (
          <p className={DETAIL}>{text("annotator")}</p>
        ) : (
          <>
            <p className={DETAIL}>
              {listed === total
                ? text("listedAll", { count: total, n })
                : text("listedFirst", { count: listed, n: format.format(listed) })}
            </p>
            <ul className={cn("flex flex-col gap-(--space-xs)", DETAIL)}>
              {files.map(({ ordinal, rows }) => (
                <li
                  key={ordinal}
                  className="flex min-w-0 gap-x-(--space-md) max-[640px]:flex-col min-[641px]:items-baseline"
                >
                  <span className="shrink-0 font-medium">
                    {text("file", { n: format.format(ordinal) })}
                  </span>
                  <span className="min-w-0 [overflow-wrap:anywhere] tabular-nums">
                    {text("rows", {
                      count: rows.length,
                      rows: rows.map((row) => format.format(row)).join(text("separator")),
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </Alert>
  );
}
