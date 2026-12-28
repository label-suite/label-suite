/**
 * Step two on the real draft store with the settings editor mounted, as the
 * page wires it: the card, a 「下一步」 that follows the conditions, and the
 * notices the card raises listed instead of shown as toasts.
 */
import { useState } from "react";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import { setOutputSetting, useTaskNewDraft } from "../../task-new-draft-store";
import { stepTwoModel } from "../draft-preview";
import { StepTwoCard } from "../step-two-card";
import { configToolsProps } from "./config-tools-props";

/** Props of {@link ConfigToolsHost}. */
export interface ConfigToolsHostProps {
  /** The creation options the store reads. */
  options: TaskCreationOptionsData;
}

/** Step two's card with the config tools, wired to the store. */
export function ConfigToolsHost({ options }: ConfigToolsHostProps) {
  const draft = useTaskNewDraft();
  const [notices, setNotices] = useState<ToastNotice[]>([]);
  const model = stepTwoModel(draft, options);
  return (
    <>
      <StepTwoCard
        chosen={model.chosen}
        conditions={model.conditions}
        record={null}
        inputFieldCount={model.inputFieldCount}
        onChange={setOutputSetting}
        configTools={configToolsProps(draft, options, (notice) => {
          setNotices((current) => [...current, notice]);
        })}
      />
      <button type="button" disabled={!model.conditions.canProceed}>
        下一步
      </button>
      <ul aria-label="notices">
        {notices.map((notice, i) => (
          <li key={i} data-variant={notice.variant} data-placement={notice.placement}>
            {notice.message}
            {notice.description === undefined ? null : <p>{notice.description}</p>}
          </li>
        ))}
      </ul>
    </>
  );
}
