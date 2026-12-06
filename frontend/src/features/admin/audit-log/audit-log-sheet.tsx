import { useEffect } from "react";
import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { classifyRejection, isAuthError, traceIdOf } from "@/api/api-error";
import { useListAccountChanges } from "@/api/generated/label-suite";
import type { ManagedUserData } from "@/api/generated/label-suite.schemas";
import { TraceIdLine } from "@/components/trace-id-line";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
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
import { Skeleton } from "@/components/ui/skeleton";

import { accountLabel } from "../deleted-user-label";
import { AuditLogEntryList } from "./audit-log-entry-list";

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
        onKeyDown={(event) => {
          // An error toast shown over the panel is the top Radix layer and keeps
          // Esc for itself; Esc inside the panel still closes the panel.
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
  const denied =
    query.error !== null &&
    (classifyRejection(query.error) === "denied" || isAuthError(query.error));

  useEffect(() => {
    if (denied) onAccessLost();
  }, [denied, onAccessLost]);

  if (denied) return null;
  if (query.error !== null && !query.isFetching) {
    return (
      <Alert variant="error" className="items-center">
        <CircleAlert aria-hidden="true" />
        <AlertDescription className="flex flex-wrap items-center justify-between gap-(--space-sm)">
          <div className="flex min-w-0 flex-col gap-(--space-xs)">
            <span>{t("state.unavailable")}</span>
            <TraceIdLine traceId={traceIdOf(query.error)} />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void query.refetch();
            }}
          >
            {t("state.retry")}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (query.data === undefined) {
    return (
      <div aria-busy="true" className="flex flex-col gap-3">
        <p role="status" className="sr-only">
          {t("state.loading")}
        </p>
        {[0, 1, 2].map((card) => (
          <Skeleton key={card} className="h-28 w-full rounded-lg" />
        ))}
      </div>
    );
  }
  const entries = query.data.data.items;
  return entries.length === 0 ? (
    <EmptyCompact>{t("audit.empty")}</EmptyCompact>
  ) : (
    <AuditLogEntryList entries={entries} />
  );
}
