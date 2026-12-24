import { useState } from "react";
import { useTranslation } from "react-i18next";

import { labelsOf } from "@/components/answer-controls/answer-settings";
import { EntityControl } from "@/components/answer-controls/entity-control";
import { uniqueEntities } from "@/components/answer-controls/use-entity-marks";

import type { OutputPreviewProps } from "./output-preview-props";
import { PrefillErrorList } from "./prefill-error-list";
import { prefilledSpans } from "./prefill-values";
import { snapUnitOf, sourceItems, spanFieldKeys } from "./preview-source";
import { OmittedSource } from "./span-parts";

/**
 * The entity recognition preview (ui-design §八種預覽互動「實體辨識」): the
 * entities are trial state, starting from the prefilled ones, each once.
 */
export function EntityRecognitionPreview(props: OutputPreviewProps) {
  const { t } = useTranslation("taskNew");
  const items = sourceItems(props, t("labelConfig.preview.sequenceSample"), t);
  const [entities, setEntities] = useState(() =>
    uniqueEntities(prefilledSpans(props.prefill?.value)),
  );

  return (
    <EntityControl
      items={items}
      labels={labelsOf(props.type.settings[spanFieldKeys(props).labels])}
      entities={entities}
      onChange={setEntities}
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
