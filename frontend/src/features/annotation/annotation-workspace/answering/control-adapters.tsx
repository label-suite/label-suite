/**
 * Joins the shared answer controls to the answer of an item: each takes the
 * output type's settings and its value, and hands the new value back. The
 * table in output-controls.tsx picks one by the interaction.
 */
import { Info } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import {
  dimensionSettings,
  instructionSettings,
  snapSetting,
} from "@/components/answer-controls/answer-settings";
import { EntityControl } from "@/components/answer-controls/entity-control";
import { FreeTextControl } from "@/components/answer-controls/free-text-control";
import { RelationControl } from "@/components/answer-controls/relation-control";
import { ScoreControl } from "@/components/answer-controls/score-control";
import { SequenceControl } from "@/components/answer-controls/sequence-control";
import type { RelationDraft } from "@/components/answer-controls/use-relation-builder";
import { SingleChoiceControl } from "@/components/answer-controls/single-choice-control";
import { TaxonomySelector } from "@/components/answer-controls/taxonomy-selector";
import { EvidenceBlock } from "@/components/sample-content/evidence-block";
import { Alert, AlertDescription } from "@/components/ui/alert";

import { FieldText, ItemTexts } from "../item-texts";
import { MissingContent } from "../missing-content";
import { countText } from "../numbers";
import { problemText, scoreProblems } from "./answer-check";
import type { AnswerItem, OutputType } from "./answer-blocks";
import { placedSpans, type AnswerSpan, type AnswerValue } from "./answer-values";
import {
  labelsFor,
  limitFor,
  mayOverlap,
  nodesFor,
  relationTypesFor,
  rulesOf,
} from "./output-rules";
import { entitiesOf } from "./prefilled-entities";
import { undrawnMarks } from "./undrawn-marks";
import { useControlWords } from "./use-control-words";
import type { OutputAnswer } from "./use-item-answer";
import { useSources } from "./use-sources";

/** What the relations of an answer of his own may connect: the platform gives it, not a prefill. */
export interface RelationMaterial {
  /** The entities, in the text's order. */
  entities: readonly AnswerSpan[];
  /** Whether they are listed under the text, too. */
  isListed: boolean;
  /** Said when there are none. */
  noneWords: string;
  /** What is said in the row of a relation, by its place from 0; null for nothing. */
  noteOf: (index: number) => string | null;
  /** The parts of a relation he has not added yet, which are kept with the answer; null for none. */
  draft: RelationDraft | null;
  onDraft: (draft: RelationDraft) => void;
}

/** Props of every control of the table. */
export interface AnswerControlProps {
  /** The output type with its settings. */
  output: OutputType;
  /** The item. */
  item: AnswerItem;
  /** The answer so far. */
  answer: OutputAnswer;
  /** The answer changed. */
  onChange: (value: AnswerValue) => void;
  /** Another control shows the question, so this one does not repeat it. */
  questionShown: boolean;
  /** Whether it is read out here that a side of a pair has no content. */
  announced: boolean;
  /** Takes a sentence for the status line. */
  announce: (sentence: string) => void;
  /** What is said under the text, such as the pre-annotations left out. */
  notes?: ReactNode;
  /** Only to be looked at: it can be read and selected, and nothing can be changed. */
  readOnly?: boolean;
  /**
   * The entities a relation may connect, which are listed too; absent, they are
   * the ones the item came with. Only relations look at it.
   */
  entities?: readonly AnswerSpan[];
  /** The same for an answer of his own, with what is said about it. Only relations look at it. */
  material?: RelationMaterial;
}

/** One of several labels. */
export function ChoiceAnswer(props: AnswerControlProps) {
  const { output, answer, onChange, readOnly } = props;
  const { value } = answer;
  if (value.kind !== "choice") return null;
  return (
    <SingleChoiceControl
      readOnly={readOnly}
      label={output.name}
      options={labelsFor(output)}
      value={value.label}
      onChange={(label) => {
        onChange({ kind: "choice", label });
      }}
    />
  );
}

