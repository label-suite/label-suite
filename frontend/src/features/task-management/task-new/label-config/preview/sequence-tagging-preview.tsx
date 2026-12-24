import { useState } from "react";
import { useTranslation } from "react-i18next";

import { labelsOf } from "@/components/answer-controls/answer-settings";
import { SequenceControl } from "@/components/answer-controls/sequence-control";
import type { LabelledSpan } from "@/components/answer-controls/span-rules";

import type { OutputPreviewProps } from "./output-preview-props";
import { PrefillErrorList } from "./prefill-error-list";
import { prefilledSpans } from "./prefill-values";
import { snapUnitOf, sourceItems, spanFieldKeys } from "./preview-source";
import { OmittedSource } from "./span-parts";

/**
 * The sequence tagging preview (ui-design §八種預覽互動「序列標註」): the marks
 * are trial state. The prefilled spans are the starting ones, and the rejected
 * ones are listed under the text (S162).
 */
export function SequenceTaggingPreview(props: OutputPreviewProps) {
  const { t } = useTranslation("taskNew");
  const items = sourceItems(props, t("labelConfig.preview.sequenceSample"), t);
  const [marks, setMarks] = useState<LabelledSpan[]>(() => prefilledSpans(props.prefill?.value));

  return (
    <SequenceControl
      items={items}
      labels={labelsOf(props.type.settings[spanFieldKeys(props).labels])}
      marks={marks}
      onChange={setMarks}
      snap={snapUnitOf(props)}
      locale={props.locale}
      omitted={<OmittedSource />}
      notes={
        <PrefillErrorList
          rejected={props.prefill?.rejected ?? []}
          itemNames={items.map((item) => item.name)}
        />
      }
    />
  );
}
