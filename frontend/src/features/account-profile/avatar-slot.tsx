import { avatarInitials, shownName } from "@/components/app-shell/user-display";

import type { AccountName } from "./notice";

/** Props of {@link AvatarSlot}. */
export interface AvatarSlotProps {
  /** The signed-in account, from the same session cache as the sidebar. */
  account: AccountName;
}

/**
 * Where the avatar goes (ui-design.md §頭像位置): the sidebar's initials drawn
 * as a 72px circle. It is decoration only, with no upload, removal, hint or
 * error (those belong to the avatar change); assistive technology skips it.
 */
export function AvatarSlot({ account }: AvatarSlotProps) {
  return (
    <div
      data-testid="avatar-preview"
      aria-hidden="true"
      className="flex size-[72px] shrink-0 items-center justify-center rounded-full border-2 border-ring/15 bg-accent text-(length:--text-h3) font-bold text-primary"
    >
      {avatarInitials(shownName({ ...account, roleLabelKey: "" }))}
    </div>
  );
}
