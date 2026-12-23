import { useId, useState } from "react";

import type { BypassTickState } from "@/components/answer-controls/bypass-region";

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
