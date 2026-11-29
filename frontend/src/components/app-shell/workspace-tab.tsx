import type { KeyboardEvent } from "react";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { NAV_ICONS } from "./nav-item-style";
import type { ShellChipTone, ShellTabCloseOptions, ShellWorkspaceTab } from "./types";
import { WORKSPACE_TAB_PANEL_ID, workspaceTabDomId } from "./workspace-tab-ids";

/**
 * The four tones' token pairs (ui-design §元件與 design token). The only colour
 * table here is by tone: which chip gets which tone is the page's
 * declaration, never this file's (workspace-tabs design D2, Hard Rule 5).
 */
const TONE_CLASSES = {
  neutral: "bg-muted text-muted-foreground",
  warning: "bg-warning-bg text-warning",
  primary: "bg-accent text-accent-foreground",
  info: "bg-info-bg text-info",
} satisfies Record<ShellChipTone, string>;

/** Props of {@link WorkspaceTab}. */
export interface WorkspaceTabProps {
  /** The tab to draw. */
  tab: ShellWorkspaceTab;
  /** It is the active tab (`aria-selected`). */
  active: boolean;
  /** It holds the strip's single Tab stop (roving tabindex), with its close button. */
  roving: boolean;
  /** Switches to this tab (click, Enter, Space). */
  onActivate: (id: string) => void;
  /** Closes this tab. */
  onClose: (id: string, options: ShellTabCloseOptions) => void;
  /** Arrow keys on the tab, handled by the strip. */
  onArrowKey: (id: string, direction: 1 | -1) => void;
}

/**
 * One workspace tab (design D5): a presentation wrapper holding the `tab`
 * (icon, optional kind chip, truncated name; the native title is the whole
 * plain text) and, as its sibling, the close button named 「關閉 {title}」. The
 * close button is visible on the active, hovered or focused tab and keeps its
 * width otherwise; it never takes focus from a mouse press, so closing an
 * inactive tab by mouse leaves focus where it was (spec 07-01 第 4 條).
 */
export function WorkspaceTab({
  tab,
  active,
  roving,
  onActivate,
  onClose,
  onArrowKey,
}: WorkspaceTabProps) {
  const { t } = useTranslation("appShell");
  const Icon = NAV_ICONS[tab.iconNavKey];

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      onArrowKey(tab.id, event.key === "ArrowRight" ? 1 : -1);
    }
  };

  return (
    <div
      role="presentation"
      data-active={active}
      className={cn(
        "group flex max-w-(--workspace-tab-max-width) min-w-(--workspace-tab-min-width) flex-1 basis-0 items-center gap-(--space-xs) border-r border-border pr-(--space-xs) text-(length:--text-label) font-medium",
        active ? "bg-tab-active text-foreground" : "text-muted-foreground hover:bg-tab-hover",
      )}
    >
      <button
        type="button"
        role="tab"
        id={workspaceTabDomId(tab.id)}
        data-testid="workspace-tab"
        aria-selected={active}
        aria-controls={WORKSPACE_TAB_PANEL_ID}
        tabIndex={roving ? 0 : -1}
        title={tab.title}
        onClick={() => {
          onActivate(tab.id);
        }}
        onKeyDown={onKeyDown}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-(--space-xs) py-(--space-xs) pl-(--space-sm) whitespace-nowrap outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <Icon aria-hidden="true" className="size-3.5 shrink-0" />
        {tab.chip === null ? null : (
          <>
            <span
              data-tone={tab.chip.tone}
              className={cn(
                "shrink-0 rounded-(--radius-sm) px-1 font-semibold",
                TONE_CLASSES[tab.chip.tone],
              )}
            >
              {tab.chip.text}
            </span>{" "}
          </>
        )}
        <span className="min-w-0 truncate">{tab.name}</span>
      </button>
      <button
        type="button"
        aria-label={t("workspaceTabs.closeTab", { title: tab.title })}
        tabIndex={roving ? 0 : -1}
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={(event) => {
          onClose(tab.id, {
            closeButtonFocused: document.activeElement === event.currentTarget,
            source: "tab",
          });
        }}
        className={cn(
          "inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-(--radius-sm) outline-none hover:bg-tab-hover focus-visible:visible focus-visible:ring-[3px] focus-visible:ring-ring/50",
          active ? "visible" : "invisible group-focus-within:visible group-hover:visible",
        )}
      >
        <X aria-hidden="true" className="size-3" />
      </button>
    </div>
  );
}
