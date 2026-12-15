import type { ReactNode } from "react";

import { type BypassTickState, useBypassTick } from "./use-bypass-tick";

/** Props of {@link BypassRegion}. */
export interface BypassRegionProps {
  /** The tick disabling this region. */
  tick: BypassTickState;
  /** Disable the region as a whole; false when the preview disables only its own answer part. */
  wrap?: boolean;
  /** The region's content. */
  children: ReactNode;
}

/** The area a tick disables: restarted at each press, inert, faded and `aria-disabled` while on. */
export function BypassRegion({ tick, wrap = true, children }: BypassRegionProps) {
  const wrapped = tick.on && wrap;
  return (
    <div
      key={tick.version}
      id={tick.id}
      aria-disabled={tick.on ? true : undefined}
      inert={wrapped}
      className={wrapped ? "opacity-50" : undefined}
    >
      {children}
    </div>
  );
}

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
    <div className="flex flex-col gap-(--space-sm)">
      <BypassRegion tick={tick} wrap={!selfBypass}>
        {children(tick.on)}
      </BypassRegion>
      {enabled ? toggle({ pressed: tick.on, controls: tick.id, onToggle: tick.onToggle }) : null}
    </div>
  );
}
