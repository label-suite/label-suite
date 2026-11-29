import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

import { NAV_ICONS } from "./nav-item-style";
import type { ShellTabCloseOptions, ShellWorkspaceTab } from "./types";

/** Props of {@link WorkspaceTabOverviewMenu}. */
export interface WorkspaceTabOverviewMenuProps {
  /** Open tabs, left to right. */
  tabs: readonly ShellWorkspaceTab[];
  /** The active tab, or null. */
  activeId: string | null;
  /** The recently closed list is not empty. */
  canReopen: boolean;
  /** 「已開啟 N 頁」, shown at the top. */
  countText: string;
  /** The filter input; the trigger's popover focuses it on open. */
  filterRef: RefObject<HTMLInputElement | null>;
  /** Whether the filter keeps tab `id` for `query`. */
  matchesFilter: (query: string, id: string) => boolean;
  /** A row was chosen (click or Enter). */
  onSelect: (id: string) => void;
  /** A row's close button was pressed. */
  onClose: (id: string, options: ShellTabCloseOptions) => void;
  /** 「重開剛關閉的」. */
  onReopen: () => void;
  /** 「全部關閉」. */
  onCloseAll: () => void;
}

/**
 * The overview menu's body (workspace-tabs design D5, D6): a combobox filter
 * that keeps focus while the arrows move the highlight over a listbox, each
 * row an option (icon and plain-text title) with its close button as a
 * sibling, then 「重開剛關閉的」 and 「全部關閉」. Tab walks filter → the
 * highlighted row's close button → the enabled buttons, and wraps. Closing a
 * row keeps the menu open and moves focus to the row that takes its place.
 */
export function WorkspaceTabOverviewMenu(props: WorkspaceTabOverviewMenuProps) {
  const { tabs, activeId, matchesFilter } = props;
  const baseId = useId();
  const [query, setQuery] = useState("");
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const { filterRef } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const closedIndex = useRef<number | null>(null);
  const visible = tabs.filter((tab) => matchesFilter(query, tab.id));
  const highlighted = visible.find((tab) => tab.id === highlightId) ?? null;
  const rowId = (id: string) => `${baseId}-row-${id}`;
  const closeId = (id: string) => `${baseId}-close-${id}`;

  useLayoutEffect(() => {
    const index = closedIndex.current;
    if (index === null) return;
    closedIndex.current = null;
    const rows = tabs.filter((tab) => matchesFilter(query, tab.id));
    const next = rows[Math.min(index, rows.length - 1)];
    setHighlightId(next?.id ?? null);
    if (next === undefined) filterRef.current?.focus();
    else document.getElementById(`${baseId}-close-${next.id}`)?.focus();
  }, [tabs, query, matchesFilter, baseId, filterRef]);

  const { onFilterKeyDown, onRootKeyDown } = useMenuKeyboard({
    visible,
    highlighted,
    setHighlightId,
    onSelect: props.onSelect,
    stops: () => [
      filterRef.current,
      highlighted === null ? null : document.getElementById(closeId(highlighted.id)),
      ...Array.from(rootRef.current?.querySelectorAll<HTMLElement>("[data-menu-action]") ?? []),
    ],
  });

  return (
    <div ref={rootRef} onKeyDown={onRootKeyDown} className="flex flex-col gap-(--space-sm)">
      <p className="text-(length:--text-label) font-semibold text-muted-foreground">
        {props.countText}
      </p>
      <OverviewFilter
        inputRef={filterRef}
        listId={`${baseId}-list`}
        activeDescendant={highlighted === null ? undefined : rowId(highlighted.id)}
        value={query}
        onChange={(value) => {
          setQuery(value);
          setHighlightId(null);
        }}
        onKeyDown={onFilterKeyDown}
      />
      <OverviewRows
        listId={`${baseId}-list`}
        tabs={tabs}
        visible={visible}
        activeId={activeId}
        highlightId={highlighted?.id ?? null}
        rowId={rowId}
        closeId={closeId}
        onSelect={props.onSelect}
        onClose={(id, options) => {
          closedIndex.current = visible.findIndex((tab) => tab.id === id);
          props.onClose(id, options);
        }}
      />
      <OverviewActions
        canReopen={props.canReopen}
        canCloseAll={tabs.length > 0}
        onReopen={props.onReopen}
        onCloseAll={props.onCloseAll}
      />
    </div>
  );
}

/** Props of {@link OverviewRows}. */
interface OverviewRowsProps {
  /** The listbox id the filter controls. */
  listId: string;
  /** Every open tab (to tell "no tabs" from "no match"). */
  tabs: readonly ShellWorkspaceTab[];
  /** The rows the filter keeps. */
  visible: readonly ShellWorkspaceTab[];
  /** The active tab. */
  activeId: string | null;
  /** The highlighted row. */
  highlightId: string | null;
  /** DOM id of a row's option. */
  rowId: (id: string) => string;
  /** DOM id of a row's close button. */
  closeId: (id: string) => string;
  /** A row was chosen. */
  onSelect: (id: string) => void;
  /** A row's close button was pressed. */
  onClose: (id: string, options: ShellTabCloseOptions) => void;
}

