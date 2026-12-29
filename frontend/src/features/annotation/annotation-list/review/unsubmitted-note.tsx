import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import { traceIdOf } from "@/api/api-error";
import { Button } from "@/components/ui/button";
import { workspaceHref, type TaskAddress } from "@/lib/annotation-address";
import { groupedCount } from "@/lib/review-summary";

import type { NotifyWorkspace } from "../../annotation-workspace/workspace-notice";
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
  notify: NotifyWorkspace;
}

/** What was pressed and is not answered yet. */
interface Asked {
  /** Which button. */
  what: "more" | "retry";
  /** The entry that takes the focus once it is there. */
  entry: number;
}

/** An entry looks like the small button of a table row, but a long ID wraps inside it. */
const ENTRY =
  "mr-(--space-xs) mb-(--space-xs) h-auto min-h-7.5 max-w-full shrink text-left whitespace-normal [overflow-wrap:anywhere]";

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
  const asked = useRef<Asked | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);

  const { kind } = unsubmitted;
  const isListed = kind === "listed";
  const items = isListed ? unsubmitted.items : [];
  const isAnswered = kind === "failed" || (isListed && !unsubmitted.isReading);
  const moreError = isListed ? unsubmitted.moreError : null;

  const ask = (press: Asked, send: () => void) => {
    // A second press before the first is answered is the same press.
    if (asked.current !== null) return;
    asked.current = press;
    send();
  };

  useEffect(() => {
    const press = asked.current;
    if (press === null || !isAnswered) return;
    asked.current = null;
    setIsRetrying(false);
    if (moreError !== null) {
      const message = tCommon("reviewSummary.moreItemsFailed");
      notify({ variant: "error", message, traceId: traceIdOf(moreError) });
      return;
    }
    const { activeElement: active } = document;
    const isLost = active === null || active === document.body;
    if (!isListed || !(isLost || root.current?.contains(active) === true)) return;
    const links = root.current?.querySelectorAll<HTMLElement>("a") ?? [];
    // Without a new entry the button keeps the focus; another round begins at the first one.
    (links[press.entry] ?? (isLost ? links[0] : undefined))?.focus();
    // `unsubmitted` is new with every answer, one that says the same too.
  }, [unsubmitted, isAnswered, isListed, moreError, notify, tCommon]);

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
          className="flex"
          loading={unsubmitted.isReading}
          data-testid="list-not-submitted-more"
          onClick={() => {
            ask({ what: "more", entry: items.length }, unsubmitted.more);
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
            setIsRetrying(true);
            ask({ what: "retry", entry: 0 }, unsubmitted.retry);
          }}
        >
          {kind === "failed" ? <RefreshCw aria-hidden="true" /> : null}
          {tCommon("annotation.retry")}
        </Button>
      ) : null}
    </div>
  );
}
