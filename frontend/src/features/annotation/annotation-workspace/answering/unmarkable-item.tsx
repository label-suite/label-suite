import { Info } from "lucide-react";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { BypassRegion, type BypassTickState } from "@/components/answer-controls/bypass-region";
import { BypassChip, BypassRow } from "@/components/answer-controls/bypass-tick";
import { ControlHeading } from "@/components/answer-controls/control-heading";
import { Alert, AlertDescription } from "@/components/ui/alert";

import { ItemTexts } from "../item-texts";
import type { AnswerItem } from "./answer-blocks";

/** Props of {@link UnmarkableItem}. */
export interface UnmarkableItemProps {
  /** The item: a list of objects the settings do not say how to read, or a dialogue without a text. */
  item: AnswerItem;
  /** Whether it is read out here that a side of a pair has no content. */
  announced: boolean;
  /** Nothing can be changed any more, so it is not said what to do. */
  readOnly?: boolean;
  /** What the answer has all the same, and what is said about it. */
  children?: ReactNode;
}

/**
 * The item where its marks would be, when nothing in it can be marked
 * (dialogue-answering ui-design §沒有設定對話串欄位): what to do instead stands
 * above, since the content may be long. A pair without one side cannot be
 * submitted at all, which is said in its place.
 */
export function UnmarkableItem(props: UnmarkableItemProps) {
  const { item, announced, readOnly = false, children } = props;
  const { t } = useTranslation("annotationWorkspace");
  // Without any text there is nothing the project leader could set.
  const isNotSet = item.places === "none" && item.missing.length === 0;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {readOnly || !isNotSet ? null : (
        <Alert variant="info" role="note" data-testid="ws-dialogue-not-set">
          <Info aria-hidden="true" />
          <AlertDescription>{t("answer.dialogueNotSet")}</AlertDescription>
        </Alert>
      )}
      <ItemTexts inputs={item.inputs} itemNames={item.names} announced={announced} />
      {children}
    </div>
  );
}

/** One output type of {@link UnmarkableUnified}. */
interface UnmarkablePart {
  /** The output type's name. */
  name: string;
  /** Its 「無法判定」. */
  tick: BypassTickState;
  /** Whether it has one. */
  allowsBypass: boolean;
}

/** Props of {@link UnmarkableUnified}. */
export interface UnmarkableUnifiedProps extends UnmarkableItemProps {
  /** The entities. */
  entity: UnmarkablePart;
  /** The relations between them. */
  relation: UnmarkablePart;
  /** Says that the relations are 「無法判定」 with the entities; given while they are. */
  linkedNote?: string;
}

/**
 * 「整合預覽」 of an item nothing can be marked in: its content once, and the two
 * ticks, which hang together as they do where it can be marked.
 */
export function UnmarkableUnified(props: UnmarkableUnifiedProps) {
  const { entity, relation, linkedNote, readOnly = false } = props;
  const { t } = useTranslation("answerControls");
  const note = useId();
  const title = t("unifiedTitle");
  const isLinked = linkedNote !== undefined;
  const ticks = [
    { ...entity, isLocked: false },
    { ...relation, isLocked: isLinked },
  ].filter(
    ({ allowsBypass, tick, isLocked }) => allowsBypass && (!readOnly || tick.on || isLocked),
  );
  return (
    <section aria-label={title} data-preview="entity_relation" className="flex flex-col gap-2.5">
      <ControlHeading level={2}>{title}</ControlHeading>
      <div className="flex flex-col gap-3">
        <BypassRegion tick={entity.tick} readOnly={readOnly}>
          <UnmarkableItem {...props} />
        </BypassRegion>
        {isLinked ? (
          <p
            id={note}
            role="status"
            data-testid="bypass-linked-note"
            className="text-(length:--text-meta) leading-(--leading-body-zh) text-info"
          >
            {linkedNote}
          </p>
        ) : null}
        {ticks.length === 0 ? null : (
          <BypassRow ruled={false}>
            {ticks.map(({ name, tick, isLocked }) => (
              <BypassChip
                key={tick.id}
                label={t("bypass.prefixed", { name })}
                pressed={tick.on || isLocked}
                locked={isLocked}
                readOnly={readOnly}
                describedBy={isLocked ? note : undefined}
                // Both speak of the one content there is.
                controls={entity.tick.id}
                onToggle={tick.onToggle}
              />
            ))}
          </BypassRow>
        )}
      </div>
    </section>
  );
}
