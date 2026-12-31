import { Fragment, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { ReviewedOutputData } from "@/api/generated/label-suite.schemas";
import { RowsEnd } from "@/components/answer-controls/rows-end";
import { useRowSteps } from "@/components/answer-controls/use-row-steps";
import { cn } from "@/lib/utils";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import type { StoredPart, StoredRelation } from "../answering/answer-values";
import { segmentOf } from "../answering/dialogue-values";
import { nodesFor, rulesOf } from "../answering/output-rules";
import { LongText } from "./long-text";
import { useMarkWords } from "./use-mark-words";

/** The part of an answer that is written. */
export type ShownAnswer = Pick<ReviewedOutputData, "value" | "bypassed" | "bypassReason">;

/** Props of {@link AnswerText}. */
export interface AnswerTextProps {
  /** The output type with its settings. */
  output: OutputType;
  /** The item. */
  item: AnswerItem;
  /** What the annotator submitted for it. */
  answer: ShownAnswer;
  /** Another answer stands beside it, so its title says of which output type it is. */
  isNamed: boolean;
}

type Labels = readonly string[][];
type Scores = readonly { dimension: string; value: number }[];
type Span = StoredPart & { label: string };

const VALUE = "text-(length:--text-label) leading-[1.8] text-foreground [overflow-wrap:anywhere]";

/** The names that more than one node of a label tree has. */
function sharedNames(nodes: readonly { name: string }[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const { name } of nodes) (seen.has(name) ? shared : seen).add(name);
  return shared;
}

/**
 * The labels by the names the settings give them; the whole path is under the
 * pointer, and stands there itself where the name alone could be another label's.
 */
function LabelNames({ output, paths }: { output: OutputType; paths: Labels }) {
  const { t } = useTranslation("annotationWorkspace");
  const nodes = useMemo(() => nodesFor(output), [output]);
  const shared = useMemo(() => sharedNames(nodes), [nodes]);
  return paths.map((path, index) => {
    const id = path.at(-1) ?? "";
    const node = nodes.find((each) => each.idPath.join() === path.join());
    return (
      <Fragment key={path.join()}>
        {index === 0 ? null : t("review.original.separator")}
        <span title={path.length > 1 ? (node?.path ?? path.join(" › ")) : undefined}>
          {node === undefined ? id : shared.has(node.name) ? node.path : node.name}
        </span>
      </Fragment>
    );
  });
}

/** One score as a number, several with their dimensions. */
function useScoreWords(output: OutputType, item: AnswerItem) {
  const { t } = useTranslation("annotationWorkspace");
  return (scores: Scores) => {
    if (rulesOf(output, item).dimensions.length === 1) return String(scores[0]?.value ?? "");
    return scores
      .map(({ dimension, value }) => t("review.original.score", { name: dimension, value }))
      .join(t("review.original.separator"));
  };
}

/** Props of {@link Entries}. */
interface EntriesProps {
  /** How many there are. */
  count: number;
  /** Each has a line of its own. */
  isLined: boolean;
  /** Writes the one at a place. */
  children: (index: number) => ReactNode;
}

/** The entries of an answer; a long list is drawn in steps as he scrolls. */
function Entries({ count, isLined, children }: EntriesProps) {
  const steps = useRowSteps(count);
  return (
    <ul>
      {steps.rows.map((index) => (
        <Fragment key={index}>
          <li {...steps.placeOf(index)} className={isLined ? "block" : "mr-3.5 inline-block"}>
            {children(index)}
          </li>
          {steps.endAfter === index ? <RowsEnd ref={steps.end} /> : null}
        </Fragment>
      ))}
    </ul>
  );
}

/** Writes a mark with its type, its words and its place. */
function useSpanWords(item: AnswerItem): (span: Span) => string {
  const { t } = useTranslation("annotationWorkspace");
  const write = useMarkWords(item);
  return (span) => {
    const { words, place } = write(span);
    return `${t("review.original.span", { label: span.label, text: words })}${place}`.trimEnd();
  };
}

/** Writes a relation: its three parts, and its type when it has one. */
function useRelationWords(item: AnswerItem): (triple: StoredRelation) => string {
  const { t } = useTranslation("annotationWorkspace");
  const write = useMarkWords(item);
  const part = (mark: StoredPart) => {
    const { words, place } = write(mark);
    return place === "" ? words : `${words} ${place}`;
  };
  return ({ subject, relation, object, type }) => {
    const line = [subject, relation, object].map(part).join(t("review.original.arrow"));
    return type === undefined ? line : `${line}${t("review.original.type", { type })}`;
  };
}

/**
 * The marks by their place in the item, so that every card of a unit has the same
 * order; those without a place come last, as they were stored.
 */
function inTextOrder(spans: readonly Span[], { places }: AnswerItem): readonly Span[] {
  return spans
    .map((span) => ({
      span,
      segment: span.start === undefined ? Number.MAX_SAFE_INTEGER : (segmentOf(span, places) ?? 0),
      start: span.start ?? 0,
    }))
    .sort((a, b) => a.segment - b.segment || a.start - b.start)
    .map(({ span }) => span);
}

/** Marks, one after the other. */
function SpanEntries({ item, spans }: { item: AnswerItem; spans: readonly Span[] }) {
  const write = useSpanWords(item);
  const ordered = useMemo(() => inTextOrder(spans, item), [spans, item]);
  return (
    <Entries count={ordered.length} isLined={false}>
      {(index) => {
        const span = ordered[index];
        return span === undefined ? null : write(span);
      }}
    </Entries>
  );
}

/** Relations, one on each line. */
function RelationEntries({
  item,
  triples,
}: {
  item: AnswerItem;
  triples: readonly StoredRelation[];
}) {
  const write = useRelationWords(item);
  return (
    <Entries count={triples.length} isLined>
      {(index) => {
        const triple = triples[index];
        return triple === undefined ? null : write(triple);
      }}
    </Entries>
  );
}

/** Props of {@link ScrollBox}. */
interface ScrollBoxProps {
  /** The id of its title. */
  labelledBy: string;
  /** Which part of the answer it is; the reason has no frame. */
  part?: "value" | "reason";
  /** It is one text whose line breaks count. */
  isText?: boolean;
  /** What is in it. */
  children: ReactNode;
}

/**
 * A box of its own for what may be long: over 160px it scrolls, so that the
 * decisions stay near. Only then it is a stop of the Tab key.
 */
function ScrollBox({ labelledBy, part = "value", isText = false, children }: ScrollBoxProps) {
  const box = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const measure = () => {
      setScrolls(element.scrollHeight > element.clientHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [children]);
  return (
    <div
      ref={box}
      data-part={part}
      data-testid={part === "reason" ? "ws-original-reason" : undefined}
      {...(scrolls ? { role: "region", "aria-labelledby": labelledBy, tabIndex: 0 } : {})}
      className={cn(
        "max-h-40 overflow-y-auto rounded-(--radius-md) outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        part === "value"
          ? cn(VALUE, "mt-(--space-xs) border border-border px-3 py-(--space-sm)")
          : "mt-0.5 [overflow-wrap:anywhere] text-muted-foreground",
        isText && "whitespace-pre-wrap",
      )}
    >
      {typeof children === "string" ? <LongText text={children} /> : children}
    </div>
  );
}

/** Props of {@link AnswerBody}. */
type AnswerBodyProps = Omit<AnswerTextProps, "isNamed"> & {
  /** The id of its title. */
  titleId: string;
};

/** The value by its shape. */
function AnswerValue({ output, item, answer, titleId }: AnswerBodyProps) {
  const { t } = useTranslation(["annotationWorkspace", "answerControls"]);
  const scoreWords = useScoreWords(output, item);
  const { value, bypassed } = answer;
  const line = (words: ReactNode) => (
    <span data-part="value" className={VALUE}>
      {words}
    </span>
  );
  if (bypassed) return line(t("bypass.label", { ns: "answerControls" }));
  if (value === null) return line(t("review.original.none"));
  if ("paths" in value) return line(<LabelNames output={output} paths={value.paths} />);
  if ("scores" in value) return line(scoreWords(value.scores));
  if ("spans" in value) {
    return (
      <ScrollBox labelledBy={titleId}>
        <SpanEntries item={item} spans={value.spans} />
      </ScrollBox>
    );
  }
  if ("triples" in value) {
    return (
      <ScrollBox labelledBy={titleId}>
        <RelationEntries item={item} triples={value.triples} />
      </ScrollBox>
    );
  }
  return (
    <ScrollBox labelledBy={titleId} isText>
      {value.text}
    </ScrollBox>
  );
}

/** The value, and under one that was bypassed the reason, when one was given. */
function AnswerBody(props: AnswerBodyProps) {
  const { answer, titleId } = props;
  return (
    <>
      <AnswerValue {...props} />
      {answer.bypassed && answer.bypassReason !== "" ? (
        <ScrollBox labelledBy={titleId} part="reason" isText>
          {answer.bypassReason}
        </ScrollBox>
      ) : null}
    </>
  );
}

/**
 * 「標記員原答案」 as text that cannot be changed (spec 04-02 §審核卡 第 9–11
 * 條; annotation-review-unit ui-design §原答案怎麼寫成文字). All of it is
 * there. One that was bypassed has the annotator's reason under it, and says
 * nothing when he gave none. How it is written goes by the shape of the answer
 * and never by the output type's name (Hard Rule 5).
 */
export function AnswerText(props: AnswerTextProps) {
  const { output, item, answer, isNamed } = props;
  const { t } = useTranslation("annotationWorkspace");
  const title = useId();
  return (
    <div data-testid="ws-original-answer" className="min-w-0 text-(length:--text-label)">
      <h3
        id={title}
        className="inline text-(length:--text-label) font-normal text-muted-foreground"
      >
        {isNamed ? t("review.original.named", { name: output.name }) : t("review.original.label")}
      </h3>
      <AnswerBody {...{ output, item, answer }} titleId={title} />
    </div>
  );
}

/** Props of {@link AnswerLine}. */
export interface AnswerLineProps extends Omit<AnswerTextProps, "isNamed"> {
  /** What is written before the value. */
  title: string;
}

/** An answer behind words of its own, where a card has the title of the whole part. */
export function AnswerLine({ title, ...answer }: AnswerLineProps) {
  const id = useId();
  return (
    <div className="min-w-0">
      <span id={id}>{title}</span>
      <AnswerBody {...answer} titleId={id} />
    </div>
  );
}

/** Props of {@link AnswerEntry}. */
export interface AnswerEntryProps extends Pick<AnswerTextProps, "output" | "item"> {
  /** An answer that holds the one entry. */
  value: NonNullable<ShownAnswer["value"]>;
}

/** One entry of an answer by what tells it from the others: a label, a mark, a relation, a dimension. */
export function AnswerEntry({ output, item, value }: AnswerEntryProps) {
  const spanWords = useSpanWords(item);
  const relationWords = useRelationWords(item);
  if ("paths" in value) return <LabelNames output={output} paths={value.paths} />;
  if ("spans" in value) return value.spans.map(spanWords).join();
  if ("triples" in value) return value.triples.map(relationWords).join();
  return "scores" in value ? value.scores.map(({ dimension }) => dimension).join() : null;
}

/** The whole value in a line of text, where it stands inside a button or a sentence. */
export function AnswerWords({ output, item, value }: AnswerEntryProps) {
  const { t } = useTranslation("annotationWorkspace");
  const scoreWords = useScoreWords(output, item);
  const spanWords = useSpanWords(item);
  const relationWords = useRelationWords(item);
  if (Object.values(value).every((held: string | readonly unknown[]) => held.length === 0))
    return t("review.original.none");
  if ("paths" in value) return <LabelNames output={output} paths={value.paths} />;
  if ("scores" in value) return scoreWords(value.scores);
  if ("spans" in value) return value.spans.map(spanWords).join(t("review.original.separator"));
  if ("triples" in value) return value.triples.map(relationWords).join("\n");
  return <LongText text={value.text} />;
}
