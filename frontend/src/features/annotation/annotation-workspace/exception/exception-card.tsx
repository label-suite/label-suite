import { CircleAlert } from "lucide-react";
import { useId, useMemo, type Ref } from "react";
import { useTranslation } from "react-i18next";

import type { ExceptionItemContentData } from "@/api/generated/label-suite.schemas";
import { ReasonAudienceNote } from "@/components/ruling/reason-audience-note";
import { RulingReason } from "@/components/ruling/ruling-reason";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { AnnotationRunType } from "@/lib/annotation-address";
import type { AnswerRelation } from "@/lib/answer-entries";

import type { OutputType } from "../answering/answer-blocks";
import { countText } from "../numbers";
import { ItemName } from "../review/arbitration/side-words";
import { CustomAnswer } from "./custom-answer";
import { DisputeSides } from "./dispute-sides";
import { ExceptionChoices } from "./exception-choices";
import { outcomeOf } from "./exception-outcome";
import { ExceptionSummary } from "./exception-summary";
import { chooseAction, writeReason, writtenOf, type KeptException } from "./unsaved-exceptions";

/** Props of {@link ExceptionCard}. */
export interface ExceptionCardProps {
  /** The key of what is kept of it. */
  exceptionKey: string;
  /** What is kept of the exception. */
  exception: KeptException;
  /** The task's output types with their names in the language of now, in order. */
  outputTypes: readonly OutputType[];
  /** The stage: only the reasons of a dry run are shown to the annotator. */
  runType: AnnotationRunType;
  /** 「確認處置」 was pressed. */
  onConfirm: () => void;
  /** The item's name, which gets the focus when he comes to it. */
  titleRef?: Ref<HTMLHeadingElement>;
  /** One of the four decisions was pressed, and nothing has been drawn anew yet. */
  onChoosing?: () => void;
  /** The four decisions, which stay where they are on the screen. */
  choicesRef?: Ref<HTMLDivElement>;
}

const NOTHING: ReadonlySet<AnswerRelation> = new Set();

/** Props of {@link OpenItem}. */
interface OpenItemProps extends ExceptionCardProps {
  disputed: ExceptionItemContentData["items"][number];
  output: OutputType;
}

/** Which item it is; it gets the focus when he comes to it. */
function ItemTitle({ id, exception, output, disputed, titleRef }: OpenItemProps & { id: string }) {
  const { isWhole, annotator, reviewer } = disputed;
  return (
    <h4
      ref={titleRef}
      id={id}
      tabIndex={-1}
      data-testid="ws-exception-pool-item-name"
      className="mb-1.5 text-(length:--text-label) font-semibold [overflow-wrap:anywhere] outline-none"
    >
      <ItemName
        output={output}
        item={exception.item}
        entry={isWhole ? null : (annotator.value ?? reviewer.value)}
      />
    </h4>
  );
}

/** The item with what he decides by, the four decisions, his reason and what they lead to. */
function OpenItem(props: OpenItemProps) {
  const { exceptionKey: key, exception, outputTypes, output, disputed, runType } = props;
  const { t } = useTranslation("annotationWorkspace");
  const id = useId();
  const { content, item, action, reason } = exception;
  const { isOffered, refusedBecause } = content.customAnswer;
  const written = writtenOf(exception);
  // Not one yet, nothing is said of what it would leave.
  const own = written !== null && written.errors.length === 0 ? written.answer : null;
  const outcome = useMemo(
    () => (action === null ? null : outcomeOf(content, outputTypes, action, own)),
    [content, outputTypes, action, own],
  );
  const audienceId = runType === "dry_run" ? `${id}-audience` : undefined;
  return (
    <div data-testid="ws-exception-pool-item" className="min-w-0 border-t border-border py-2.5">
      <ItemTitle id={`${id}-name`} {...props} />
      <DisputeSides {...{ content, disputed, output, item }} />
      <ExceptionChoices
        nameId={`${id}-name`}
        action={action}
        hasCustom={isOffered}
        onChoose={(chosen) => {
          props.onChoosing?.();
          chooseAction(key, chosen);
        }}
        ref={props.choicesRef}
      />
      {refusedBecause === "excluded" ? (
        <p
          data-testid="ws-exception-pool-custom-blocked"
          className="mt-1.5 text-(length:--text-label) leading-(--leading-body-zh) [overflow-wrap:anywhere] text-muted-foreground"
        >
          {t("exception.custom.refused", { output: output.name })}
        </p>
      ) : null}
      {action === "custom" ? (
        <CustomAnswer
          exceptionKey={key}
          {...{ exception, output, outputTypes }}
          written={written?.answer ?? null}
          leaving={outcome?.ownLeaving ?? NOTHING}
        />
      ) : null}
      <div className="mt-(--space-sm)">
        <RulingReason
          nameId={`${id}-name`}
          label={t("exception.reason")}
          testId="ws-exception-pool-reason"
          value={reason}
          onChange={(written) => {
            writeReason(key, written);
          }}
          audienceId={audienceId}
        />
        {audienceId === undefined ? null : <ReasonAudienceNote id={audienceId} />}
      </div>
      <ExceptionSummary {...{ action, outcome, content, output, outputTypes, item }} />
      <Button
        type="button"
        size="xs"
        variant="neutral-outline"
        data-testid="ws-exception-pool-confirm"
        aria-disabled={action === null}
        onClick={props.onConfirm}
      >
        {t("exception.confirm")}
      </Button>
    </div>
  );
}

/**
 * The one item he settles (spec 04-02 §例外處置畫面的外殼). Others of the same
 * review unit are only counted: they are settled one by one.
 */
export function ExceptionCard(props: ExceptionCardProps) {
  const { exception, outputTypes } = props;
  const { t } = useTranslation("annotationWorkspace");
  const id = useId();
  const { content } = exception;
  const disputed = content.items[content.openItem];
  const output = outputTypes.find(({ key }) => key === disputed?.outputType);
  const left = content.items.filter(({ outcome }) => outcome === "pending").length;
  return (
    <Card
      role="region"
      aria-labelledby={id}
      data-testid="ws-exception-pool"
      className="block min-w-0 p-(--space-lg)"
    >
      <h3 id={id} className="mb-(--space-xs) text-(length:--text-caption) font-semibold">
        {t("exception.title")}
      </h3>
      <p
        data-testid="ws-exception-pool-note"
        className="mb-2.5 text-(length:--text-label) text-muted-foreground"
      >
        {t("exception.note")}
      </p>
      {left < 2 ? null : (
        <p
          data-testid="ws-exception-pool-left"
          className="mb-2.5 rounded-(--radius-md) border border-info-border bg-info-bg px-3 py-(--space-sm) text-(length:--text-meta) text-foreground"
        >
          {t("exception.left", { n: countText(left) })}
        </p>
      )}
      {disputed === undefined || output === undefined ? (
        // Of an output type that is not on the screen nothing can be read, and that is said.
        <Alert variant="error">
          <CircleAlert aria-hidden="true" />
          <AlertDescription>{t("question.incomplete")}</AlertDescription>
        </Alert>
      ) : (
        <OpenItem {...{ ...props, disputed, output }} />
      )}
    </Card>
  );
}
