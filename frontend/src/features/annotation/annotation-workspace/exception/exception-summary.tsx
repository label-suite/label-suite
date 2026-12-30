import { Fragment } from "react";
import { useTranslation } from "react-i18next";

import type { ExceptionItemContentData } from "@/api/generated/label-suite.schemas";
import { LeavingRelations } from "@/components/ruling/leaving-relations";

import type { AnswerItem, OutputType } from "../answering/answer-blocks";
import { countText } from "../numbers";
import { ItemName, SideWords } from "../review/arbitration/side-words";
import { useRelationName } from "../review/use-mark-words";
import type { ExceptionAction, ExceptionOutcome } from "./exception-outcome";

/** Props of {@link ExceptionSummary}. */
export interface ExceptionSummaryProps {
  /** What he has chosen; null while nothing is. */
  action: ExceptionAction | null;
  /** What that would leave; null while it is not known. */
  outcome: ExceptionOutcome | null;
  /** What the platform gives of the exception. */
  content: ExceptionItemContentData;
  /** The item's output type with its name in the language of now. */
  output: OutputType;
  /** The task's output types, in order. */
  outputTypes: readonly OutputType[];
  /** The item of the data. */
  item: AnswerItem;
}

/** Which other items an answer of his own settles with it, and which it takes the place of. */
function Replaced({
  content,
  output,
  item,
}: Pick<ExceptionSummaryProps, "content" | "output" | "item">) {
  const { t } = useTranslation(["annotationWorkspace", "common"]);
  const { items, openItem } = content;
  const others = items.filter(
    ({ outputType }, index) => outputType === output.key && index !== openItem,
  );
  const left = others.filter(({ outcome }) => outcome === "pending");
  const settled = others.filter(({ outcome }) => outcome !== "pending");
  const named = (list: typeof others) =>
    list.map(({ isWhole, annotator, reviewer }, index) => (
      <Fragment key={index}>
        {index === 0 ? null : t("ruling.separator", { ns: "common" })}
        <ItemName
          {...{ output, item }}
          entry={isWhole ? null : (annotator.value ?? reviewer.value)}
        />
      </Fragment>
    ));
  const words = { output: output.name, n: countText(left.length) };
  return (
    <>
      <p>
        {left.length === 0
          ? t("exception.custom.replaces", words)
          : t(`exception.custom.${left.length === 1 ? "replacesOther" : "replacesOthers"}`, words)}
        {named(left)}
      </p>
      {settled.length === 0 ? null : (
        <p>
          {t(`exception.custom.${settled.length === 1 ? "settledOne" : "settled"}`, {
            n: countText(settled.length),
          })}
          {named(settled)}
        </p>
      )}
    </>
  );
}

/**
 * What 「確認處置」 would do (spec 04-02 §例外處置畫面的外殼 第 3 條「彙整」): the
 * choice with what would really be stored, and what leaves with it. It is read
 * out as it changes and keeps nothing from being confirmed.
 */
export function ExceptionSummary(props: ExceptionSummaryProps) {
  const { action, outcome, content, output, outputTypes, item } = props;
  const { t } = useTranslation("annotationWorkspace");
  const write = useRelationName(item);
  const nameOf = (type: string) => outputTypes.find(({ key }) => key === type)?.name ?? type;
  const value = outcome?.value ?? null;
  const chosen = action === null ? "" : t(`exception.action.${action}`);
  return (
    <div className="mb-(--space-sm) min-w-0">
      <div
        role="status"
        data-testid="ws-exception-pool-summary"
        className="text-(length:--text-label) leading-(--leading-body-zh) [overflow-wrap:anywhere] text-muted-foreground"
      >
        {action === null ? (
          <p>{t("exception.unchosen")}</p>
        ) : value === null ? (
          <p>{t("exception.chosen", { action: chosen })}</p>
        ) : (
          <p className="whitespace-pre-line">
            {t("exception.chosenValue", { action: chosen })}
            <SideWords {...{ output, item }} side={value} />
          </p>
        )}
        {action === "custom" ? <Replaced {...{ content, output, item }} /> : null}
      </div>
      <LeavingRelations
        relations={(outcome?.leaving ?? []).map(write)}
        undecidableWith={(outcome?.undecidableWith ?? []).map(({ outputType, source }) => ({
          relation: nameOf(outputType),
          entity: nameOf(source),
        }))}
      />
      {(outcome?.emptied ?? []).map((type) => (
        <p
          key={type}
          role="status"
          className="mt-1.5 text-(length:--text-label) leading-(--leading-body-zh) [overflow-wrap:anywhere]"
        >
          {t("exception.allLeave", { relation: nameOf(type) })}
        </p>
      ))}
    </div>
  );
}