/** Nodes of the label tree. */
export function TreeAnswer(props: AnswerControlProps) {
  const { output, answer, onChange, readOnly } = props;
  const { value } = answer;
  const { t } = useTranslation("annotationWorkspace");
  if (value.kind !== "tree") return null;
  const { selected } = value;
  const limit = limitFor(output);
  return (
    <TaxonomySelector
      readOnly={readOnly}
      label={output.name}
      nodes={nodesFor(output)}
      selected={selected}
      limit={limit}
      limitMessage={t("answer.limit", { n: countText(limit) })}
      phoneSheet={false}
      keepsFocus
      errors={[]}
      onToggle={(id) => {
        const next = selected.includes(id)
          ? selected.filter((each) => each !== id)
          : [...selected, id];
        onChange({ kind: "tree", selected: next });
      }}
    />
  );
}

/** A score for each dimension; a prefilled one out of its range says so until it is given again. */
export function ScoreAnswer(props: AnswerControlProps) {
  const { output, item, answer, onChange, readOnly } = props;
  const { t } = useTranslation("annotationWorkspace");
  const { value, bypassed, refusedScores } = answer;
  if (value.kind !== "scores") return null;
  const { values } = value;
  const dimensions = dimensionSettings(output.fields, output.settings);
  const problems = scoreProblems(values, { ...rulesOf(output, item), refusedScores });
  return (
    <ScoreControl
      readOnly={readOnly}
      dimensions={dimensions.map(({ name, ...range }) => ({ ...range, name: String(name) }))}
      values={values}
      onChange={(index, score) => {
        onChange({ kind: "scores", values: values.map((each, i) => (i === index ? score : each)) });
      }}
      unscored={t("answer.unscored")}
      cleared={bypassed}
      errors={problems.map((problem) => (problem === null ? null : problemText(problem, [], t)))}
    />
  );
}

/** Ranges of the text that never overlap. */
export function SequenceAnswer(props: AnswerControlProps) {
  const { output, item, answer, onChange, announced, notes, readOnly } = props;
  const { i18n } = useTranslation("annotationWorkspace");
  const { overlapMessage, snapNotice, keyboardSelect, onAnnounce } = useControlWords(
    props.announce,
  );
  const sources = useSources(item);
  const { value } = answer;
  if (value.kind !== "spans") return null;
  return (
    <SequenceControl
      readOnly={readOnly}
      {...sources}
      labels={labelsFor(output)}
      marks={value.spans}
      onChange={(spans) => {
        onChange({ kind: "spans", spans });
      }}
      snap={snapSetting(output.fields, output.settings)}
      locale={i18n.language}
      headingLevel={3}
      overlapMessage={overlapMessage}
      snapNotice={snapNotice}
      keyboardSelect={keyboardSelect}
      touchSettle
      onAnnounce={onAnnounce}
      omitted={<MissingContent fields={item.missing} announced={announced} />}
      notes={notes}
    />
  );
}

/** Entities in the text. */
export function EntityAnswer(props: AnswerControlProps) {
  const { output, item, answer, onChange, announced, notes, readOnly } = props;
  const { i18n } = useTranslation("annotationWorkspace");
  const { overlapMessage, snapNotice, keyboardSelect, onAnnounce } = useControlWords(
    props.announce,
  );
  const sources = useSources(item);
  const { value } = answer;
  if (value.kind !== "spans") return null;
  return (
    <EntityControl
      readOnly={readOnly}
      {...sources}
      labels={labelsFor(output)}
      entities={value.spans}
      drawn={undrawnMarks(value.spans, item).drawn}
      refuseOverlap={!mayOverlap(output)}
      onChange={(spans) => {
        onChange({ kind: "spans", spans });
      }}
      snap={snapSetting(output.fields, output.settings)}
      locale={i18n.language}
      headingLevel={3}
      overlapMessage={overlapMessage}
      snapNotice={snapNotice}
      keyboardSelect={keyboardSelect}
      touchSettle
      onAnnounce={onAnnounce}
      omitted={<MissingContent fields={item.missing} announced={announced} />}
      notes={notes}
    />
  );
}

