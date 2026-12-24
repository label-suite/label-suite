// Regression tests for scripts/sample-tasks/ (#1104). Run: node --test scripts/tests/*.test.mjs
//
// The transform turns the docs/product/ snapshots into what New Task accepts today; the
// snapshots themselves stay untouched. The configuration check itself is the backend's
// (validate_configs.py); here the transform's own promises are held: retired keys gone,
// current output keys, the added fields, two absa-va records, exclusive ends that point at
// the named text, and a seed command that refuses any address off this machine.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";

import { assertLocalUrl, isLoopbackHost } from "../sample-tasks/local-guard.mjs";
import { main, payloadOf, writeOutput } from "../sample-tasks/seed.mjs";
import {
  CONFIG_DIR,
  DATA_DIR,
  buildSampleTasks,
  checkPositions,
  classificationFor,
  columnsOf,
  loadCatalogs,
  selectionFor,
  transformConfig,
  transformRecords,
} from "../sample-tasks/transform.mjs";

const read = (dir, name) => JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8"));
const samples = buildSampleTasks();
const byName = Object.fromEntries(samples.map((sample) => [sample.name, sample]));

describe("buildSampleTasks", () => {
  test("pairs all 16 configurations with their data and leaves review-flow-iaa-failed out", () => {
    const configs = readdirSync(CONFIG_DIR).map((file) => file.replace(/\.json$/, ""));
    assert.deepEqual(samples.map((s) => s.name).sort(), configs.sort());
    assert.equal(samples.length, 16);
    assert.equal(byName["review-flow-iaa-failed"], undefined);
  });

  test("every task name is distinct, so a rerun can find each one by name", () => {
    assert.equal(new Set(samples.map((s) => s.taskName)).size, samples.length);
  });

  test("never changes the snapshots it reads", () => {
    const before = readFileSync(join(CONFIG_DIR, "absa-va.json"), "utf8");
    const snapshot = read(CONFIG_DIR, "absa-va");
    transformConfig("absa-va", snapshot);
    assert.deepEqual(snapshot, JSON.parse(before));
    const data = read(DATA_DIR, "entity-recognition");
    transformRecords("entity-recognition", data);
    assert.equal(data[0].gold_entities[0].type, "target");
  });

  test("each sample names exactly as many input columns as its input type takes", () => {
    const { options } = loadCatalogs();
    for (const sample of samples) {
      const count = options.inputTypes.find(
        (t) => t.key === sample.config.input_type,
      ).inputFieldCount;
      const inputs = Object.values(sample.roles).filter((role) => role === "input").length;
      assert.equal(inputs, count, sample.name);
      for (const column of Object.keys(sample.roles)) {
        assert.ok(columnsOf(sample.records).includes(column), `${sample.name}: ${column}`);
      }
    }
  });

  test("no answer column gets the output role (Hard Rule 6)", () => {
    for (const sample of samples) {
      assert.ok(!Object.values(sample.roles).includes("output"), sample.name);
    }
  });
});

/**
 * Every column that gives an answer away: the ones docs/product/README.md lists, the reference
 * texts next to them and the passages a label rests on (system-analysis of #1200).
 */
const ANSWERS = {
  "absa-va": ["gold_triplets", "incomplete_annotations"],
  "entity-recognition": ["gold_entities"],
  "free-text": ["reference", "gold_answer"],
  "medical-ner-re": ["entities", "relation_types", "triples"],
  mrc: ["answer"],
  "multi-dim": ["gold_scores"],
  "multi-label-hierarchical": ["gold_labels"],
  "multi-label": ["gold_labels"],
  nli: ["Label", "Evidence"],
  "relation-identification": ["entities", "relation_types", "triples"],
  "review-flow-dry-run": ["gold_label"],
  "review-flow-official-multi": ["gold_label"],
  "review-flow-official-single": ["gold_label"],
  "sequence-tagging": ["spans"],
  "single-dim": ["gold_score"],
  "single-label": ["gold_label"],
};

