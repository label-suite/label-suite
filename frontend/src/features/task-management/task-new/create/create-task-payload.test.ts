/**
 * The create request built from the New Task draft (design D5; api-contract
 * §TaskCreateFields; spec task-creation 「建立的請求與回應碰不到答案」). The
 * dataset is read by Worker stand-ins through the real store, so the draft
 * holds the same bounded views of the records a user's would.
 */
import { beforeEach, describe, expect, it } from "vitest";

import type { CreateTaskBody } from "@/api/generated/label-suite.schemas";

import {
  finishAll,
  workerStandIns,
  type WorkerStandIns,
} from "../dataset/worker-stand-in.test-helper";
import { configDraftOf } from "../draft-settings";
import { toConfigDocument } from "../label-config/config-document";
import { taskConfigCatalog } from "../label-config/validate-task-config";
import {
  addDatasetFiles,
  getTaskNewDraft,
  resetTaskNewDraft,
  setCategoryKeys,
  setFieldRole,
  setInputTypeKey,
  setOutputTypeKeys,
  setStep,
  setTaskName,
  setTaskNewOptions,
} from "../task-new-draft-store";
import { OPTIONS_ZH } from "../task-new-fixtures.test-helper";
import { buildTaskCreateFields, buildTaskCreateForm } from "./create-task-payload";

const CANARY = "GOLD-CANARY-5521";
const SECRET = "SECRET-INPUT";

const RECORDS = [
  { text: SECRET, label: "positive", gold_label: CANARY },
  { text: `${SECRET}-2`, label: "negative", gold_label: CANARY },
  { text: `${SECRET}-3`, label: "positive", gold_label: CANARY },
];

const STARTUP = { samplingRaw: "2", isolationEnabled: false };
const GUIDELINES = {
  annotatorText: "Read the whole sentence before choosing a label.",
  reviewerText: "",
  forceDisplay: true,
};

let standIns: WorkerStandIns;

async function fillDraft(): Promise<void> {
  setTaskName("Sentiment review");
  addDatasetFiles([new File([JSON.stringify(RECORDS)], "data.json")]);
  await finishAll(standIns);
  setCategoryKeys(["classification"]);
  setOutputTypeKeys(["single_label"]);
  setInputTypeKey("single_item");
  setFieldRole("text", "input");
  setFieldRole("label", "output");
  setStep("labelConfig");
  await finishAll(standIns);
}

function fields() {
  return buildTaskCreateFields(
    { draft: getTaskNewDraft(), startup: STARTUP, guidelines: GUIDELINES },
    taskConfigCatalog(OPTIONS_ZH),
  );
}

/** The payload part, which the builder always gives as a JSON string. */
function payloadText(body: CreateTaskBody): string {
  if (typeof body.payload !== "string") throw new Error("payload is not a string");
  return body.payload;
}

/** Every part of the multipart body as text, as the generated client would append them. */
async function formText(body: CreateTaskBody): Promise<string> {
  const form = new FormData();
  form.append("payload", new Blob([payloadText(body)], { type: "application/json" }));
  for (const file of body.annotatorAttachments ?? []) form.append("annotatorAttachments", file);
  for (const file of body.reviewerAttachments ?? []) form.append("reviewerAttachments", file);
  const parts = await Promise.all(
    [...form.entries()].map(async ([name, value]) =>
      typeof value === "string"
        ? `${name}=${value}`
        : `${name}=${value.name}:${await value.text()}`,
    ),
  );
  return parts.join("\n");
}

beforeEach(() => {
  standIns = workerStandIns();
  resetTaskNewDraft({ createWorker: standIns.createWorker });
  setTaskNewOptions(OPTIONS_ZH);
});

describe("buildTaskCreateFields", () => {
  it("names and types every field as the contract's request example does", async () => {
    await fillDraft();

    const built = fields();

    expect(Object.keys(built).sort()).toEqual([
      "annotatorGuidelineText",
      "categories",
      "config",
      "datasetRecordCount",
      "fieldRoles",
      "forceGuideline",
      "inputType",
      "isolationEnabled",
      "listTitle",
      "name",
      "outputTypes",
      "reviewerGuidelineText",
      "rowSource",
      "samplingValue",
      "threadFields",
    ]);
    expect(built).toMatchObject({
      name: "Sentiment review",
      categories: ["classification"],
      inputType: "single_item",
      outputTypes: ["single_label"],
      listTitle: null,
      threadFields: null,
      rowSource: [],
      datasetRecordCount: 3,
      samplingValue: 2,
      isolationEnabled: false,
      annotatorGuidelineText: GUIDELINES.annotatorText,
      reviewerGuidelineText: "",
      forceGuideline: true,
    });
  });

  it("sends the whole config toConfigDocument builds", async () => {
    await fillDraft();

    expect(fields().config).toEqual(
      toConfigDocument(configDraftOf(getTaskNewDraft()), taskConfigCatalog(OPTIONS_ZH)),
    );
  });

  it("lists every column's role, unused ones included", async () => {
    await fillDraft();

    expect(fields().fieldRoles).toEqual({ text: "input", label: "output", gold_label: "unused" });
  });
});

describe("buildTaskCreateForm", () => {
  it("puts the payload as JSON and each group's attachments in the order added", async () => {
    await fillDraft();
    const built = fields();
    const a = new File(["a"], "a.pdf");
    const b = new File(["b"], "b.png");
    const c = new File(["c"], "c.md");

    const body = buildTaskCreateForm(built, { annotator: [b, a], reviewer: [c] });

    expect(JSON.parse(payloadText(body))).toEqual(built);
    expect(body.annotatorAttachments).toEqual([b, a]);
    expect(body.reviewerAttachments).toEqual([c]);
  });

  it("建立請求不帶資料集內容 (form half): no record value reaches the payload or the form", async () => {
    await fillDraft();
    expect(JSON.stringify([...getTaskNewDraft().dataset.views.tableRows])).toContain(CANARY);

    const built = fields();
    const body = buildTaskCreateForm(built, { annotator: [], reviewer: [] });
    const text = await formText(body);

    expect(JSON.stringify(built)).not.toContain(CANARY);
    expect(JSON.stringify(built)).not.toContain(SECRET);
    expect(text).not.toContain(CANARY);
    expect(text).not.toContain(SECRET);
    expect(built.fieldRoles.gold_label).toBe("unused");
  });
});
