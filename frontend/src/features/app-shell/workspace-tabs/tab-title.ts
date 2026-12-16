/**
 * A tab's plain-text title and the overview filter (spec 07-02 §頁籤的標題,
 * §頁籤總覽選單; workspace-tabs ui-design §語言檔的鍵). The title is "chip +
 * space + name" for a page with a chip and the page name otherwise; the same
 * text is the hover title, the overview row, the accessible name and what the
 * filter matches. Text is resolved at draw time, so a language switch changes
 * every chip and page name at once; the task's one name stays as it is.
 */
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
 * The task name to show: the name the page reported (kept as the recorded
 * name when it later cannot find it), then the task id; null when there is
 * neither. The interface language never picks another name.
 */
export function resolveTaskName(taskName: TaskName, taskId: string | null): string | null {
  if (present(taskName)) return taskName;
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
export function tabTitle(source: TitleSource, t: Translate): string {
  const { title } = source.display;
  if ("pageNameKey" in title) return t(title.pageNameKey);
  const name = resolveTaskName(source.taskName, source.taskId) ?? t(title.kindNameKey);
  return `${t(title.chipKey, title.chipValues)} ${name}`;
}

/**
 * Whether the overview filter keeps this tab: a case-insensitive match of the
 * trimmed query in the title or the page kind's name; never the URL. An
 * empty query keeps every tab.
 */
export function matchesTabFilter(query: string, source: TitleSource, t: Translate): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (needle === "") return true;
  return [tabTitle(source, t), tabKindName(source, t)].some((text) =>
    text.toLocaleLowerCase().includes(needle),
  );
}
