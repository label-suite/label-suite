import type { ReactNode } from "react";

import { BypassRegion } from "@/components/answer-controls/bypass-region";

import { useBypassTick } from "./use-bypass-tick";

/** Props of {@link BypassArea}. */
export interface BypassAreaProps {
  /** The panel's 「允許無法判定」 is on; off clears the tick. */
  enabled: boolean;
  /** The preview disables only its own answer part (`SELF_BYPASS`). */
  selfBypass: boolean;
  /** The preview, told whether it is bypassed. */
  children: (bypassed: boolean) => ReactNode;
  /** The tick row, given the tick's state and toggle; the default draws one BypassTick. */
  toggle: (state: { pressed: boolean; controls: string; onToggle: () => void }) => ReactNode;
}

/**
 * A preview with its 「無法判定」 tick (ui-design §無法判定勾選; design D8).
 * Ticking clears and disables the area (inert, faded, `aria-disabled`) and
 * leaves the tick usable; unticking starts the area over as on first load.
 */
export function BypassArea({ enabled, selfBypass, children, toggle }: BypassAreaProps) {
  const tick = useBypassTick(enabled);
  return (
    <div className="flex flex-col gap-3">
      <BypassRegion tick={tick} wrap={!selfBypass}>
        {children(tick.on)}
      </BypassRegion>
      {enabled ? toggle({ pressed: tick.on, controls: tick.id, onToggle: tick.onToggle }) : null}
    </div>
  );
}
