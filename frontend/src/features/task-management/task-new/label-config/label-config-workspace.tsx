import { useSyncExternalStore, type ReactNode } from "react";

import { cn } from "@/lib/utils";

/** Wider than this, the two columns sit side by side (the page's own breakpoint, brand.md). */
const WIDE_QUERY = "(min-width: 1101px)";

function wideQuery(): MediaQueryList | null {
  return typeof window.matchMedia === "function" ? window.matchMedia(WIDE_QUERY) : null;
}

function subscribe(onChange: () => void): () => void {
  const query = wideQuery();
  query?.addEventListener("change", onChange);
  return () => {
    query?.removeEventListener("change", onChange);
  };
}

/** Side by side above 1100px; stacked at 1100px and below. Without matchMedia, side by side. */
function useColumns(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => wideQuery()?.matches !== false,
    () => true,
  );
}

/** Props of {@link LabelConfigWorkspace}. */
export interface LabelConfigWorkspaceProps {
  /** 「標記設定」. */
  settings: ReactNode;
  /** 「標記預覽」. */
  preview: ReactNode;
}

/**
 * Step two's two columns (ui-design §版面): settings on the left and preview
 * on the right, equal and top-aligned, on windows wider than 1100px; stacked,
 * settings first, at 1100px and below (`task-new.html:198`).
 */
export function LabelConfigWorkspace({ settings, preview }: LabelConfigWorkspaceProps) {
  const columns = useColumns();
  return (
    <div
      data-testid="label-config-workspace"
      data-layout={columns ? "columns" : "stacked"}
      className={cn("grid items-start gap-(--space-md)", columns ? "grid-cols-2" : "grid-cols-1")}
    >
      {settings}
      {preview}
    </div>
  );
}
