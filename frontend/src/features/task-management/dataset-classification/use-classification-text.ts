/**
 * The classification's sentences in the interface language (ui-design §文案).
 * New Task sends the user back to the basics to change a role; the draft's
 * basics have the role on the same page, above (N24).
 */
import { useTranslation } from "react-i18next";

import type { ClassificationCheck, ColumnProblem, ReviewProblem } from "./classification-problems";

/** Where the classification is shown: New Task's second step, or a draft's basics. */
export type ClassificationPlace = "wizard" | "basics";

/** The functions that write a problem. */
export interface ClassificationText {
  /** Below the field it belongs to; `fileName` is the file's name. */
  problem: (problem: ColumnProblem | ReviewProblem, fileName: string) => string;
  /**
   * The page's banner: the first problem, or null for none. An unclassified
   * column names its file; a review does so when there are several files.
   */
  banner: (check: ClassificationCheck) => string | null;
  /** A number with thousands commas. */
  number: (value: number) => string;
}

/** Returns the functions for `place`. */
export function useClassificationText(place: ClassificationPlace): ClassificationText {
  const { t, i18n } = useTranslation("taskNew");
  const format = new Intl.NumberFormat(i18n.language);
  const number = (value: number) => format.format(value);

  const problemText = (problem: ColumnProblem | ReviewProblem, fileName: string): string => {
    switch (problem.kind) {
      case "role":
        return t(
          place === "wizard" ? "classification.problems.role" : "classification.problems.roleAbove",
          { column: problem.column, role: t(`classification.roles.${problem.role}`) },
        );
      case "splitValues":
        return t("classification.problems.splitValues", {
          column: problem.column,
          count: problem.count,
          n: number(problem.count),
        });
      case "splitUnreadable":
        return t("dataset.blocked.unreadable", { name: fileName });
      case "basisTooLong":
        return t("classification.problems.basisTooLong", {
          max: number(problem.max),
          n: number(problem.length),
        });
      default:
        return t(`classification.problems.${problem.kind}`);
    }
  };

  return {
    problem: problemText,
    banner: ({ first, files }) => {
      if (first === null) return null;
      const name = first.fileName;
      if (first.kind === "unclassified") {
        return t("classification.problems.unclassifiedIn", { file: name, column: first.column });
      }
      const message = problemText(first, name);
      return "column" in first || files.length < 2
        ? message
        : t("dataset.blocked.prefixed", { name, message });
    },
    number,
  };
}