describe("the classification sent with each dataset", () => {
  test("names every column of the file exactly once", () => {
    for (const sample of samples) {
      const { public: open, answer, split, other } = sample.classification;
      const named = [...open, ...answer, ...split, ...other];
      assert.deepEqual([...named].sort(), columnsOf(sample.records).sort(), sample.name);
    }
  });

  test("protects every gold_ and answer column as the ground truth (Hard Rule 6)", () => {
    for (const sample of samples) {
      const { answer, public: open } = sample.classification;
      assert.deepEqual([...answer].sort(), [...ANSWERS[sample.name]].sort(), sample.name);
      for (const column of open) {
        assert.doesNotMatch(column, /gold|answer|label|spans|triple|entit/i, sample.name);
      }
    }
  });

  test("has an answer in every record of the snapshots, an empty list included", () => {
    // Spec 05-03: a record of the test set has its answer when any answer column holds a value,
    // and an empty list is one. No sample declares a split, so none has a test set by itself.
    for (const sample of samples) {
      const { answer, split } = sample.classification;
      assert.deepEqual(split, [], sample.name);
      const given = read(DATA_DIR, sample.name).length;
      for (const [row, record] of sample.records.slice(0, given).entries()) {
        const held = answer.map((column) => JSON.stringify(record[column] ?? null));
        assert.ok(
          held.some((value) => !["null", '""', "{}"].includes(value)),
          `${sample.name}, record ${String(row + 1)}`,
        );
      }
    }
  });

  test("gives a role to public columns only", () => {
    for (const sample of samples) {
      for (const column of Object.keys(sample.roles)) {
        assert.ok(sample.classification.public.includes(column), `${sample.name}: ${column}`);
      }
    }
  });

  test("refuses a column nobody classified instead of making it public", () => {
    assert.throws(
      () => classificationFor("single-label", [{ id: 1, text: "a", gold_label: "b", note: "c" }]),
      /single-label: note/,
    );
  });

  test("the payload carries the declarations and no record", () => {
    for (const sample of samples) {
      const payload = payloadOf(sample);
      assert.deepEqual(payload.dataset.files, [
        {
          classification: sample.classification,
          review: {
            outcome: "no_sensitive_content",
            basis: "自撰的公開示範資料，沒有個資",
            evidenceIndex: null,
          },
        },
      ]);
      assert.equal(payload.datasetRecordCount, sample.records.length);
      assert.ok(payload.samplingValue >= 1 && payload.samplingValue < sample.records.length);
      const text = JSON.stringify(payload);
      const [first] = sample.records;
      for (const column of sample.classification.answer) {
        const value = JSON.stringify(first[column]);
        if (value !== undefined && value.length > 24) assert.ok(!text.includes(value), sample.name);
      }
    }
  });
});

describe("transformConfig", () => {
  test("drops task_category and typical_tasks everywhere, and absa-va's two extra keys", () => {
    for (const sample of samples) {
      for (const key of ["task_category", "typical_tasks", "input_format", "cross_utterance"]) {
        assert.ok(!(key in sample.config), `${sample.name}: ${key}`);
      }
    }
  });

  test("renames single_dim and multi_dim to their current keys", () => {
    assert.equal(byName["single-dim"].config.outputs[0].type, "single_dimension");
    assert.equal(byName["multi-dim"].config.outputs[0].type, "multi_dimension");
    assert.deepEqual(
      byName["absa-va"].config.outputs.map((o) => o.type),
      ["entity_recognition", "relation_identification", "multi_dimension"],
    );
  });

  test("multi-label gains id and children; the hierarchy gains children on its leaves", () => {
    for (const option of byName["multi-label"].config.outputs[0].config.label_options) {
      assert.equal(option.id, option.name);
      assert.deepEqual(option.children, []);
    }
    const [emotion] = byName["multi-label-hierarchical"].config.outputs[0].config.label_options;
    assert.equal(emotion.id, "emotion");
    assert.deepEqual(emotion.children[0].children[0], {
      id: "sad",
      name: "悲傷",
      color: "#6366F1",
      children: [],
    });
  });

  test("adds item_names, the two instructions and snap_unit", () => {
    assert.equal(byName.nli.config.item_names.length, 2);
    for (const name of ["free-text", "mrc"]) {
      const settings = byName[name].config.outputs[0].config;
      assert.ok(settings.input_instruction.length > 0, name);
      assert.ok(settings.output_instruction.length > 0, name);
    }
    for (const name of ["medical-ner-re", "absa-va"]) {
      assert.equal(byName[name].config.outputs[0].config.snap_unit, "character", name);
    }
  });
});

describe("transformRecords", () => {
  test("absa-va has two records; every other dataset keeps its count", () => {
    assert.equal(byName["absa-va"].records.length, 2);
    for (const sample of samples.filter((s) => s.name !== "absa-va")) {
      assert.equal(sample.records.length, read(DATA_DIR, sample.name).length, sample.name);
    }
  });

  test("the record added to absa-va carries only input fields, no answer", () => {
    const snapshotIds = new Set(read(DATA_DIR, "absa-va").map((record) => record.id));
    const added = byName["absa-va"].records.filter((record) => !snapshotIds.has(record.id));
    assert.equal(added.length, 1);
    assert.deepEqual(Object.keys(added[0]).sort(), ["id", "text", "utterances"]);
    for (const key of Object.keys(added[0])) {
      assert.doesNotMatch(key, /gold|answer|label|triplet|annotation|score|span|entit|triple/i);
    }
  });

  test("an entity's type becomes label and its end becomes exclusive", () => {
    const [first] = byName["entity-recognition"].records[0].gold_entities;
    assert.deepEqual(first, { text: "筆電", label: "target", start: 2, end: 4 });
  });

  test("a triple becomes { e1, rel, e2, relation_type } with exclusive ends", () => {
    const [first] = byName["medical-ner-re"].records[0].triples;
    assert.deepEqual(first, {
      e1: { text: "左心耳", start: 1, end: 4 },
      rel: "位於",
      e2: { text: "左心房", start: 6, end: 9 },
      relation_type: "bodyLocation",
    });
  });
});

