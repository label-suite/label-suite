import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { classifyRejection } from "@/api/api-error";
import { useListAccountChanges } from "@/api/generated/label-suite";
import type { ManagedUserData } from "@/api/generated/label-suite.schemas";
import { EmptyCompact } from "@/components/ui/empty";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  type SheetSide,
} from "@/components/ui/sheet";

import { accountLabel } from "../deleted-user-label";
import { AuditLogEntryList } from "./audit-log-entry-list";
import { AuditLogLoading } from "./audit-log-loading";
import { AuditLogReadFailed } from "./audit-log-read-failed";

/** The panel reads one page of this many records (clarification T12, UI-11). */
export const AUDIT_LOG_LIMIT = 100;

/**
 * The account whose history is open: its id, and its name or, once deleted,
 * its short code for the subtitle (account-deletion ui-design §元件樹).
 */
export type AuditLogTarget = Pick<ManagedUserData, "id" | "name" | "deletedCode">;

/** Props of {@link AuditLogSheet}. */
export interface AuditLogSheetProps {
  /**
   * Where focus goes when it closes: the button that opened it. Radix only
   * returns focus to a Dialog.Trigger, and these open from list buttons.
   */
  returnFocus: HTMLElement | null;
  /** The account whose history to show. */
  target: AuditLogTarget;
  /** Which edge the panel comes from: right from 768px, bottom below. */
  side: SheetSide;
  /** Closes the panel. */
  onClose: () => void;
  /** Called when the read is refused for lack of access. */
  onAccessLost: () => void;
}

/**
 * One account's change history in a side panel (user-management ui-design
 * §元件樹 AuditLogSheet; spec 06-01 §異動紀錄): only that account's records
 * (S55), read once as one page of 100 while the panel is open, with no paging.
 * Loading shows three card-sized bars, a failed read the banner with 「重試」
 * (the panel stays open), and no records 「尚無異動紀錄」 (S58), never an error.
 * Esc, the close button and a click on the mask close it; focus returns to
 * the row's history button.
 */
export function AuditLogSheet({
  target,
  side,
  onClose,
  onAccessLost,
  returnFocus,
}: AuditLogSheetProps) {
  const { t } = useTranslation("admin");

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        side={side}
        closeLabel={t("audit.close")}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus?.focus();
        }}
        onEscapeKeyDown={(event) => {
          // Esc closes the panel only in onKeyDown below: Radix closing it too
          // would call onClose twice for one key.
          event.preventDefault();
        }}
        onKeyDown={(event) => {
          // An error toast shown over the panel is the top Radix layer and keeps
          // Esc for itself; Esc inside the panel still closes the panel, once.
          if (event.key === "Escape") onClose();
        }}
      >
        <SheetHeader>
          <SheetTitle>{t("audit.title")}</SheetTitle>
          <SheetDescription>
            {t("audit.subtitle", { name: accountLabel(target, t) })}
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          <AuditLogContent userId={target.id} onAccessLost={onAccessLost} />
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

/** Props of {@link AuditLogContent}. */
interface AuditLogContentProps {
  /** The account whose history to read. */
  userId: string;
  /** Called when the read is refused for lack of access. */
  onAccessLost: () => void;
}

/** The panel's body in its four states. */
function AuditLogContent({ userId, onAccessLost }: AuditLogContentProps) {
  const { t } = useTranslation("admin");
  const query = useListAccountChanges(userId, { limit: AUDIT_LOG_LIMIT, offset: 0 });
  const denied = classifyRejection(query.error) === "denied";

  useEffect(() => {
    if (denied) onAccessLost();
  }, [denied, onAccessLost]);

  if (denied) return null;
  if (query.error !== null && !query.isFetching) {
    return (
      <AuditLogReadFailed
        error={query.error}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  }
  if (query.data === undefined) {
    return <AuditLogLoading count={3} />;
  }
  const entries = query.data.data.items;
  return entries.length === 0 ? (
    <EmptyCompact>{t("audit.empty")}</EmptyCompact>
  ) : (
    <AuditLogEntryList entries={entries} />
  );
}
