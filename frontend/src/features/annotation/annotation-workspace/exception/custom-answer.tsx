import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import type { AnswerRelation } from "@/lib/answer-entries";
import type { AnsweredOutput } from "@/lib/final-answer";

import type { OutputType } from "../answering/answer-blocks";
import type { RelationMaterial } from "../answering/control-adapters";
import { OutputBlock } from "../answering/output-block";
import { useItemAnswer, type UpdateAnswer } from "../answering/use-item-answer";
import { faultsOfCustom } from "./custom-faults";
import { changeCustom, changeDraft, type KeptException } from "./unsaved-exceptions";
import { useIsSendingException } from "./use-exception";
import { spansOf } from "./written-answer";

/** Props of {@link CustomAnswer}. */
export interface CustomAnswerProps {
  /** The key of what is kept of the exception. */
  exceptionKey: string;
  /** What is kept of it. */
  exception: KeptException;
  /** Its output type with its name in the language of now. */
  output: OutputType;
  /** The task's output types, for the name of the entities. */
  outputTypes: readonly OutputType[];
  /** The answer as it would be sent; null while it is not one. */
  written: AnsweredOutput | null;
  /** The relations of it that will be left out. */
  leaving: ReadonlySet<AnswerRelation>;
}

/** What his relations may connect, and what is said when there is nothing or one of them leaves. */
function useMaterial(props: CustomAnswerProps): RelationMaterial | undefined {
  const { exceptionKey: key, exception, output, outputTypes, written, leaving } = props;
  const { t } = useTranslation("annotationWorkspace");
  const { content, item, draft } = exception;
  const { connectableEntities, items } = content;
  return useMemo(() => {
    if (connectableEntities === null) return undefined;
    const source = outputTypes.find(({ key }) => key === output.entitySource);
    // With an item of the entities still left there is something to handle first.
    const isLeft = items.some(
      ({ outputType, outcome }) => outputType === source?.key && outcome === "pending",
    );
    const value = written?.value ?? null;
    const relations = value !== null && "triples" in value ? value.triples : [];
    return {
      entities: spansOf(connectableEntities, item),
      // A task without entities shows them in the text alone, as an annotator sees them.
      isListed: source !== undefined,
      noneWords:
        source !== undefined && isLeft
          ? t("exception.custom.noEntities", { entity: source.name })
          : t("answer.noEntities"),
      noteOf: (index) => {
        const relation = relations[index];
        return relation !== undefined && leaving.has(relation)
          ? t("exception.custom.leaves")
          : null;
      },
      draft,
      onDraft: (next) => {
        changeDraft(key, next);
      },
    };
  }, [key, connectableEntities, items, item, draft, output, outputTypes, written, leaving, t]);
}

/**
 * The controls an annotator answers this output type with, for an answer that
 * takes the place of all of it (spec 04-02 §最終例外池 第 12 條). They begin empty,
 * and 「無法判定」 asks for no reason.
 */
export function CustomAnswer(props: CustomAnswerProps) {
  const { exceptionKey: key, exception, output } = props;
  const { custom, item } = exception;
  const update = useCallback<UpdateAnswer>(
    (change) => {
      changeCustom(key, change);
    },
    [key],
  );
  const outputs = useMemo(() => (custom === null ? [] : [custom]), [custom]);
  const answer = useItemAnswer(outputs, update);
  const material = useMaterial(props);
  const { t } = useTranslation("annotationWorkspace");
  const faults = useMemo(
    () =>
      exception.faults.length === 0
        ? undefined
        : faultsOfCustom(exception.faults, exception, t).faults,
    [exception, t],
  );
  const isSending = useIsSendingException(key);
  // The card has its name already.
  const unnamed = useMemo(() => ({ ...output, showsPreviewTitle: false }), [output]);
  const [said, setSaid] = useState("");
  const announce = useCallback((sentence: string) => {
    // The same words again are read out only when the text changes.
    setSaid((now) => (now === sentence ? `${sentence} ` : sentence));
  }, []);
  if (custom === null) return null;
  return (
    <div data-testid="ws-exception-pool-custom-answer" className="mt-(--space-md) min-w-0">
      <OutputBlock
        output={unnamed}
        {...{ item, answer, announce, material, faults }}
        readOnly={isSending}
        announced
        questionShown={false}
        isNamedOutside
        asksReason={false}
      />
      <p role="status" data-testid="ws-answer-status" className="sr-only">
        {said}
      </p>
    </div>
  );
}
