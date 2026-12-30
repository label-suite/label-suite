import { useId, type Ref } from "react";
import { useTranslation } from "react-i18next";

import { Card } from "@/components/ui/card";

import type { OutputType } from "../answering/answer-blocks";
import { ItemName } from "../review/arbitration/side-words";
import type { KeptException } from "./unsaved-exceptions";

/** Props of {@link ExceptionCard}. */
export interface ExceptionCardProps {
  /** What is kept of the exception. */
  exception: KeptException;
  /** The task's output types with their names in the language of now, in order. */
  outputTypes: readonly OutputType[];
  /** The item's name, which gets the focus when he comes to it. */
  titleRef?: Ref<HTMLHeadingElement>;
}

/** The one item he settles (spec 04-02 §例外處置畫面的外殼). */
export function ExceptionCard({ exception, outputTypes, titleRef }: ExceptionCardProps) {
  const { t } = useTranslation("annotationWorkspace");
  const id = useId();
  const { content, item } = exception;
  const disputed = content.items[content.openItem];
  const output = outputTypes.find(({ key }) => key === disputed?.outputType);
  if (disputed === undefined || output === undefined) return null;
  const { isWhole, annotator, reviewer } = disputed;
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
      <h4
        ref={titleRef}
        tabIndex={-1}
        data-testid="ws-exception-pool-item-name"
        className="text-(length:--text-label) font-semibold [overflow-wrap:anywhere] outline-none"
      >
        <ItemName
          {...{ output, item }}
          entry={isWhole ? null : (annotator.value ?? reviewer.value)}
        />
      </h4>
    </Card>
  );
}
