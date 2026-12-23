import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import {
  allowsOverlap,
  labelSettings,
  relationTypeSettings,
  snapSetting,
} from "@/components/answer-controls/answer-settings";
import { BypassRegion, type BypassTickState } from "@/components/answer-controls/bypass-region";
import { BypassTick } from "@/components/answer-controls/bypass-tick";
import { EntityRelationControl } from "@/components/answer-controls/entity-relation-control";
import { PrefillErrorList } from "@/components/answer-controls/prefill-error-list";

import { MissingContent } from "../missing-content";
import { countText } from "../numbers";
import { BypassReason } from "../submission/bypass-reason";
import { sourcesOf, type AnswerItem, type OutputType } from "./answer-blocks";
import { placedSpans, withPlaced } from "./answer-values";
import { controlOf, isOpen } from "./output-controls";
import { skippedText } from "./prefill-notes";
import { useControlWords } from "./use-control-words";
import type { ItemAnswer, OutputAnswer } from "./use-item-answer";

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
}

/** An output type's own answer; every output type of the task has one. */
function answerOf({ outputs }: ItemAnswer, { key }: OutputType): OutputAnswer {
  const found = outputs.find((each) => each.key === key);
  if (found === undefined) throw new Error("an output type without an answer");
  return found;
}

/** Props of {@link SkippedNotes}. */
interface SkippedNotesProps {
  /** The answers of the block's output types. */
  answers: readonly OutputAnswer[];
  /** The item. */
  item: AnswerItem;
}

/** The pre-annotations left out for their places, said once under the text. */
function SkippedNotes({ answers, item }: SkippedNotesProps) {
  const { t } = useTranslation("annotationWorkspace");
  const skipped = answers.flatMap(({ prefilled, start }) => (prefilled ? start.skipped : []));
  return <PrefillErrorList sentences={skipped.map((each) => skippedText(each, item.names, t))} />;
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
}

/** The reason an output type asks for while its own 「無法判定」 is ticked. */
function ReasonOf({ own, answer }: ReasonOfProps) {
  if (!own.bypassed) return null;
  return (
    <BypassReason
      value={own.bypassReason}
      onChange={(reason) => {
        answer.explain(own.key, reason);
      }}
    />
  );
}

/** Props of {@link OutputBlock}. */
export interface OutputBlockProps extends BlockProps {
  /** The output type. */
  output: OutputType;
  /** Another control shows the question already. */
  questionShown: boolean;
}

/**
 * One output type (annotation-answering ui-design §標記卡): its name, when the
 * catalog shows it, its control and 「無法判定」. The name is the block's own in
 * any case, for who cannot see it.
 */
export function OutputBlock(props: OutputBlockProps) {
  const { output, item, answer, announced, announce, questionShown } = props;
  const { t } = useTranslation(["annotationWorkspace", "answerControls"]);
  const id = useId();
  const { Control, disablesItself = false } = controlOf(output);
  const own = answerOf(answer, output);
  const open = isOpen(output, item);
  const tick = tickOf(`${id}-area`, own, answer);

  let body: ReactNode = (
    <p className="text-(length:--text-caption) text-muted-foreground">{t("answer.notInTalk")}</p>
  );
  if (open) {
    body = (
      <BypassRegion tick={tick} wrap={!disablesItself}>
        <Control
          output={output}
          item={item}
          answer={own}
          onChange={(value) => {
            answer.change(output.key, value);
          }}
          questionShown={questionShown}
          announced={announced}
          announce={announce}
          notes={<SkippedNotes answers={[own]} item={item} />}
        />
      </BypassRegion>
    );
  }
  return (
    <section aria-label={output.name} className="flex min-w-0 flex-col gap-3">
      {output.showsPreviewTitle ? (
        <h2 className="text-(length:--text-caption) leading-(--leading-body-zh) font-bold [overflow-wrap:anywhere] text-foreground">
          {output.name}
        </h2>
      ) : null}
      {body}
      {open && output.allowsBypass ? (
        <BypassTick
          ruled={false}
          label={t("bypass.label", { ns: "answerControls" })}
          pressed={tick.on}
          controls={tick.id}
          onToggle={tick.onToggle}
        />
      ) : null}
      <ReasonOf own={own} answer={answer} />
    </section>
  );
}

/** Props of {@link UnifiedBlock}. */
export interface UnifiedBlockProps extends BlockProps {
  /** The output type that marks the entities. */
  entity: OutputType;
  /** The output type that takes them. */
  relation: OutputType;
}

/** 「整合預覽」: the entities and the relations between them, two answers in one block. */
export function UnifiedBlock(props: UnifiedBlockProps) {
  const { entity, relation, item, answer, announced, announce } = props;
  const words = useControlWords(announce);
  const { t, i18n } = useTranslation("annotationWorkspace");
  const id = useId();
  const entities = answerOf(answer, entity);
  const triples = answerOf(answer, relation);
  const marked = entities.value;
  if (marked.kind !== "spans" || triples.value.kind !== "triples") return null;
  const { withheld, cleared } = triples;
  const names = { entity: entity.name, relation: relation.name };
  const linked =
    cleared === 0
      ? t("bypassReason.linked", names)
      : t("bypassReason.linkedCleared", { ...names, n: countText(cleared) });
  const part = (output: OutputType, own: OutputAnswer, name: string, follower?: string) => ({
    name: output.name,
    tick: tickOf(`${id}-${name}`, own, answer, follower),
    allowsBypass: output.allowsBypass,
  });
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <EntityRelationControl
        {...words}
        touchSettle
        refuseOverlap={!allowsOverlap(entity.fields, entity.settings)}
        framed={false}
        headingLevel={3}
        items={sourcesOf(item)}
        labels={labelSettings(entity.fields, entity.settings)}
        entities={placedSpans(marked)}
        onEntities={(spans) => {
          answer.change(entity.key, withPlaced(marked, spans));
        }}
        types={relationTypeSettings(relation.fields, relation.settings)}
        triples={triples.value.triples}
        onTriples={(next) => {
          answer.change(relation.key, { kind: "triples", triples: next });
        }}
        snap={snapSetting(entity.fields, entity.settings)}
        locale={i18n.language}
        omitted={<MissingContent fields={item.missing} announced={announced} />}
        notes={<SkippedNotes answers={[entities, triples]} item={item} />}
        entity={part(entity, entities, "entities", relation.key)}
        linkedNote={withheld ? linked : undefined}
        relation={part(relation, triples, "relations")}
      />
      <ReasonOf own={entities} answer={answer} />
      <ReasonOf own={triples} answer={answer} />
    </div>
  );
}
