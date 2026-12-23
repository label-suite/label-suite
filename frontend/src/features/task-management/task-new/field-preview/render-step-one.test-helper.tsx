/**
 * Renders the dataset part of step one for the tests beside it: the dataset
 * field and the field preview over the real draft store, with Worker
 * stand-ins that run the real per-file checks.
 */
import { act, render, type RenderResult } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";

import type { TaskCreationOptionsData } from "@/api/generated/label-suite.schemas";

import { DatasetField } from "../dataset/dataset-field";
import { datasetSample, toFile, type CaseName } from "../dataset/dataset-samples.test-helper";
import { finishAll, workerStandIns } from "../dataset/worker-stand-in.test-helper";
import { resetTaskNewDraft, setTaskNewOptions } from "../task-new-draft-store";
import { OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { DraftFieldPreview } from "./draft-field-preview";

/** What a test gets back. */
export interface RenderedStepOne extends RenderResult {
  /** The user-event instance. */
  user: UserEvent;
  /** Uploads files and lets every one of them finish reading. */
  upload: (...files: File[]) => Promise<void>;
  /** Lets every queued Worker job finish (a source switch reads the files again). */
  settle: () => Promise<void>;
}

/** A sample as a File. */
export function sample(name: CaseName, fileName?: string): File {
  return toFile(datasetSample(name, fileName));
}

/** A JSON file of `value`. */
export function jsonFile(fileName: string, value: unknown): File {
  return new File([JSON.stringify(value)], fileName);
}

/** Renders the dataset field and the field preview with fresh store and stand-ins. */
export function renderStepOne(options: TaskCreationOptionsData = OPTIONS_ZH): RenderedStepOne {
  const standIns = workerStandIns();
  resetTaskNewDraft({ createWorker: standIns.createWorker });
  setTaskNewOptions(options);
  const user = userEvent.setup({ applyAccept: false });
  const view = render(
    <>
      <DatasetField />
      <DraftFieldPreview options={options} />
    </>,
  );
  const settle = async () => {
    await act(async () => {
      await finishAll(standIns);
    });
  };
  const upload = async (...files: File[]) => {
    const input = view.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) throw new Error("no file input");
    await user.upload(input, files);
    await act(async () => {
      await finishAll(standIns);
    });
  };
  return { ...view, user, upload, settle };
}
