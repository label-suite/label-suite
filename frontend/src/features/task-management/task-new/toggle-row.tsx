import type { ReactNode } from "react";

import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

/** Props of {@link ToggleRow}. */
export interface ToggleRowProps {
  /** The switch's id; the title and description ids derive from it. */
  id: string;
  /** The row's title, which names the switch. */
  title: string;
  /** The line under the title, which describes the switch. */
  description: string;
  /** Whether the switch is on. */
  checked: boolean;
  /** Called with the new state. */
  onCheckedChange: (checked: boolean) => void;
  /** Without its own frame, for a row inside an already framed box (`.toggle-row--plain`). */
  plain?: boolean;
  /** Turns the switch off while a send is out. */
  disabled?: boolean;
  /** A line under the description that also describes the switch, such as why it is off. */
  note?: ReactNode;
}

/**
 * A switch row of steps three and four (ui-design §元件樹 IsolationToggleRow,
 * ForceDisplayToggleRow; the prototype's `.toggle-row`): the title and
 * description on the left, the switch on the right of the same line, the
 * description wrapping on a narrow screen. Framed by default; plain inside
 * the 「抽樣設定」 box.
 */
export function ToggleRow({
  id,
  title,
  description,
  checked,
  onCheckedChange,
  plain = false,
  disabled = false,
  note = null,
}: ToggleRowProps) {
  const describedBy = note === null ? `${id}-description` : `${id}-description ${id}-note`;
  return (
    <div
      data-testid="toggle-row"
      className={cn(
        "flex items-center justify-between gap-(--space-md)",
        !plain && "rounded-(--radius-md) border border-border bg-card p-(--space-md)",
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          id={`${id}-title`}
          className="text-(length:--text-caption) font-semibold text-foreground"
        >
          {title}
        </span>
        <span id={`${id}-description`} className="text-(length:--text-label) text-muted-foreground">
          {description}
        </span>
        {note === null ? null : (
          <span id={`${id}-note`} className="text-(length:--text-label) text-muted-foreground">
            {note}
          </span>
        )}
      </div>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        aria-labelledby={`${id}-title`}
        aria-describedby={describedBy}
        onCheckedChange={onCheckedChange}
      />
    </div>
  );
}
