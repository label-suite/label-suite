import { memo, useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { snapSetting } from "@/components/answer-controls/answer-settings";
import { BypassRegion, type BypassTickState } from "@/components/answer-controls/bypass-region";
import { BypassTick } from "@/components/answer-controls/bypass-tick";
import { EntityRelationControl } from "@/components/answer-controls/entity-relation-control";
import { sameValue } from "@/lib/same-value";
import { cn } from "@/lib/utils";

import { MissingContent } from "../missing-content";
import { countText } from "../numbers";
import type { OutputFault } from "../submission/answer-faults";
import { BypassReason } from "../submission/bypass-reason";
import { isMarkable, type AnswerItem, type OutputType } from "./answer-blocks";
import { BlockNotes } from "./block-notes";
import { KeptMarks } from "./kept-marks";
import type { RelationMaterial } from "./control-adapters";
import { controlOf } from "./output-controls";
import type { AnswerSpan, AnswerValue } from "./answer-values";
import { labelsFor, mayOverlap, relationTypesFor } from "./output-rules";
import { undrawnMarks } from "./undrawn-marks";
import { UnmarkableItem, UnmarkableUnified } from "./unmarkable-item";
import { useControlWords } from "./use-control-words";
import type { ItemAnswer, OutputAnswer } from "./use-item-answer";
import { useSources } from "./use-sources";

/** What every block needs besides its output type. */
interface BlockProps {
  /** The item. */
  item: AnswerItem;
  /** The whole answer. */
  answer: ItemAnswer;
  /** Whether it is read out here that a side of a pair has no content. */
  announced: boolean;
  /** Takes a sentence for the status line. */
  announce: (sentence: string) => void;
  /** What is marked as wrong with each output type, by its key; nothing before a button is pressed. */
  faults?: ReadonlyMap<string, OutputFault>;
  /** Only to be looked at: it can be read and selected, and nothing can be changed. */
  readOnly?: boolean;
  /** Whether a reason is asked for while 「無法判定」 is ticked; it is unless this is false. */
  asksReason?: boolean;
}

/** An output type's own answer; every output type of the task has one. */
function answerOf({ outputs }: ItemAnswer, { key }: OutputType): OutputAnswer {
  const found = outputs.find((each) => each.key === key);
  if (found === undefined) throw new Error("an output type without an answer");
  return found;
}

/** Props of {@link MarkedBlock}. */
interface MarkedBlockProps {
  /** The output type's name; left out for a block that names itself. */
  name?: string;
  /** The block. */
  children: ReactNode;
  /** What is wrong with the block's output types. */
  faults: readonly OutputFault[];
}

/**
 * A block, with a red frame and what is wrong under it once a button was
 * pressed. The frame is drawn outside, so nothing in the block moves.
 */
function MarkedBlock({ name, faults, children }: MarkedBlockProps) {
  const { t } = useTranslation("annotationWorkspace");
  const id = useId();
  const isMarked = faults.length > 0;
  // A missing reason is told at its own field.
  const isFramed = faults.some(
    ({ isUnanswered, sentences, said }) => isUnanswered || sentences.length > 0 || said !== null,
  );
  const words = faults.flatMap((fault) =>
    fault.sentences.map((sentence) =>
      // Of two output types in one block it says which one.
      name === undefined ? t("answer.ofOutput", { name: fault.name, sentence }) : sentence,
    ),
  );
  const Tag = name === undefined ? "div" : "section";
  return (
    <Tag
      role={name === undefined && isMarked ? "group" : undefined}
      aria-label={name ?? (isMarked ? faults.map((fault) => fault.name).join() : undefined)}
      tabIndex={isMarked ? -1 : undefined}
      data-testid="ws-output-block"
      data-fault={isMarked ? "" : undefined}
      aria-describedby={words.length === 0 ? undefined : id}
      className={cn(
        "flex min-w-0 flex-col gap-3",
        isFramed && "rounded-(--radius-md) outline-2 outline-offset-8 outline-error",
      )}
    >
      {children}
      {words.length === 0 ? null : (
        <div id={id} className="flex flex-col gap-(--space-xs)">
          {words.map((sentence) => (
            <p
              key={sentence}
              data-testid="ws-output-error"
              className="text-(length:--text-label) text-error"
            >
              {sentence}
            </p>
          ))}
        </div>
      )}
    </Tag>
  );
}

/**
 * The tick of one output type; the area it disables starts over at each press.
 * `follower` is the output type that takes its entities and is emptied with it.
 */
function tickOf(
  id: string,
  { key, bypassed }: OutputAnswer,
  answer: ItemAnswer,
  follower?: string,
): BypassTickState {
  return {
    on: bypassed,
    version: bypassed ? 1 : 0,
    id,
    onToggle: () => {
      answer.bypass(key, !bypassed, follower);
    },
  };
}

/** Props of {@link ReasonOf}. */
interface ReasonOfProps {
  /** The output type's own answer. */
  own: OutputAnswer;
  /** The whole answer. */
  answer: ItemAnswer;
  /** What is wrong with it. */
  fault: OutputFault | undefined;
  /** Only to be looked at. */
  readOnly?: boolean;
}

/** The reason an output type asks for while its own 「無法判定」 is ticked. */
function ReasonOf({ own, answer, fault, readOnly }: ReasonOfProps) {
  const { t } = useTranslation("annotationWorkspace");
  if (!own.bypassed) return null;
  return (
    <BypassReason
      value={own.bypassReason}
      error={fault?.lacksReason === true ? t("bypassReason.missing") : null}
      readOnly={readOnly}
      onChange={(reason) => {
        answer.explain(own.key, reason);
      }}
    />
  );
}

/**
 * Whether a block would be drawn the same: its own output types' answers and
 * what is wrong with them have not changed, nor has anything else. The whole
 * answer changes with every move of a slider, and another block may hold tens
 * of thousands of relations.
 *
 * @param own The block's own output types.
 */
function isDrawnTheSame<Props extends BlockProps>(own: (props: Props) => readonly OutputType[]) {
  return (before: Props, after: Props): boolean => {
    const { answer: old, faults: marked, ...others } = before;
    const { answer, faults, ...rest } = after;
    return (
      old.change === answer.change &&
      Object.entries(rest).every(([name, value]) => Object.is(Reflect.get(others, name), value)) &&
      own(after).every(
        (output) =>
          answerOf(old, output) === answerOf(answer, output) &&
          sameValue(marked?.get(output.key), faults?.get(output.key)),
      )
    );
  };
}

/** Props of {@link OutputBlock}. */
export interface OutputBlockProps extends BlockProps {
  /** The output type. */
  output: OutputType;
  /** Another control shows the question already. */
  questionShown: boolean;
  /** What is around the block has the output type's name already, so the block is no region of that name. */
  isNamedOutside?: boolean;
  /** The entities its relations may connect; absent, the ones the item came with. */
  entities?: readonly AnswerSpan[];
  /** The same for an answer a project leader writes, with what is said about it. */
  material?: RelationMaterial;
}

/**
 * One output type (annotation-answering ui-design §標記卡): its name, when the
 * catalog shows it, its control and 「無法判定」. The name is the block's own in
 * any case, for who cannot see it.
 */
export const OutputBlock = memo(
  function OutputBlock(props: OutputBlockProps) {
    const { output, item, answer, announced, announce, questionShown, faults, readOnly } = props;
    const { asksReason = true, isNamedOutside = false, entities, material } = props;
    const fault = faults?.get(output.key);
    const { t } = useTranslation(["annotationWorkspace", "answerControls"]);
    const id = useId();
    const { Control, disablesItself = false, marksText = false } = controlOf(output);
    const own = answerOf(answer, output);
    const tick = tickOf(`${id}-area`, own, answer);

    const onChange = (value: AnswerValue) => {
      answer.change(output.key, value);
    };
    const notes = <BlockNotes answers={[own]} item={item} />;
    const common = { output, item, answer: own, onChange, readOnly };
    return (
      <MarkedBlock
        name={isNamedOutside ? undefined : output.name}
        faults={fault === undefined ? [] : [fault]}
      >
        {output.showsPreviewTitle ? (
          <h2 className="text-(length:--text-caption) leading-(--leading-body-zh) font-bold [overflow-wrap:anywhere] text-foreground">
            {output.name}
          </h2>
        ) : null}
        <BypassRegion tick={tick} wrap={!disablesItself} readOnly={readOnly}>
          {marksText && !isMarkable(item) ? (
            <UnmarkableItem item={item} announced={announced} readOnly={readOnly}>
              {notes}
              <KeptMarks {...{ output, own, answer, item, announce, readOnly }} />
            </UnmarkableItem>
          ) : (
            <Control
              {...common}
              questionShown={questionShown}
              announced={announced}
              announce={announce}
              notes={notes}
              entities={entities}
              material={material}
            />
          )}
        </BypassRegion>
        {output.allowsBypass ? (
          <BypassTick
            ruled={false}
            label={t("bypass.label", { ns: "answerControls" })}
            pressed={tick.on}
            controls={tick.id}
            onToggle={tick.onToggle}
            readOnly={readOnly}
          />
        ) : null}
        {asksReason ? (
          <ReasonOf own={own} answer={answer} fault={fault} readOnly={readOnly} />
        ) : null}
      </MarkedBlock>
    );
  },
  isDrawnTheSame<OutputBlockProps>(({ output }) => [output]),
);

/** Props of {@link UnifiedBlock}. */
export interface UnifiedBlockProps extends BlockProps {
  /** The output type that marks the entities. */
  entity: OutputType;
  /** The output type that takes them. */
  relation: OutputType;
}

/** 「整合預覽」: the entities and the relations between them, two answers in one block. */
export const UnifiedBlock = memo(
  function UnifiedBlock(props: UnifiedBlockProps) {
    const { entity, relation, item, answer, announced, announce, faults, readOnly } = props;
    const { asksReason = true } = props;
    const controlWords = useControlWords(announce);
    const sources = useSources(item);
    const { t, i18n } = useTranslation("annotationWorkspace");
    const id = useId();
    const entities = answerOf(answer, entity);
    const triples = answerOf(answer, relation);
    const marked = entities.value;
    if (marked.kind !== "spans" || triples.value.kind !== "triples") return null;
    const { withheld, cleared } = triples;
    const names = { entity: entity.name, relation: relation.name };
    const words = asksReason ? "linked" : "linkedAlone";
    const linked =
      cleared === 0
        ? t(`bypassReason.${words}`, names)
        : t(`bypassReason.${words}Cleared`, { ...names, n: countText(cleared) });
    const part = (output: OutputType, own: OutputAnswer, name: string, follower?: string) => ({
      name: output.name,
      tick: tickOf(`${id}-${name}`, own, answer, follower),
      allowsBypass: output.allowsBypass,
    });
    const notes = <BlockNotes answers={[entities, triples]} item={item} />;
    const parts = {
      entity: part(entity, entities, "entities", relation.key),
      linkedNote: withheld ? linked : undefined,
      relation: part(relation, triples, "relations"),
    };
    return (
      <MarkedBlock faults={[entity, relation].flatMap(({ key }) => faults?.get(key) ?? [])}>
        {isMarkable(item) ? (
          <EntityRelationControl
            {...controlWords}
            {...parts}
            touchSettle
            readOnly={readOnly}
            refuseOverlap={!mayOverlap(entity)}
            framed={false}
            headingLevel={3}
            {...sources}
            labels={labelsFor(entity)}
            entities={marked.spans}
            drawn={undrawnMarks(marked.spans, item).drawn}
            onEntities={(spans) => {
              answer.change(entity.key, { kind: "spans", spans });
            }}
            types={relationTypesFor(relation)}
            triples={triples.value.triples}
            onTriples={(next) => {
              answer.change(relation.key, { kind: "triples", triples: next });
            }}
            snap={snapSetting(entity.fields, entity.settings)}
            locale={i18n.language}
            omitted={<MissingContent fields={item.missing} announced={announced} />}
            notes={notes}
          />
        ) : (
          <UnmarkableUnified {...parts} item={item} announced={announced} readOnly={readOnly}>
            {notes}
            <KeptMarks {...{ answer, item, announce, readOnly }} output={entity} own={entities} />
            <KeptMarks {...{ answer, item, announce, readOnly }} output={relation} own={triples} />
          </UnmarkableUnified>
        )}
        {(asksReason ? [entities, triples] : []).map((own) => (
          <ReasonOf
            key={own.key}
            own={own}
            answer={answer}
            fault={faults?.get(own.key)}
            readOnly={readOnly}
          />
        ))}
      </MarkedBlock>
    );
  },
  isDrawnTheSame<UnifiedBlockProps>(({ entity, relation }) => [entity, relation]),
);
