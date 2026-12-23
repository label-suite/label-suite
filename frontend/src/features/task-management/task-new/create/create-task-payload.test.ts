/**
 * The create request built from the New Task draft (design D5; api-contract
 * §TaskCreateFields; spec task-creation 「答案在建立時只進不出」). The
 * dataset is read by Worker stand-ins through the real store, so the draft
 * holds the same bounded views of the records a user's would.
 */
import { beforeEach, describe, expect, it } from "vitest";

import type { CreateTaskBody } from "@/api/generated/label-suite.schemas";

import {
  setColumnKind,
  setReviewBasis,
  setReviewEvidence,
  setReviewOutcome,
} from "../../dataset-classification/classification-state";
import { changeClassification } from "../classification/classification-store";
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
import { classifyEverything } from "../task-new-host.test-helper";
import { buildTaskCreateFields, buildTaskCreateForm, datasetParts } from "./create-task-payload";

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
  classifyEverything();
  setStep("labelConfig");
  await finishAll(standIns);
}

function parts() {
  const built = datasetParts(getTaskNewDraft());
  if (built === null) throw new Error("the classification is not complete");
  return built;
}

function fields() {
  return buildTaskCreateFields(
    {
      draft: getTaskNewDraft(),
      dataset: parts().dataset,
      startup: STARTUP,
      guidelines: GUIDELINES,
    },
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
      "dataset",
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

describe("datasetParts", () => {
  /** `b.json` has the same columns in another order, and a document of its own. */
  async function twoFiles(): Promise<void> {
    addDatasetFiles([
      new File([JSON.stringify(RECORDS)], "a.json"),
      new File(
        [
          JSON.stringify(
            RECORDS.map(({ text, label, gold_label }) => ({ gold_label, label, text })),
          ),
        ],
        "b.json",
      ),
    ]);
    await finishAll(standIns);
    const [a, b] = getTaskNewDraft().files.map((file) => file.id);
    for (const [id = "", basis] of [
      [a, "  逐筆看過 "],
      [b, "抽查過"],
    ] as const) {
      changeClassification((state) => setColumnKind(state, id, "gold_label", "answer"));
      changeClassification((state) => setColumnKind(state, id, "label", "public"));
      changeClassification((state) => setColumnKind(state, id, "text", "public"));
      changeClassification((state) => setReviewBasis(state, id, basis));
      changeClassification((state) => setReviewOutcome(state, id, "sensitive_fields_protected"));
    }
  }

  it("lists exactly each file's columns, public ones in the table's order, in the files' order", async () => {
    await twoFiles();

    const { dataset, files } = parts();

    expect(files.map((file) => file.name)).toEqual(["a.json", "b.json"]);
    const classification = {
      public: ["text", "label"],
      answer: ["gold_label"],
      split: [],
      other: [],
    };
    expect(dataset.files).toEqual([
      {
        classification,
        review: {
          outcome: "sensitive_fields_protected",
          basis: "逐筆看過",
          evidenceIndex: null,
        },
      },
      {
        classification,
        review: { outcome: "sensitive_fields_protected", basis: "抽查過", evidenceIndex: null },
      },
    ]);
  });

  it("numbers only the documents there are", async () => {
    await twoFiles();
    const proof = new File(["%PDF-1"], "proof.pdf");
    const second = getTaskNewDraft().files[1]?.id ?? "";
    changeClassification((state) =>
      setReviewEvidence(state, second, { id: "evidence", file: proof, kind: "pdf" }),
    );

    const { dataset, evidence } = parts();

    expect(evidence).toEqual([proof]);
    expect(dataset.files.map((file) => file.review.evidenceIndex)).toEqual([null, 0]);
  });

  it("is nothing while a file has no review or a column no classification", async () => {
    addDatasetFiles([new File([JSON.stringify(RECORDS)], "a.json")]);
    await finishAll(standIns);
    expect(datasetParts(getTaskNewDraft())).toBeNull();

    classifyEverything();
    expect(datasetParts(getTaskNewDraft())).not.toBeNull();

    addDatasetFiles([new File([JSON.stringify(RECORDS)], "b.json")]);
    await finishAll(standIns);
    expect(datasetParts(getTaskNewDraft())).toBeNull();
  });
});

describe("buildTaskCreateForm", () => {
  it("puts the payload as JSON and each group's attachments in the order added", async () => {
    await fillDraft();
    const built = fields();
    const a = new File(["a"], "a.pdf");
    const b = new File(["b"], "b.png");
    const c = new File(["c"], "c.md");

    const body = buildTaskCreateForm(built, { annotator: [b, a], reviewer: [c] }, parts());

    expect(JSON.parse(payloadText(body))).toEqual(built);
    expect(body.annotatorAttachments).toEqual([b, a]);
    expect(body.reviewerAttachments).toEqual([c]);
    expect(body.datasetFiles).toEqual(getTaskNewDraft().files.map((row) => row.file));
    expect(body.reviewEvidence).toEqual([]);
  });

  it("紀錄的值只在來源檔裡: no record value reaches the payload or another part", async () => {
    await fillDraft();
    expect(JSON.stringify([...getTaskNewDraft().dataset.views.tableRows])).toContain(CANARY);

    const built = fields();
    const body = buildTaskCreateForm(built, { annotator: [], reviewer: [] }, parts());
    const text = await formText(body);

    expect(JSON.stringify(built)).not.toContain(CANARY);
    expect(JSON.stringify(built)).not.toContain(SECRET);
    expect(text).not.toContain(CANARY);
    expect(text).not.toContain(SECRET);
    expect(await Promise.all(parts().files.map((file) => file.text()))).toEqual([
      JSON.stringify(RECORDS),
    ]);
    expect(built.fieldRoles.gold_label).toBe("unused");
  });
});
