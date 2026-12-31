import { CircleAlert } from "lucide-react";
import { memo } from "react";
import { useTranslation } from "react-i18next";

import type { ArbitrationItemData } from "@/api/generated/label-suite.schemas";
import { LeavingRelations } from "@/components/ruling/leaving-relations";
import { RulingItem } from "@/components/ruling/ruling-item";
import { Alert, AlertDescription } from "@/components/ui/alert";
import type { FinalAnswer, Misfit } from "@/lib/final-answer";

import type { AnswerItem, OutputType } from "../../answering/answer-blocks";
import { useRelationName } from "../use-mark-words";
import { misfitWords } from "./misfit-words";
import { ItemName, SideWords } from "./side-words";
import { chosen, reasoned, rulingOf, type MadeRuling, type Rulings } from "./unsaved-rulings";

/** Changes what he has chosen. */
export type ChangeRulings = (by: (rulings: Rulings) => Rulings) => void;

/** Props of {@link Dispute}. */
interface DisputeProps extends Pick<DisputeItemsProps, "change" | "audienceId" | "readOnly"> {
  /** What is in dispute. */
  disputed: ArbitrationItemData;
  /** Which one it is, from 0. */
  index: number;
  output: OutputType;
  item: AnswerItem;
  /** What he has chosen. */
  made: MadeRuling;
  /** Why the choice does not fit; undefined while nothing is said. */
  misfit: Misfit["code"] | undefined;
}

/** One item; a unit may have hundreds, and only the one he works on is drawn again. */
const Dispute = memo(function Dispute(props: DisputeProps) {
  const { change, disputed, index, output, item, made, misfit } = props;
  const { t } = useTranslation("common");
  const { annotator, reviewer, isWhole, reviewerDecision, reviewerReason } = disputed;
  return (
    <RulingItem
      {...{ index, reviewerReason }}
      name={
        <ItemName
          {...{ output, item }}
          entry={isWhole ? null : (annotator.value ?? reviewer.value)}
        />
      }
      annotator={<SideWords {...{ output, item }} side={annotator} />}
      reviewer={<SideWords {...{ output, item }} side={reviewer} decision={reviewerDecision} />}
      choice={made.choice}
      reason={made.reason}
      conflict={misfit === undefined ? null : misfitWords(misfit, output, t)}
      audienceId={props.audienceId}
      readOnly={props.readOnly}
      onChoose={(choice) => {
        change((now) => chosen(now, index, choice));
      }}
      onReason={(why) => {
        change((now) => reasoned(now, index, why));
      }}
    />
  );
});

/** Props of {@link Leaving}. */
type LeavingProps = Pick<DisputeItemsProps, "answer" | "outputTypes" | "item">;

/** What the choices of now take out of the final answer besides. */
function Leaving({ answer, outputTypes, item }: LeavingProps) {
  const write = useRelationName(item);
  const { leaving = [], undecidableWith = [] } = answer ?? {};
  const nameOf = (type: string) => outputTypes.find(({ key }) => key === type)?.name ?? type;
  return (
    <LeavingRelations
      relations={leaving.flatMap(({ relation }) => relation.triples.map(write))}
      undecidableWith={undecidableWith.map(({ outputType, source }) => ({
        relation: nameOf(outputType),
        entity: nameOf(source),
      }))}
    />
  );
}

/** Props of {@link DisputeItems}. */
export interface DisputeItemsProps {
  /** What is in dispute, in order. */
  items: readonly ArbitrationItemData[];
  /** What he has chosen of it. */
  rulings: Rulings;
  /** Changes that; it has to stay the same function while the unit does. */
  change: ChangeRulings;
  /** What the choices of now end with. */
  answer: FinalAnswer | null;
  /** The task's output types with their names in the language of now, in order. */
  outputTypes: readonly OutputType[];
  /** The item of the data. */
  item: AnswerItem;
  /** The id of what says who will read the reasons. */
  audienceId: string | undefined;
  /** The ruling is on its way, or what it is of has changed. */
  readOnly: boolean;
}

/**
 * Everything of a unit that is ruled on, item by item, and what leaves with it
 * (spec 04-02 §仲裁版面; spec 03-03 §負責人裁定 第 3 條): the same for an arbiter
 * and for a project leader.
 */
export function DisputeItems(props: DisputeItemsProps) {
  const { items, rulings, outputTypes, item, answer } = props;
  const { change, audienceId, readOnly } = props;
  const { t } = useTranslation("annotationWorkspace");
  return (
    <>
      {items.map((disputed, index) => {
        const output = outputTypes.find((each) => each.key === disputed.outputType);
        // Of an output type that is not on the screen nothing can be read, and that is said.
        return output === undefined ? (
          <Alert key={disputed.outputType} variant="error" className="mt-2.5">
            <CircleAlert aria-hidden="true" />
            <AlertDescription>{t("question.incomplete")}</AlertDescription>
          </Alert>
        ) : (
          <Dispute
            key={`${disputed.outputType}${disputed.itemKey}`}
            {...{ disputed, index, output, item, change, audienceId, readOnly }}
            made={rulingOf(rulings, index)}
            misfit={rulings.misfits.find((each) => each.item === index)?.code}
          />
        );
      })}
      <Leaving {...{ answer, outputTypes, item }} />
    </>
  );
}
