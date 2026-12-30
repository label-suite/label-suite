/**
 * The relation builder shared by relation identification alone and the
 * unified preview (ui-design §八種預覽互動「關係識別」, §整合預覽 第 6 條): the
 * three slots, the step buttons, 「退回」 and 「新增」, and the triple list.
 * The selection comes from the text above, which the caller owns.
 */
import { Fragment } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { ControlHeading, type ControlHeadingLevel } from "./control-heading";
import { TAKES_SELECTION } from "./finger-selection";
import { placed, slotLabel, type TextNames, type TextSlot } from "./relation-triples";
import { RowsEnd } from "./rows-end";
import { TextPlace } from "./triple-end";
import { TripleRow } from "./triple-row";
import { ROWS, useDeleteFocus } from "./use-delete-focus";
import {
  type RelationBuilderInput,
  type RelationBuilderState,
  SLOTS,
  useRelationBuilder,
} from "./use-relation-builder";
import { useRowSteps } from "./use-row-steps";

const SLOT_KEY = { e1: "E1", rel: "Rel", e2: "E2" } as const;

/** Props of {@link RelationSteps}. */
interface RelationStepsProps extends TextNames {
  /** The builder's state. */
  builder: RelationBuilderState;
  /** A step that cannot be pressed keeps the focus, for a page that says what happened. */
  keepsFocus: boolean;
}

/** Props of {@link StepButton}. */
interface StepButtonProps extends Pick<RelationStepsProps, "keepsFocus"> {
  /** The step's words. */
  children: string;
  /** It cannot be pressed now. */
  off: boolean;
  /** Pressed. */
  onPress: () => void;
}

/** One step: off, it is disabled, or only says so where the focus must stay on it. */
function StepButton({ children, off, onPress, keepsFocus }: StepButtonProps) {
  return (
    <Button
      type="button"
      variant="primary-solid"
      size="step"
      disabled={off && !keepsFocus}
      aria-disabled={off && keepsFocus ? true : undefined}
      onClick={() => {
        if (!off) onPress();
      }}
    >
      {children}
    </Button>
  );
}

/** The three slots, the current selection and the step buttons. */
function RelationSteps({ builder, itemNames, turnNumbers, keepsFocus }: RelationStepsProps) {
  const { t } = useTranslation("answerControls");
  // A dialogue's place has a part that may be shortened, so it is drawn and not part of the words.
  const label = (slot: TextSlot | null, none: string) => {
    if (slot === null) return none;
    return turnNumbers === undefined ? slotLabel(slot, itemNames) : slot.text;
  };
  const place = (slot: TextSlot | null) =>
    slot === null || turnNumbers === undefined ? null : (
      <TextPlace value={placed(slot)} itemNames={itemNames} turnNumbers={turnNumbers} />
    );
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5 text-(length:--text-label)">
        {SLOTS.map((slot) => (
          <span
            key={slot}
            data-current={builder.next === slot ? "true" : undefined}
            className={cn(
              "min-w-0 rounded-full border-[1.5px] px-2 py-0.5 leading-(--leading-body-zh) font-semibold [overflow-wrap:anywhere]",
              builder.draft[slot] === null
                ? "text-muted-foreground"
                : "bg-accent text-accent-foreground",
              builder.next === slot ? "border-ring" : "border-border",
            )}
          >
            {t(`slot${SLOT_KEY[slot]}`, {
              value: label(builder.draft[slot], t("empty")),
            })}
            {place(builder.draft[slot])}
          </span>
        ))}
        <span className="ml-auto min-w-0 [overflow-wrap:anywhere] text-muted-foreground">
          {t("selection", {
            value: label(builder.selection, t("none")),
          })}
          {place(builder.selection)}
        </span>
      </div>
      <div {...TAKES_SELECTION} className="flex flex-wrap gap-(--space-sm)">
        {SLOTS.map((slot) => (
          <StepButton
            key={slot}
            keepsFocus={keepsFocus}
            off={builder.next !== slot}
            onPress={() => {
              builder.fill(slot);
            }}
          >
            {t(`step${SLOT_KEY[slot]}`)}
          </StepButton>
        ))}
        <StepButton keepsFocus={keepsFocus} off={builder.filled === null} onPress={builder.undo}>
          {t("undo")}
        </StepButton>
        <StepButton keepsFocus={keepsFocus} off={builder.next !== null} onPress={builder.add}>
          {t("add")}
        </StepButton>
      </div>
    </>
  );
}

