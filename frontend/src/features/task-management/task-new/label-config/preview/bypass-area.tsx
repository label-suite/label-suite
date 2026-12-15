import { useId, useState, type ReactNode } from "react";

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
 * A preview with its 「無法判定」 tick (ui-design §無法判定勾選; design D8): the
 * tick is this preview's trial state, never written to the settings. Ticking
 * clears and disables the area (inert, faded, `aria-disabled`) and leaves the
 * tick usable; unticking starts the area over as on first load, so a
 * prefilled value comes back (S125). Turning the panel's switch off clears
 * the tick (S126).
 */
export function BypassArea({ enabled, selfBypass, children, toggle }: BypassAreaProps) {
  const id = useId();
  const [pressed, setPressed] = useState(false);
  const [version, setVersion] = useState(0);
  if (!enabled && pressed) {
    setPressed(false);
    setVersion(version + 1);
  }
  const on = enabled && pressed;
  const wrapped = on && !selfBypass;
  return (
    <div className="flex flex-col gap-(--space-sm)">
      <div
        key={version}
        id={id}
        aria-disabled={on ? true : undefined}
        inert={wrapped}
        className={wrapped ? "opacity-50" : undefined}
      >
        {children(on)}
      </div>
      {enabled
        ? toggle({
            pressed: on,
            controls: id,
            onToggle: () => {
              setPressed(!pressed);
              setVersion(version + 1);
            },
          })
        : null}
    </div>
  );
}
