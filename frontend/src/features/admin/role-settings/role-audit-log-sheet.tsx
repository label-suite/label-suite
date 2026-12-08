import { useInfiniteQuery } from "@tanstack/react-query";
import { CircleAlert } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";

import { traceIdOf } from "@/api/api-error";
import {
  getListRoleMatrixChangesQueryKey,
  listRoleMatrixChanges,
} from "@/api/generated/label-suite";
import type { RoleMatrixChangeData } from "@/api/generated/label-suite.schemas";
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

import { RoleAuditLogEntryList } from "./role-audit-log-entry-list";
import { isAccessLoss } from "./use-role-matrix";

/** The drawer reads this many records at a time (spec 06-02 Q29). */
export const ROLE_AUDIT_LOG_LIMIT = 20;

/** Props of {@link RoleAuditLogSheet}. */
export interface RoleAuditLogSheetProps {
  /** Which edge the drawer comes from: right from 768px, bottom below. */
  side: SheetSide;
  /** Closes the drawer. */
  onClose: () => void;
  /** Called when a read is refused for lack of access. */
  onAccessLost: () => void;
  /** Where focus goes when it closes: 操作紀錄. */
  returnFocus: HTMLElement | null;
}

/**
 * The matrix's change history in a drawer (role-settings ui-design §元件樹
 * RoleAuditLogSheet, §資料來源「操作紀錄抽屜」; spec 06-02 §操作紀錄抽屜; design
 * D9): read only while open, 20 records at a time, the next 20 once the end of
 * the list shows, until as many as `total` were read; a record seen twice
 * because a save moved the pages is shown once. Loading is three card-high
 * bars, a failure the admin area's 「平台暫時沒有回應」 with the trace id and 重試
 * (Q32), the drawer staying open; a failed next page puts the same banner at
 * the list's end and keeps what was read. Opening and closing it never touch
 * the draft; focus goes back to 操作紀錄.
 */
export function RoleAuditLogSheet({
  side,
  onClose,
  onAccessLost,
  returnFocus,
}: RoleAuditLogSheetProps) {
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
        closeLabel={t("roleSettings.history.close")}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus?.focus();
        }}
      >
        <SheetHeader>
          <SheetTitle>{t("roleSettings.history.title")}</SheetTitle>
          <SheetDescription>{t("roleSettings.history.subtitle")}</SheetDescription>
        </SheetHeader>
        <SheetBody>
          <RoleAuditLogContent onAccessLost={onAccessLost} />
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

/** The records read so far, each id once, in the order they came. */
function uniqueById(pages: readonly (readonly RoleMatrixChangeData[])[]): RoleMatrixChangeData[] {
  const seen = new Set<string>();
  return pages.flat().filter((entry) => {
    if (seen.has(entry.id)) return false;
    seen.add(entry.id);
    return true;
  });
}

/** Props of {@link RoleAuditLogContent}. */
interface RoleAuditLogContentProps {
  /** Called when a read is refused for lack of access. */
  onAccessLost: () => void;
}

/** The drawer's body in its four states, with the list's end. */
function RoleAuditLogContent({ onAccessLost }: RoleAuditLogContentProps) {
  const query = useInfiniteQuery({
    queryKey: [...getListRoleMatrixChangesQueryKey({ limit: ROLE_AUDIT_LOG_LIMIT }), "pages"],
    queryFn: ({ pageParam, signal }) =>
      listRoleMatrixChanges({ limit: ROLE_AUDIT_LOG_LIMIT, offset: pageParam }, undefined, signal),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const read = pages.reduce((sum, page) => sum + page.data.items.length, 0);
      return read < last.data.total ? last.data.offset + last.data.limit : undefined;
    },
  });
  const denied = query.error !== null && isAccessLoss(query.error);
  const pages = query.data?.pages;
  const entries = useMemo(() => uniqueById((pages ?? []).map((page) => page.data.items)), [pages]);

  useEffect(() => {
    if (denied) onAccessLost();
  }, [denied, onAccessLost]);

  if (denied) return null;
  if (pages === undefined) {
    return query.isError && !query.isFetching ? (
      <ReadFailed error={query.error} onRetry={() => void query.refetch()} />
    ) : (
      <LoadingCards count={3} />
    );
  }
  if (entries.length === 0) return <EmptyCompactText />;
  return (
    <div className="flex flex-col gap-3">
      <RoleAuditLogEntryList entries={entries} />
      {query.isFetchingNextPage ? <LoadingCards count={1} /> : null}
      {query.isFetchNextPageError ? (
        <ReadFailed error={query.error} onRetry={() => void query.fetchNextPage()} />
      ) : null}
      {query.hasNextPage && !query.isFetchingNextPage && !query.isFetchNextPageError ? (
        <NextPageSentinel onShow={() => void query.fetchNextPage()} />
      ) : null}
    </div>
  );
}

/** 尚無操作紀錄 (S62). */
function EmptyCompactText() {
  const { t } = useTranslation("admin");
  return <EmptyCompact>{t("roleSettings.history.empty")}</EmptyCompact>;
}

/** Props of {@link LoadingCards}. */
interface LoadingCardsProps {
  /** How many card-high bars. */
  count: number;
}

/** Card-high bars while a page is read; 載入中 for assistive technology. */
function LoadingCards({ count }: LoadingCardsProps) {
  const { t } = useTranslation("admin");
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <p role="status" className="sr-only">
        {t("state.loading")}
      </p>
      {Array.from({ length: count }, (_, card) => (
        <Skeleton key={card} className="h-28 w-full rounded-lg" />
      ))}
    </div>
  );
}

/** Props of {@link ReadFailed}. */
interface ReadFailedProps {
  /** The failed read's error, for its trace id. */
  error: unknown;
  /** Reads that page again. */
  onRetry: () => void;
}

/** A failed read: the admin area's sentence, the trace id and 重試 (Q32). */
function ReadFailed({ error, onRetry }: ReadFailedProps) {
  const { t } = useTranslation("admin");
  return (
    <Alert variant="error" className="items-center">
      <CircleAlert aria-hidden="true" />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-(--space-sm)">
        <div className="flex min-w-0 flex-col gap-(--space-xs)">
          <span>{t("state.unavailable")}</span>
          <TraceIdLine traceId={traceIdOf(error)} />
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {t("state.retry")}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/** Props of {@link NextPageSentinel}. */
interface NextPageSentinelProps {
  /** Called once the list's end shows. */
  onShow: () => void;
}

/** An empty mark at the list's end that asks for the next page once it shows (Q29). */
function NextPageSentinel({ onShow }: NextPageSentinelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(onShow);
  useEffect(() => {
    latest.current = onShow;
  }, [onShow]);

  useEffect(() => {
    const node = ref.current;
    if (node === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) latest.current();
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, []);

  return <div ref={ref} aria-hidden="true" className="h-px" />;
}
