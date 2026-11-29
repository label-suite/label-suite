/**
 * A tab's plain-text title and the overview filter (spec 07-02 §頁籤的標題,
 * §頁籤總覽選單; workspace-tabs ui-design §語言檔的鍵). The title is "chip +
 * space + name" for a page with a chip and the page name otherwise; the same
 * text is the hover title, the overview row, the accessible name and what the
 * filter matches. Text is resolved at draw time, so a language switch changes
 * every title at once.
 */
import type { AppLanguage } from "@/lib/i18n";

import type { TabDisplay, TaskName } from "./tab-model";

/** Translates an appShell key (or a `namespace:key`) with optional interpolation values. */
export type Translate = (key: string, values?: Readonly<Record<string, string>>) => string;

/** What a title is made from: a tab or a recently closed entry. */
export interface TitleSource {
  /** The display snapshot. */
  display: TabDisplay;
  /** The last reported task name. */
  taskName: TaskName;
  /** The task id from the URL. */
  taskId: string | null;
}

function present(value: string | null): value is string {
  return value !== null && value.trim() !== "";
}

/**
 * The task name to show: the current language's, then the other language's
 * (the recorded name the page last reported), then the task id; null when
 * there is none of them.
 */
export function resolveTaskName(
  taskName: TaskName,
  taskId: string | null,
  language: AppLanguage,
): string | null {
  const [first, second] =
    language === "en" ? [taskName.en, taskName.zh] : [taskName.zh, taskName.en];
  if (present(first)) return first;
  if (present(second)) return second;
  return present(taskId) ? taskId : null;
}

/** The page kind's name: the kind name of a chip page, the page name otherwise. */
export function tabKindName(source: Pick<TitleSource, "display">, t: Translate): string {
  const { title } = source.display;
  return "pageNameKey" in title ? t(title.pageNameKey) : t(title.kindNameKey);
}

/**
 * The plain-text title. A chip page whose name and task id are both missing
 * shows its kind name, so the title is never blank.
 */
export function tabTitle(source: TitleSource, t: Translate, language: AppLanguage): string {
  const { title } = source.display;
  if ("pageNameKey" in title) return t(title.pageNameKey);
  const name = resolveTaskName(source.taskName, source.taskId, language) ?? t(title.kindNameKey);
  return `${t(title.chipKey, title.chipValues)} ${name}`;
}

/**
 * Whether the overview filter keeps this tab: a case-insensitive match of the
 * trimmed query in the title or the page kind's name; never the URL. An
 * empty query keeps every tab.
 */
export function matchesTabFilter(
  query: string,
  source: TitleSource,
  t: Translate,
  language: AppLanguage,
): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (needle === "") return true;
  return [tabTitle(source, t, language), tabKindName(source, t)].some((text) =>
    text.toLocaleLowerCase().includes(needle),
  );
}
