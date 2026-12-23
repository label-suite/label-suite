/**
 * Joins the shared answer controls to the answer of an item: each takes the
 * output type's settings and its value, and hands the new value back. The
 * table in output-controls.tsx picks one by the interaction.
 */
import { Info } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import {
  allowsOverlap,
  dimensionSettings,
  instructionSettings,
  labelSettings,
  numberSetting,
  relationTypeSettings,
  snapSetting,
  treeOptions,
} from "@/components/answer-controls/answer-settings";
import { EntityControl } from "@/components/answer-controls/entity-control";
import { FreeTextControl } from "@/components/answer-controls/free-text-control";
import { RelationControl } from "@/components/answer-controls/relation-control";
import type { TextSlot } from "@/components/answer-controls/relation-triples";
import { ScoreControl } from "@/components/answer-controls/score-control";
import { SequenceControl } from "@/components/answer-controls/sequence-control";
import { SingleChoiceControl } from "@/components/answer-controls/single-choice-control";
import { sameRange } from "@/components/answer-controls/span-rules";
import { TaxonomySelector } from "@/components/answer-controls/taxonomy-selector";
import { EvidenceBlock } from "@/components/sample-content/evidence-block";
import { Alert, AlertDescription } from "@/components/ui/alert";

import { FieldText, ItemTexts } from "../item-texts";
import { MissingContent } from "../missing-content";
import { countText } from "../numbers";
import { problemText, scoreProblems } from "./answer-check";
import { sourcesOf, type AnswerItem, type OutputType } from "./answer-blocks";
import { placedSpans, withPlaced, type AnswerTriple, type AnswerValue } from "./answer-values";
import { rulesOf } from "./output-rules";
import { useControlWords } from "./use-control-words";
import type { OutputAnswer } from "./use-item-answer";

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
}

/** One of several labels. */
export function ChoiceAnswer({ output, answer: { value }, onChange }: AnswerControlProps) {
  if (value.kind !== "choice") return null;
  return (
    <SingleChoiceControl
      label={output.name}
      options={labelSettings(output.fields, output.settings)}
      value={value.label}
      onChange={(label) => {
        onChange({ kind: "choice", label });
      }}
    />
  );
}

/** Nodes of the label tree. */
export function TreeAnswer({ output, answer: { value }, onChange }: AnswerControlProps) {
  const { t } = useTranslation("annotationWorkspace");
  if (value.kind !== "tree") return null;
  const { selected } = value;
  const limit = numberSetting(output.fields, output.settings);
  return (
    <TaxonomySelector
      label={output.name}
      nodes={treeOptions(output.fields, output.settings)}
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
export function ScoreAnswer({ output, item, answer, onChange }: AnswerControlProps) {
  const { t } = useTranslation("annotationWorkspace");
  const { value, bypassed, refusedScores } = answer;
  if (value.kind !== "scores") return null;
  const { values } = value;
  const dimensions = dimensionSettings(output.fields, output.settings);
  const problems = scoreProblems(values, { ...rulesOf(output, item), refusedScores });
  return (
    <ScoreControl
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
  const { output, item, answer, onChange, announced, notes } = props;
  const { i18n } = useTranslation("annotationWorkspace");
  const { overlapMessage, snapNotice, keyboardSelect, onAnnounce } = useControlWords(
    props.announce,
  );
  const { value } = answer;
  if (value.kind !== "spans") return null;
  return (
    <SequenceControl
      items={sourcesOf(item)}
      labels={labelSettings(output.fields, output.settings)}
      marks={placedSpans(value)}
      onChange={(spans) => {
        onChange(withPlaced(value, spans));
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
  const { output, item, answer, onChange, announced, notes } = props;
  const { i18n } = useTranslation("annotationWorkspace");
  const { overlapMessage, snapNotice, keyboardSelect, onAnnounce } = useControlWords(
    props.announce,
  );
  const { value } = answer;
  if (value.kind !== "spans") return null;
  return (
    <EntityControl
      items={sourcesOf(item)}
      labels={labelSettings(output.fields, output.settings)}
      entities={placedSpans(value)}
      refuseOverlap={!allowsOverlap(output.fields, output.settings)}
      onChange={(spans) => {
        onChange(withPlaced(value, spans));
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

/** The entities the item came with: the ends of its prefilled relations, each place once. */
function entitiesOf(triples: readonly AnswerTriple[]): TextSlot[] {
  const found: TextSlot[] = [];
  for (const { text, position } of triples.flatMap(({ e1, e2 }) => [e1, e2])) {
    if (position === null || found.some((each) => sameRange(each, position))) continue;
    found.push({ ...position, text });
  }
  return found;
}

/** Relations between the entities the item came with. */
export function RelationAnswer(props: AnswerControlProps) {
  const { output, item, answer, onChange, announced, notes } = props;
  const { t } = useTranslation("annotationWorkspace");
  const { keyboardSelect, duplicateMessage, onAnnounce } = useControlWords(props.announce);
  if (answer.value.kind !== "triples" || answer.start.value.kind !== "triples") return null;
  const entities = entitiesOf(answer.start.value.triples);
  return (
    <RelationControl
      name={output.name}
      ruled={false}
      keyboardSelect={keyboardSelect}
      touchSettle
      duplicateMessage={duplicateMessage}
      onAnnounce={onAnnounce}
      items={sourcesOf(item)}
      entities={entities}
      types={relationTypeSettings(output.fields, output.settings)}
      triples={answer.value.triples}
      onTriples={(triples) => {
        onChange({ kind: "triples", triples });
      }}
      notice={
        entities.length === 0 && item.missing.length === 0 ? (
          <Alert variant="info" role="note" data-testid="ws-no-entities">
            <Info aria-hidden="true" />
            <AlertDescription>{t("answer.noEntities")}</AlertDescription>
          </Alert>
        ) : null
      }
      headingLevel={3}
      omitted={<MissingContent fields={item.missing} announced={announced} />}
      notes={notes}
    />
  );
}

/** A text of one's own, under the background and the question. */
export function TextAnswer(props: AnswerControlProps) {
  const { output, item, answer, onChange, questionShown, announced } = props;
  const { t } = useTranslation("annotationWorkspace");
  if (answer.value.kind !== "text") return null;
  const limit = numberSetting(output.fields, output.settings);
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