describe("checkPositions", () => {
  test("every positioned span of the 16 samples points at its text", () => {
    let total = 0;
    for (const sample of samples) {
      const { checked, problems } = checkPositions(sample.records);
      assert.deepEqual(problems, [], sample.name);
      total += checked;
    }
    assert.equal(total, 125);
  });

  test("reports an inclusive end, a range outside the text and a missing text", () => {
    const records = [
      {
        text: "abcd",
        spans: [
          { text: "ab", start: 0, end: 1 },
          { start: 3, end: 9 },
        ],
      },
      { spans: [{ start: 0, end: 1 }] },
    ];
    const { checked, problems } = checkPositions(records);
    assert.equal(checked, 3);
    assert.equal(problems.length, 3);
    assert.match(problems[0], /text\[0:1\] is "a", not "ab"/);
    assert.match(problems[1], /outside the text/);
    assert.match(problems[2], /no text/);
  });

  test("the untransformed snapshots fail it: their ends are inclusive", () => {
    const { problems } = checkPositions(read(DATA_DIR, "entity-recognition"));
    assert.ok(problems.length > 0);
  });
});

describe("selectionFor", () => {
  test("derives the page's choices from the backend catalogs", () => {
    const catalogs = loadCatalogs();
    assert.deepEqual(selectionFor(byName["absa-va"].config, catalogs), {
      inputType: { key: "single_item", name: "單一項目" },
      categories: [
        {
          key: "sequence",
          name: "序列",
          control: "checkbox",
          outputs: [
            { key: "entity_recognition", name: "實體辨識" },
            { key: "relation_identification", name: "關係識別" },
          ],
        },
        {
          key: "regression",
          name: "回歸",
          control: "radio",
          outputs: [{ key: "multi_dimension", name: "多維度" }],
        },
      ],
    });
    assert.equal(selectionFor(byName.nli.config, catalogs).inputType.name, "項目對");
  });
});

describe("writeOutput", () => {
  test("writes each configuration, dataset and the manifest", () => {
    const dir = mkdtempSync(join(tmpdir(), "sample-tasks-"));
    try {
      writeOutput(samples, dir);
      const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
      assert.equal(manifest.length, 16);
      const nli = manifest.find((entry) => entry.name === "nli");
      assert.deepEqual(nli.categories, ["classification"]);
      assert.equal(nli.inputType, "item_pair");
      assert.deepEqual(JSON.parse(readFileSync(join(dir, nli.config), "utf8")), byName.nli.config);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("local-only guard", () => {
  test("accepts localhost, all of 127.0.0.0/8 and every spelling of ::1", () => {
    for (const url of [
      "http://localhost:5173",
      "http://127.0.0.1:8080/x",
      "http://127.255.3.4",
      "http://127.1:5173",
      "http://[::1]:3000",
      "http://[0:0:0:0:0:0:0:1]:3000",
      "https://LOCALHOST:5173",
    ]) {
      assert.ok(["http:", "https:"].includes(assertLocalUrl(url).protocol), url);
    }
  });

  test("refuses other hosts, look-alikes, other IPv6 forms, non-http schemes and relative addresses", () => {
    for (const url of [
      "https://label-suite.example.com",
      "http://localhost.example.com",
      "http://localhost.evil.com:5173",
      "http://evil-localhost:5173",
      "http://127.0.0.1.nip.io",
      "http://localhost./",
      "http://128.0.0.1",
      "http://0.0.0.0:5173",
      "http://192.168.0.10:5173",
      "http://[::]:5173",
      "http://[::ffff:127.0.0.1]:5173",
      "http://[::2]:5173",
      "file:///tmp/x",
      "localhost:5173",
    ]) {
      assert.throws(() => assertLocalUrl(url), /must|not an absolute/, url);
    }
  });

  test("isLoopbackHost reads URL.hostname spellings only", () => {
    assert.equal(isLoopbackHost("[::1]"), true);
    assert.equal(isLoopbackHost("::1"), false);
    assert.equal(isLoopbackHost("127.0.0.256"), false);
  });

  test("the command refuses a remote base URL before reading any credentials", async () => {
    await assert.rejects(
      main(["--check"], { SAMPLE_TASKS_BASE_URL: "https://staging.example.com" }),
      /must be on this machine/,
    );
  });
});