/** Props of {@link RelationBuilder}. */
export interface RelationBuilderProps extends RelationBuilderInput, TextNames {
  /** The type's name, for the triple list's heading. */
  name: string;
  /** The current semantic types. */
  types: readonly string[];
  /** The level of its small headings; 5 when absent. */
  headingLevel?: ControlHeadingLevel;
  /** Only the triples there are, with nothing to add, change or delete. */
  readOnly?: boolean;
  /** False where no triple can be built: those there are can still be given a type and deleted. */
  builds?: boolean;
  /** What the page says of the triple at a place, from 0; null for nothing. */
  noteOf?: (index: number) => string | null;
}

/** Props of {@link BuilderParts}. */
interface BuilderPartsProps extends RelationStepsProps {
  /** The level of its small headings. */
  headingLevel: ControlHeadingLevel;
}

/** What builds a triple: the help, the slots and steps, and why one was refused. */
function BuilderParts({ headingLevel, ...steps }: BuilderPartsProps) {
  const { t } = useTranslation("answerControls");
  const { error } = steps.builder;
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <ControlHeading level={headingLevel}>{t("relationType")}</ControlHeading>
        <p className="text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground">
          {t("relationHelp")}
        </p>
      </div>
      <RelationSteps {...steps} />
      {error === null ? null : (
        <p role="alert" className="text-(length:--text-label) text-error">
          {error}
        </p>
      )}
    </>
  );
}

/**
 * The relation part of a preview: 「關係類型」 and its help, the slots and
 * steps, the refusal, and 「已建立的三元組」. Fill E1, Relation and E2 in
 * order; 「新增」 needs all three and 「退回」 undoes the last. Without
 * semantic types a triple has no type badge or button (S101); with them its
 * menu lists exactly the current ones (S102).
 */
export function RelationBuilder(props: RelationBuilderProps) {
  const { name, types, triples, itemNames, turnNumbers, headingLevel = 5, onAnnounce } = props;
  const { readOnly = false } = props;
  const isListOnly = readOnly || props.builds === false;
  const { t } = useTranslation("answerControls");
  const builder = useRelationBuilder(props);
  const keepsFocus = onAnnounce !== undefined;
  const steps = useRowSteps(triples.length);
  const leave = useDeleteFocus(triples.length);
  // The sentence for an empty list asks to add one.
  if (isListOnly && triples.length === 0) return null;
  return (
    <div className="flex flex-col gap-(--space-sm)">
      {isListOnly ? null : (
        <BuilderParts
          builder={builder}
          itemNames={itemNames}
          turnNumbers={turnNumbers}
          keepsFocus={keepsFocus}
          headingLevel={headingLevel}
        />
      )}
      <ControlHeading level={headingLevel}>{t("triples", { name })}</ControlHeading>
      {triples.length === 0 ? (
        <p className="p-(--space-sm) text-(length:--text-meta) leading-(--leading-body-zh) text-muted-foreground">
          {t("noTriples")}
        </p>
      ) : (
        <ul {...ROWS} className="flex flex-col gap-1.5">
          {steps.rows.map((index) => {
            const triple = triples[index];
            if (triple === undefined) return null;
            return (
              <Fragment key={index}>
                <TripleRow
                  triple={triple}
                  types={types}
                  itemNames={itemNames}
                  turnNumbers={turnNumbers}
                  place={steps.placeOf(index)}
                  readOnly={readOnly}
                  note={props.noteOf?.(index)}
                  onType={(type) => {
                    builder.setType(index, type);
                  }}
                  error={builder.rowError(index)}
                  onDelete={(button) => {
                    if (keepsFocus) leave(button);
                    builder.remove(index);
                  }}
                />
                {steps.endAfter === index ? <RowsEnd ref={steps.end} /> : null}
              </Fragment>
            );
          })}
        </ul>
      )}
    </div>
  );
}
