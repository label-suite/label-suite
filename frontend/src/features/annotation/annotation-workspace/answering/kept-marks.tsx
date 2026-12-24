import { useTranslation } from "react-i18next";

import { markEvent } from "@/components/answer-controls/announcement";
import { listedSpans } from "@/components/answer-controls/listed-spans";
import { MarkedSpanList } from "@/components/answer-controls/marked-span-list";
import { RelationBuilder } from "@/components/answer-controls/relation-builder";

import type { AnswerItem, OutputType } from "./answer-blocks";
import { labelsFor, relationTypesFor } from "./output-rules";
import { useControlWords } from "./use-control-words";
import type { ItemAnswer, OutputAnswer } from "./use-item-answer";
import { useSources } from "./use-sources";

/** Props of {@link KeptMarks}. */
export interface KeptMarksProps {
  /** The output type with its settings. */
  output: OutputType;
  /** Its own answer. */
  own: OutputAnswer;
  /** The whole answer. */
  answer: ItemAnswer;
  /** The item, in which nothing can be marked. */
  item: AnswerItem;
  /** Takes a sentence for the status line. */
  announce: (sentence: string) => void;
  /** Only to be looked at. */
  readOnly?: boolean;
}

/**
 * What an answer has although nothing in the item can be marked, such as a
 * prefilled entity in a dialogue without any text: it is stored and submitted,
 * so it has to be seen, and
 * each can be deleted. Nothing is drawn without any.
 */
export function KeptMarks(props: KeptMarksProps) {
  const { output, own, answer, item, readOnly = false } = props;
  const { onAnnounce, duplicateMessage } = useControlWords(props.announce);
  const { t } = useTranslation("answerControls");
  const { items } = useSources(item);
  const { value } = own;
  if (value.kind === "spans")
    return (
      <MarkedSpanList
        headingLevel={3}
        title={t("entityList")}
        spans={listedSpans(items, labelsFor(output), value.spans)}
        onDelete={
          readOnly
            ? undefined
            : (index) => {
                const spans = value.spans.filter((_each, i) => i !== index);
                const gone = value.spans[index];
                if (gone !== undefined) onAnnounce(markEvent("deleted", gone, items, spans.length));
                answer.change(output.key, { kind: "spans", spans });
              }
        }
        keepsFocus
      />
    );
  if (value.kind !== "triples") return null;
  return (
    <RelationBuilder
      headingLevel={3}
      name={output.name}
      types={relationTypesFor(output)}
      triples={value.triples}
      onTriples={(triples) => {
        answer.change(output.key, { kind: "triples", triples });
      }}
      itemNames={[]}
      selection={null}
      resolve={() => null}
      refusal=""
      builds={false}
      duplicateMessage={duplicateMessage}
      onAnnounce={onAnnounce}
      readOnly={readOnly}
    />
  );
}
