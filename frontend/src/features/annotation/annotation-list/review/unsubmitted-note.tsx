import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { traceIdOf } from "@/api/api-error";
import { Button } from "@/components/ui/button";
import { workspaceHref, type TaskAddress } from "@/lib/annotation-address";
import { groupedCount } from "@/lib/review-summary";

import type { NotifyClosable } from "../../annotation-workspace/workspace-notice";
import type { UnsubmittedItems } from "./use-unsubmitted-items";

/** Props of {@link UnsubmittedNote}. */
export interface UnsubmittedNoteProps {
  /** How many items nobody has submitted yet, as the summary counts them; more than 0. */
  count: number;
  /** The items read so far. */
  unsubmitted: UnsubmittedItems;
  /** What the address says; an entry carries its view. */
  address: TaskAddress;
  /** Shows a notice. */
  notify: NotifyClosable;
}

/** What was pressed and is not answered yet. */
interface Asked {
  /** The entry that takes the focus once it is there. */
  entry: number;
  /** How often the list had begun anew by then. */
  resets: number;
}

/** An entry looks like the small button of a table row, but a long ID wraps inside it. */
const ENTRY =
  "mr-(--space-xs) mb-(--space-xs) h-auto min-h-7.5 max-w-full shrink text-left whitespace-normal [overflow-wrap:anywhere]";

/** Focuses what a press led to, unless he has moved the focus out of `root` since. */
function focusEntry(root: HTMLElement | null, { entry, resets }: Asked, resetsNow: number): void {
  const { activeElement: active } = document;
  const isLost = active === null || active === document.body;
  if (!isLost && root?.contains(active) !== true) return;
  const links = root?.querySelectorAll<HTMLElement>("a") ?? [];
  // Another round begins at the first entry; without a new one the button keeps the focus.
  const added = resetsNow === resets ? links[entry] : links[0];
  (added ?? (isLost ? links[0] : undefined))?.focus();
}

/** What the two buttons ask for: one press at a time, and what follows once it is answered. */
function usePress(
  root: RefObject<HTMLDivElement | null>,
  unsubmitted: UnsubmittedItems,
  notify: NotifyClosable,
) {
  const { t } = useTranslation("common");
  const asked = useRef<Asked | null>(null);
  /** Closes the notice of the page that failed last. */
  const closeNotice = useRef<() => void>(undefined);
  const [isRetrying, setIsRetrying] = useState(false);

  const listed = unsubmitted.kind === "listed" ? unsubmitted : null;
  const isAnswered = unsubmitted.kind === "failed" || listed?.isReading === false;
  const resets = listed?.resets ?? 0;

  useEffect(() => {
    const press = asked.current;
    if (press === null || !isAnswered) return;
    asked.current = null;
    setIsRetrying(false);
    if (listed === null) return;
    if (listed.moreError !== null) {
      const message = t("reviewSummary.moreItemsFailed");
      const traceId = traceIdOf(listed.moreError);
      closeNotice.current = notify({ variant: "error", message, traceId });
      return;
    }
    closeNotice.current?.();
    focusEntry(root.current, press, resets);
    // `unsubmitted` is new with every answer, also one that fails just as the last did.
  }, [root, unsubmitted, listed, isAnswered, resets, notify, t]);

  return {
    isRetrying,
    ask: (what: "more" | "retry", send: () => void) => {
      // A second press before the first is answered is the same press.
      if (asked.current !== null) return;
      asked.current = { entry: listed?.items.length ?? 0, resets };
      setIsRetrying(what === "retry");
      send();
    },
  };
}

/**
 * How many items of the run nobody has submitted yet, with a way to each of them
 * (reviewer-list-summary ui-design §尚未送出的說明列; spec 04-01 §沒有人提交的樣本).
 * An entry is a link without an annotator: there is no review unit to name. It is
 * put up anew for every task and stage, so an answer that comes late is told and
 * focuses nothing elsewhere.
 */
export function UnsubmittedNote({ count, unsubmitted, address, notify }: UnsubmittedNoteProps) {
  const { t } = useTranslation("annotationList");
  const { t: tCommon } = useTranslation("common");
  const root = useRef<HTMLDivElement>(null);
  const { ask, isRetrying } = usePress(root, unsubmitted, notify);
  const { kind } = unsubmitted;
  const isListed = kind === "listed";
  const items = isListed ? unsubmitted.items : [];

  const hrefOf = (id: string) => workspaceHref({ ...address, annotatorId: null }, id);
  return (
    <div
      ref={root}
      className="min-w-0 text-(length:--text-caption) text-muted-foreground"
      data-testid="list-not-submitted-note"
    >
      <span>{t("unsubmitted.note", { n: groupedCount(count) })}</span>
      {items.map(({ datasetItemId, sampleId }) => (
        <Button key={datasetItemId} asChild variant="neutral-outline" size="xs" className={ENTRY}>
          <Link to={hrefOf(datasetItemId)} data-testid="list-not-submitted-entry">
            {t("unsubmitted.entry", { id: sampleId })}
          </Link>
        </Button>
      ))}
      {isListed && unsubmitted.hasMore ? (
        <Button
          type="button"
          variant="outline"
          className="flex font-semibold"
          loading={unsubmitted.isReading}
          data-testid="list-not-submitted-more"
          onClick={() => {
            ask("more", unsubmitted.more);
          }}
        >
          {t("unsubmitted.more")}
        </Button>
      ) : null}
      {kind === "failed" || (isRetrying && !isListed) ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          loading={kind !== "failed"}
          onClick={() => {
            if (kind !== "failed") return;
            ask("retry", unsubmitted.retry);
          }}
        >
          {kind === "failed" ? <RefreshCw aria-hidden="true" /> : null}
          {tCommon("annotation.retry")}
        </Button>
      ) : null}
    </div>
  );
}
