import type { ReactNode } from "react";

/** One 「無法判定」 tick's state (design D8): trial state, never written to the settings. */
export interface BypassTickState {
  /** The tick is on (and the switch too). */
  on: boolean;
  /** Grows at each press, so the area it disables starts over. */
  version: number;
  /** The id of the area it disables. */
  id: string;
  /** Press the tick. */
  onToggle: () => void;
}

/** Props of {@link BypassRegion}. */
export interface BypassRegionProps {
  /** The tick disabling this region. */
  tick: BypassTickState;
  /** Disable the region as a whole; false when the preview disables only its own answer part. */
  wrap?: boolean;
  /** What is in it is read-only already: it fades, and can still be read and selected. */
  readOnly?: boolean;
  /** The region's content. */
  children: ReactNode;
}

/** The area a tick disables: restarted at each press, inert, faded and `aria-disabled` while on. */
export function BypassRegion({ tick, wrap = true, readOnly = false, children }: BypassRegionProps) {
  const wrapped = tick.on && wrap;
  return (
    <div
      key={tick.version}
      id={tick.id}
      aria-disabled={tick.on ? true : undefined}
      inert={wrapped && !readOnly}
      className={wrapped ? "opacity-50" : undefined}
    >
      {children}
    </div>
  );
}
