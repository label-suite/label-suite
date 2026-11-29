import { useRef } from "react";
import { PanelTop } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import { OVERVIEW_MENU_WIDTH, OVERVIEW_MENU_WIDTH_MOBILE } from "./dimensions";
import type { ShellTabCloseOptions, ShellViewport, ShellWorkspaceTab } from "./types";
import { WORKSPACE_TAB_OVERVIEW_TRIGGER_ID } from "./workspace-tab-ids";
import { WorkspaceTabOverviewMenu } from "./workspace-tab-overview-menu";

/** Props of {@link WorkspaceTabOverview}. */
export interface WorkspaceTabOverviewProps {
  /** From 768px the trigger says 「已開啟 N 頁」 at the tab bar's end; below, 「N 頁」 in the brand bar. */
  viewport: ShellViewport;
  /** Open tabs, left to right. */
  tabs: readonly ShellWorkspaceTab[];
  /** The active tab, or null. */
  activeId: string | null;
  /** The recently closed list is not empty. */
  canReopen: boolean;
  /** The menu is open. */
  open: boolean;
  /** Opens or closes the menu. */
  onOpenChange: (open: boolean) => void;
  /** Switches to a tab; the menu closes. */
  onActivate: (id: string) => void;
  /** Closes a row's tab; the menu stays open unless the closing rules close it. */
  onClose: (id: string, options: ShellTabCloseOptions) => void;
  /** 「重開剛關閉的」. */
  onReopen: () => void;
  /** 「全部關閉」. */
  onCloseAll: () => void;
  /** Whether the filter keeps tab `id` for `query`. */
  matchesFilter: (query: string, id: string) => boolean;
}

/**
 * The overview trigger and its menu, shared by both widths (workspace-tabs
 * ui-design §元件樹; design D5, D6). The menu is the shared Popover: focus goes
 * into the filter on open; Esc or a click outside closes it, and Esc gives
 * focus back to the trigger. When an action closes it (a row chosen, reopen,
 * close all, a close that needs confirmation), focus is left to the shell,
 * which moves it by design D6. The filter is cleared each time it closes.
 */
export function WorkspaceTabOverview(props: WorkspaceTabOverviewProps) {
  const { t } = useTranslation("appShell");
  const desktop = props.viewport === "desktop";
  const count = props.tabs.length;
  const countText = t("workspaceTabs.overview.count", { count });
  const returnFocus = useRef(false);

  return (
    <Popover open={props.open} onOpenChange={props.onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          id={WORKSPACE_TAB_OVERVIEW_TRIGGER_ID}
          data-testid="workspace-tab-overview-trigger"
          aria-label={desktop ? undefined : countText}
          className="rounded-(--radius-sm) text-muted-foreground"
        >
          <PanelTop aria-hidden="true" />
          {desktop ? countText : t("workspaceTabs.overview.countShort", { count })}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label={countText}
        data-testid="workspace-tab-overview-menu"
        className={cn(desktop ? OVERVIEW_MENU_WIDTH : OVERVIEW_MENU_WIDTH_MOBILE, "p-(--space-sm)")}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          returnFocus.current = false;
          document
            .querySelector<HTMLInputElement>('[data-testid="workspace-tab-overview-filter"]')
            ?.focus();
        }}
        onEscapeKeyDown={() => {
          returnFocus.current = true;
        }}
        onCloseAutoFocus={(event) => {
          if (!returnFocus.current) event.preventDefault();
          returnFocus.current = false;
        }}
      >
        <WorkspaceTabOverviewMenu
          tabs={props.tabs}
          activeId={props.activeId}
          canReopen={props.canReopen}
          countText={countText}
          matchesFilter={props.matchesFilter}
          onSelect={(id) => {
            props.onOpenChange(false);
            props.onActivate(id);
          }}
          onClose={props.onClose}
          onReopen={props.onReopen}
          onCloseAll={props.onCloseAll}
        />
      </PopoverContent>
    </Popover>
  );
}
