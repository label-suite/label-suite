import { ChevronDown, ChevronUp } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import { DRAWER_BOX, DRAWER_CLOSED, DRAWER_HANDLE } from "./dimensions";
import { GuidelineFileList } from "./guideline-file-list";
import { GuidelineGroups, TaskGuide, type GuidelineContents } from "./task-guide";

/** Props of {@link GuidelineDrawer}. */
export interface GuidelineDrawerProps {
  /** The instructions with their files; null while they are read. */
  guide: GuidelineContents | null;
  /** The drawer is open. */
  open: boolean;
  /** Opens or closes it. */
  onToggle: () => void;
}

/**
 * 「說明與檔案」 on a phone (annotation-workspace-open ui-design §右欄與手機抽屜):
 * always there above the bottom navigation, at most half the screen high. It
 * is not a dialog, so there is no mask and the question behind it stays in use;
 * that is why it is not the shared Sheet. Closed, its content cannot be reached
 * by the Tab key.
 */
export function GuidelineDrawer({ open, onToggle, guide }: GuidelineDrawerProps) {
  const { t } = useTranslation("annotationWorkspace");
  const title = useId();
  const content = useId();
  const Arrow = open ? ChevronDown : ChevronUp;

  return (
    <section
      aria-labelledby={title}
      data-testid="ws-guideline-drawer"
      className={cn(
        "fixed inset-x-0 z-(--z-raised) flex flex-col overflow-hidden rounded-t-(--radius-lg) border-t border-border bg-card shadow-(--shadow-lg) transition-transform duration-(--dur-normal) ease-(--ease-standard) motion-reduce:transition-none md:hidden",
        DRAWER_BOX,
        !open && DRAWER_CLOSED,
      )}
    >
      <button
        type="button"
        data-testid="ws-guideline-mobile-drawer-handle"
        aria-expanded={open}
        aria-controls={content}
        onClick={onToggle}
        className={cn(
          "flex w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 text-(length:--text-meta) font-bold text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset",
          DRAWER_HANDLE,
        )}
      >
        <span id={title}>{t("guide.title")}</span>
        <Arrow aria-hidden="true" className="size-4" />
      </button>
      <div
        id={content}
        inert={!open}
        data-testid="ws-guideline-drawer-content"
        className={cn(
          "min-h-0 overflow-y-auto overscroll-contain px-(--space-md) pb-(--space-md)",
          // Hidden only after it has slid away.
          !open &&
            "invisible [transition:visibility_0s_var(--dur-normal)] motion-reduce:[transition:none]",
        )}
      >
        <TaskGuide guide={guide} />
        <GuidelineFileList files={guide?.files ?? []} />
        <GuidelineGroups groups={guide?.groups ?? []} />
      </div>
    </section>
  );
}