/** That there is nothing to connect; the item may be without content, which is said by itself. */
function NoEntities({ words }: { words: string }) {
  return (
    <Alert variant="info" role="note" data-testid="ws-no-entities">
      <Info aria-hidden="true" />
      <AlertDescription>{words}</AlertDescription>
    </Alert>
  );
}

/** The entities to mark in the text and those to list under it; undefined for the prefill's own. */
function givenEntities({ entities, material }: AnswerControlProps) {
  if (material === undefined) return { marked: entities, listed: entities };
  return { marked: material.entities, listed: material.isListed ? material.entities : undefined };
}

/** What the list and the slots of an answer of his own are given. */
const builderOf = ({ noteOf, draft, onDraft }: RelationMaterial) => ({ noteOf, draft, onDraft });

/** Relations between the entities the item came with. */
export function RelationAnswer(props: AnswerControlProps) {
  const { output, item, answer, onChange, announced, notes, readOnly, material } = props;
  const { marked, listed } = givenEntities(props);
  const { t } = useTranslation("annotationWorkspace");
  const { keyboardSelect, duplicateMessage, onAnnounce } = useControlWords(props.announce);
  const sources = useSources(item);
  const given = answer.start.value;
  const entities = useMemo(() => {
    if (marked === undefined) return given.kind === "triples" ? entitiesOf(given.triples) : [];
    return placedSpans({ spans: marked }).map((each) => ({ ...each, text: each.text ?? "" }));
  }, [given, marked]);
  if (answer.value.kind !== "triples") return null;
  const hasNone = (listed ?? entities).length === 0 && item.missing.length === 0;
  return (
    <RelationControl
      readOnly={readOnly}
      name={output.name}
      ruled={false}
      keyboardSelect={keyboardSelect}
      touchSettle
      duplicateMessage={duplicateMessage}
      onAnnounce={onAnnounce}
      {...sources}
      entities={entities}
      listed={listed}
      types={relationTypesFor(output)}
      triples={answer.value.triples}
      onTriples={(triples) => {
        onChange({ kind: "triples", triples });
      }}
      notice={
        hasNone && material === undefined ? <NoEntities words={t("answer.noEntities")} /> : null
      }
      {...(material === undefined ? {} : { builds: !hasNone, ...builderOf(material) })}
      headingLevel={3}
      omitted={<MissingContent fields={item.missing} announced={announced} />}
      notes={
        <>
          {notes}
          {/* Of an answer of his own it stands where the controls would, which could do nothing. */}
          {hasNone && material !== undefined ? <NoEntities words={material.noneWords} /> : null}
        </>
      }
    />
  );
}

/** A text of one's own, under the background and the question. */
export function TextAnswer(props: AnswerControlProps) {
  const { output, item, answer, onChange, questionShown, announced, readOnly } = props;
  const { t } = useTranslation("annotationWorkspace");
  if (answer.value.kind !== "text") return null;
  const limit = limitFor(output);
  return (
    <div className="flex min-w-0 flex-col gap-(--space-lg)">
      {item.evidence.length === 0 ? null : (
        <EvidenceBlock
          title={t("question.evidence")}
          headingLevel={3}
          testId="ws-evidence-card"
          blocks={item.evidence.map((field) => ({
            name: field.name,
            content: <FieldText field={field} />,
          }))}
        />
      )}
      <FreeTextControl
        readOnly={readOnly}
        headingLevel={3}
        instructions={instructionSettings(output.fields, output.settings)}
        content={
          questionShown ? null : (
            <ItemTexts inputs={item.inputs} itemNames={item.names} announced={announced} />
          )
        }
        value={answer.value.text}
        onChange={(text) => {
          onChange({ kind: "text", text });
        }}
        maxLength={limit > 0 ? limit : null}
        limitMessage={t("answer.textLimit", { max: countText(limit) })}
        counter={(count, max) =>
          max === null ? countText(count) : `${countText(count)} / ${countText(max)}`
        }
        disabled={answer.bypassed}
      />
    </div>
  );
}
