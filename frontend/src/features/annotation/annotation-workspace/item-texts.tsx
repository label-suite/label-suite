import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import type { ItemFieldData, ItemTurnData } from "@/api/generated/label-suite.schemas";
import { DialogueThread } from "@/components/sample-content/dialogue-thread";
import { RawValue } from "@/components/sample-content/raw-value";
import { SampleContent } from "@/components/sample-content/sample-content";
import { SegmentBlock } from "@/components/sample-content/segment-block";
import { cn } from "@/lib/utils";

import { threadTurn } from "./dialogue-turns";
import { missingInputs, segmentNames } from "./item-pair";
import { MissingContent } from "./missing-content";

/** Props of {@link FieldText}. */
export interface FieldTextProps {
  /** The field. */
  field: ItemFieldData;
}

/** Every turn of a dialogue, only to be read. */
function Turns({ turns }: { turns: readonly ItemTurnData[] }) {
  const { t } = useTranslation("annotationWorkspace");
  const drawn = useMemo(() => turns.map((turn) => threadTurn(turn, t)), [turns, t]);
  return <DialogueThread look="full" turns={drawn} empty={t("question.empty")} />;
}

/** One field's whole content; the card around it is the only frame. */
export function FieldText({ field }: FieldTextProps) {
  const { t } = useTranslation("annotationWorkspace");
  if (field.turns !== null) return <Turns turns={field.turns} />;
  if (field.format === "raw_turns")
    return <RawValue title={t("question.rawTurns")} text={field.text} />;
  const content =
    field.text === ""
      ? ({ kind: "empty", note: t("question.empty") } as const)
      : ({ kind: field.format === "json" ? "raw" : "text", text: field.text } as const);
  return <SampleContent framed={false} testId="ws-field-text" content={content} />;
}

/** Props of {@link ItemTexts}. */
export interface ItemTextsProps {
  /** The input fields, in order. */
  inputs: readonly ItemFieldData[];
  /** The task's names for the texts of a pair; empty when the item is not a pair. */
  itemNames: readonly string[];
  /** Whether it is read out that a side has no content; false where it was said before. */
  announced?: boolean;
}

/**
 * The item's own texts. A pair stands in two columns where the place has the
 * room, and is not drawn at all when one side has no content. Without a pair,
 * each field has its name once there are two.
 */
export function ItemTexts({ inputs, itemNames, announced = true }: ItemTextsProps) {
  const paired = segmentNames(inputs, itemNames);
  const isPair = paired.length > 0;
  const missing = missingInputs(inputs, itemNames);
  if (missing.length > 0) {
    return (
      <div className="flex min-w-0 flex-col gap-(--space-md)">
        <MissingContent fields={missing} announced={announced} />
      </div>
    );
  }
  const names = isPair ? paired : inputs.map(({ name }) => (inputs.length > 1 ? name : null));
  return (
    <div className="@container min-w-0">
      <div
        data-testid={isPair ? "ws-item-pair" : undefined}
        className={cn(
          "min-w-0 gap-(--space-md)",
          isPair ? "grid grid-cols-1 items-start @sm:grid-cols-2" : "flex flex-col",
        )}
      >
        {inputs.map((field, index) => (
          <SegmentBlock key={field.name} name={names[index] ?? null}>
            <FieldText field={field} />
          </SegmentBlock>
        ))}
      </div>
    </div>
  );
}
