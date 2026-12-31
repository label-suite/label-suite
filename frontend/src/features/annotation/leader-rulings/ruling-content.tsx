import { useCallback, useId, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

import { answerItem, type OutputType } from "../annotation-workspace/answering/answer-blocks";
import { QuestionCard } from "../annotation-workspace/question-card";
import {
  DisputeItems,
  type ChangeRulings,
} from "../annotation-workspace/review/arbitration/dispute-items";
import {
  answerRuled,
  type RuledContent,
} from "../annotation-workspace/review/arbitration/disputes";
import { NO_RULINGS } from "../annotation-workspace/review/arbitration/unsaved-rulings";
import { useLeadTime } from "../annotation-workspace/submission/use-lead-time";
import { HiddenItems } from "./hidden-items";
import type { UnitReading } from "./leader-reads";
import { QuestionFrame } from "./question-frame";
import { changeRuling } from "./unsaved-leader-rulings";
import { useKept } from "./use-kept-ruling";

/** What the open unit is confirmed from. */
export interface OpenRuling extends RuledContent {
  /** The review it is of. */
  revision: string;
}

/** Takes the focus to an item: to what is chosen of it, or to the first of its choices. */
function focusItem(area: HTMLElement | null, item: number): void {
  const place = area?.querySelector(`[data-ruling-item="${String(item)}"]`);
  const button =
    place?.querySelector<HTMLElement>("button[aria-pressed=true]") ??
    place?.querySelector<HTMLElement>("button");
  button?.focus();
}

/** Props of {@link ConfirmRow}. */
interface ConfirmRowProps {
  /** Why he cannot confirm: his own annotation comes first, or the review has changed. */
  blocked: "own" | "changed" | null;
  isSending: boolean;
  isReloading: boolean;
  onConfirm: () => void;
  onReload: () => void;
}

/** 「確認裁定」, and beside it what keeps it. */
function ConfirmRow({ blocked, isSending, isReloading, onConfirm, onReload }: ConfirmRowProps) {
  const { t } = useTranslation("annotationWorkspace");
  const id = useId();
  const isChanged = blocked === "changed";
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-(--space-sm)">
      <Button
        type="button"
        size="xs"
        variant="neutral-outline"
        data-testid="leader-ruling-confirm"
        aria-disabled={blocked !== null}
        aria-describedby={blocked === null ? undefined : id}
        loading={isSending}
        onClick={onConfirm}
      >
        {t("leader.rulings.confirm")}
      </Button>
      {blocked === null ? null : (
        <span
          id={id}
          role={isChanged ? "alert" : undefined}
          data-testid={isChanged ? "leader-ruling-changed" : "leader-ruling-own-first"}
          className="min-w-0 text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground"
        >
          {isChanged ? t("exception.changed") : t("leader.rulings.ownFirst")}
        </span>
      )}
      {isChanged ? (
        <Button
          type="button"
          size="xs"
          variant="neutral-outline"
          loading={isReloading}
          onClick={onReload}
        >
          {t("exception.reload")}
        </Button>
      ) : null}
    </div>
  );
}

/** What of a reading can be ruled on; null while his own annotation comes first. */
function contentOf(
  { unit }: UnitReading,
  outputTypes: readonly OutputType[],
  rulings: OpenRuling["rulings"],
): OpenRuling | null {
  const { answer, arbitration, reviewRevision } = unit;
  if (answer === null || arbitration === null || reviewRevision === null) return null;
  return { answers: answer, arbitration, outputTypes, rulings, revision: reviewRevision };
}

/** Props of {@link RulingContent}. */
export interface RulingContentProps {
  /** The key of what is kept of the unit. */
  unitKey: string;
  reading: UnitReading;
  outputTypes: readonly OutputType[];
  itemNames: readonly string[];
  /** The id of what says who will read the reasons; undefined where nobody does. */
  audienceId: string | undefined;
  /** 「確認裁定」 was pressed; it is given what to do with the first item that keeps the ruling. */
  onConfirm: (content: OpenRuling, onBlocked: (item: number) => void) => void;
  /** 「重新載入」 was pressed. */
  onReload: () => void;
  isReloading: boolean;
}

/** The question, the items and 「確認裁定」 of a unit that was read. */
export function RulingContent(props: RulingContentProps) {
  const { unitKey: key, reading, outputTypes, itemNames, audienceId } = props;
  const { onConfirm, onReload, isReloading } = props;
  const { kept, isSending } = useKept(key);
  const { fields, hiddenItems, isBlocked } = reading.unit;
  const area = useRef<HTMLDivElement>(null);
  const item = useMemo(() => answerItem(fields, itemNames), [fields, itemNames]);
  const rulings = kept?.rulings ?? NO_RULINGS;
  const change = useCallback<ChangeRulings>(
    (by) => {
      changeRuling(key, by);
    },
    [key],
  );
  const content = useMemo(
    () => contentOf(reading, outputTypes, rulings),
    [reading, outputTypes, rulings],
  );
  const answer = useMemo(() => (content === null ? null : answerRuled(content)), [content]);
  const clock = kept?.clock ?? null;
  useLeadTime(content === null ? null : clock);

  const isChanged = kept?.isChanged === true;
  const blocked = isBlocked ? "own" : isChanged ? "changed" : null;
  // What he chose is of the items of that review; of another one they say nothing.
  const isOfHis = content !== null && kept?.revision === content.revision;
  return (
    <div ref={area} className="min-w-0">
      <div className="my-(--space-sm)">
        <QuestionCard
          fields={fields}
          itemNames={itemNames}
          headingLevel={4}
          frame={(question) => <QuestionFrame>{question}</QuestionFrame>}
        />
      </div>
      {isBlocked ? <HiddenItems items={hiddenItems} outputTypes={outputTypes} /> : null}
      {isOfHis ? (
        <DisputeItems
          items={content.arbitration.items}
          {...{ rulings, change, outputTypes, item, audienceId, answer }}
          readOnly={isSending || isChanged}
        />
      ) : null}
      <ConfirmRow
        {...{ blocked, isSending, isReloading, onReload }}
        onConfirm={() => {
          if (content === null || blocked !== null) return;
          onConfirm(content, (at) => {
            focusItem(area.current, at);
          });
        }}
      />
    </div>
  );
}