/** The listbox of rows, or the sentence that takes its place. */
function OverviewRows(props: OverviewRowsProps) {
  const { t } = useTranslation("appShell");
  const { visible, highlightId } = props;

  if (visible.length === 0) {
    return (
      <p
        id={props.listId}
        className="py-(--space-sm) text-center text-(length:--text-caption) text-muted-foreground"
      >
        {t(props.tabs.length === 0 ? "workspaceTabs.emptyBar" : "workspaceTabs.overview.noMatch")}
      </p>
    );
  }
  return (
    <div
      id={props.listId}
      role="listbox"
      aria-label={t("workspaceTabs.overview.listLabel")}
      className="flex max-h-[50vh] flex-col overflow-y-auto"
    >
      {visible.map((tab) => {
        const Icon = NAV_ICONS[tab.iconNavKey];
        const active = tab.id === props.activeId;
        return (
          <div
            key={tab.id}
            role="presentation"
            data-testid="workspace-tab-overview-item"
            className={cn(
              "flex items-center gap-(--space-xs) border-l-2 border-transparent px-(--space-xs) text-(length:--text-caption)",
              active && "border-primary bg-accent font-semibold",
              tab.id === highlightId && "bg-tab-hover",
            )}
          >
            <div
              role="option"
              id={props.rowId(tab.id)}
              aria-selected={tab.id === highlightId}
              aria-current={active ? "true" : undefined}
              onClick={() => {
                props.onSelect(tab.id);
              }}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-(--space-xs) py-(--space-xs)"
            >
              <Icon aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="min-w-0 truncate">{tab.title}</span>
            </div>
            <button
              type="button"
              id={props.closeId(tab.id)}
              data-testid="workspace-tab-overview-item-close"
              aria-label={t("workspaceTabs.closeTab", { title: tab.title })}
              tabIndex={tab.id === highlightId ? 0 : -1}
              onClick={(event) => {
                props.onClose(tab.id, {
                  closeButtonFocused: document.activeElement === event.currentTarget,
                  source: "overview",
                });
              }}
              className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-(--radius-sm) outline-none hover:bg-tab-hover focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** Props of {@link OverviewFilter}. */
interface OverviewFilterProps {
  /** The input, focused on open and when the list empties. */
  inputRef: RefObject<HTMLInputElement | null>;
  /** The listbox it controls. */
  listId: string;
  /** The highlighted option's id, or undefined. */
  activeDescendant: string | undefined;
  /** The filter text. */
  value: string;
  /** The filter text changed. */
  onChange: (value: string) => void;
  /** Arrow keys and Enter. */
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}

/** The combobox filter with its Search icon (design D5). */
function OverviewFilter(props: OverviewFilterProps) {
  const { t } = useTranslation("appShell");
  return (
    <div className="relative">
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-(--space-sm) size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        ref={props.inputRef}
        role="combobox"
        aria-label={t("workspaceTabs.overview.filterLabel")}
        aria-expanded="true"
        aria-controls={props.listId}
        aria-autocomplete="list"
        aria-activedescendant={props.activeDescendant}
        data-testid="workspace-tab-overview-filter"
        value={props.value}
        onChange={(event) => {
          props.onChange(event.target.value);
        }}
        onKeyDown={props.onKeyDown}
        className="pl-(--space-xl)"
      />
    </div>
  );
}

/** Props of {@link OverviewActions}. */
interface OverviewActionsProps {
  /** The recently closed list is not empty. */
  canReopen: boolean;
  /** At least one tab is open. */
  canCloseAll: boolean;
  /** 「重開剛關閉的」. */
  onReopen: () => void;
  /** 「全部關閉」. */
  onCloseAll: () => void;
}

/** The menu's two buttons; a disabled one is out of the Tab order. */
function OverviewActions(props: OverviewActionsProps) {
  const { t } = useTranslation("appShell");
  return (
    <div className="flex gap-(--space-sm) border-t border-border pt-(--space-sm)">
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-menu-action=""
        data-testid="workspace-tab-overview-reopen"
        disabled={!props.canReopen}
        onClick={props.onReopen}
      >
        {t("workspaceTabs.overview.reopen")}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-menu-action=""
        data-testid="workspace-tab-overview-close-all"
        disabled={!props.canCloseAll}
        onClick={props.onCloseAll}
      >
        {t("workspaceTabs.overview.closeAll")}
      </Button>
    </div>
  );
}

/** What {@link useMenuKeyboard} reads. */
interface MenuKeyboardArgs {
  /** The rows the filter keeps. */
  visible: readonly ShellWorkspaceTab[];
  /** The highlighted row, or null. */
  highlighted: ShellWorkspaceTab | null;
  /** Moves the highlight. */
  setHighlightId: (id: string | null) => void;
  /** Chooses a row. */
  onSelect: (id: string) => void;
  /** The Tab stops in order; missing ones are null. */
  stops: () => (HTMLElement | null)[];
}

/**
 * The menu's keys (design D5): arrows move the highlight from the filter
 * without switching, Enter chooses the highlighted row, Tab and Shift+Tab
 * walk the stops and wrap, skipping disabled buttons.
 */
function useMenuKeyboard({
  visible,
  highlighted,
  setHighlightId,
  onSelect,
  stops,
}: MenuKeyboardArgs) {
  const moveHighlight = (direction: 1 | -1) => {
    if (visible.length === 0) return;
    const current = highlighted === null ? -1 : visible.indexOf(highlighted);
    const start = current === -1 && direction === -1 ? visible.length : current;
    const next = visible[(start + direction + visible.length) % visible.length];
    setHighlightId(next?.id ?? null);
  };

  const onFilterKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      moveHighlight(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Enter" && highlighted !== null) {
      event.preventDefault();
      onSelect(highlighted.id);
    }
  };

  const onRootKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const enabled = stops().filter(
      (stop): stop is HTMLElement => stop !== null && !stop.hasAttribute("disabled"),
    );
    const at = enabled.findIndex((stop) => stop === document.activeElement);
    const step = event.shiftKey ? -1 : 1;
    const next = enabled[(at + step + enabled.length) % enabled.length];
    // Popover's own focus scope loops Tab without checking defaultPrevented; keep it out.
    event.preventDefault();
    event.stopPropagation();
    next?.focus();
  };

  return { onFilterKeyDown, onRootKeyDown };
}
