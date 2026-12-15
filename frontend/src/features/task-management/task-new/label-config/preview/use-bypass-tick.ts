import { useId, useState } from "react";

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

/**
 * A 「無法判定」 tick: pressing it starts its area over (cleared when on, as on
 * first load when off, so a prefilled value comes back, S125); turning the
 * panel's switch off clears it (S126).
 */
export function useBypassTick(enabled: boolean): BypassTickState {
  const id = useId();
  const [pressed, setPressed] = useState(false);
  const [version, setVersion] = useState(0);
  if (!enabled && pressed) {
    setPressed(false);
    setVersion(version + 1);
  }
  return {
    on: enabled && pressed,
    version,
    id,
    onToggle: () => {
      setPressed(!pressed);
      setVersion(version + 1);
    },
  };
}
