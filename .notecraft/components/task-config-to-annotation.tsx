import { useState } from "react";
import {
  ArrowDown,
  Braces,
  ChartNoAxesColumnIncreasing,
  ListChecks,
  TextCursorInput,
} from "lucide-react";

const examples = [
  {
    id: "single",
    name: "單筆分類",
    input: "single_item",
    samples: ["薄荷盆栽放在窗邊。"],
    outputs: [
      {
        type: "single_label",
        config: "label_options[] · 植物／器物",
        control: "以單選群組呈現可用標籤。",
        shape: "一個選取的標籤",
        metrics: "accuracy · f1_macro · cohen_kappa",
      },
    ],
  },
  {
    id: "pair",
    name: "句對分類",
    input: "item_pair",
    samples: ["窗邊擺著一盆薄荷。", "薄荷放在室內。"],
    outputs: [
      {
        type: "single_label",
        config: "label_options[] · 相符／衝突／中立",
        control: "並排閱讀兩筆輸入，再用單選群組標記句對。",
        shape: "一個選取的句對標籤",
        metrics: "accuracy · f1_macro · cohen_kappa",
      },
    ],
  },
  {
    id: "derived",
    name: "實體＋關係",
    input: "single_item",
    samples: ["晨曦公園旁有一座圖書館。"],
    dependency:
      "source_output 指向 entity_recognition。完成實體輸出後，才能在已標記的實體間建立關係。",
    outputs: [
      {
        type: "entity_recognition",
        config: "entities[] · 地點／設施",
        control: "在文字上選取片段並指定實體類別。",
        shape: "多個片段，各有起點、終點與類別",
        metrics: "entity_f1 · span_f1",
      },
      {
        type: "relation_identification",
        config: "relation_types[] · 鄰近",
        control: "在兩個已標記的實體間連線並指定關係類別。",
        shape: "三元組，由來源實體、關係與目標實體組成",
        metrics: "triple_f1",
      },
    ],
  },
] as const;

type ExampleId = (typeof examples)[number]["id"];

export default function TaskConfigToAnnotation() {
  const [exampleId, setExampleId] = useState<ExampleId>("single");
  const example = examples.find(({ id }) => id === exampleId) ?? examples[0];

  return (
    <div className="not-prose grid gap-4 text-indigo-950">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="任務設定示例">
        {examples.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === exampleId}
            onClick={() => setExampleId(id)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 aria-pressed:border-indigo-600 aria-pressed:bg-indigo-600 aria-pressed:text-white"
          >
            {name}
          </button>
        ))}
      </div>
      <div className="grid gap-2" aria-live="polite" aria-atomic="true">
        <div className="grid gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <Braces size={16} className="text-indigo-600" aria-hidden="true" />
              input_type
            </p>
            <code className="rounded bg-white px-2 py-1 text-xs text-indigo-600">
              {example.input}
            </code>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {example.samples.map((sample) => (
              <p
                key={sample}
                className="rounded border border-indigo-200 bg-white p-2 text-sm text-slate-700"
              >
                {sample}
              </p>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2 px-3 text-xs font-semibold text-indigo-600">
          <ArrowDown size={16} aria-hidden="true" /> outputs[]
        </div>
        {example.outputs.map((output, index) => (
          <div key={output.type} className="grid gap-2">
            {index > 0 && "dependency" in example && (
              <p className="flex items-start gap-2 rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-950">
                <ArrowDown
                  size={16}
                  className="mt-0.5 shrink-0 text-indigo-600"
                  aria-hidden="true"
                />
                {example.dependency}
              </p>
            )}
            <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <code className="break-words text-sm font-semibold text-indigo-600">
                  {output.type}
                </code>
                <code className="break-words text-xs text-slate-600">{output.config}</code>
              </div>
              <div className="mt-3 grid gap-2 border-t border-slate-200 pt-3 sm:grid-cols-3">
                {[
                  { label: "標記控制項", icon: TextCursorInput, value: output.control },
                  { label: "輸出形狀", icon: ListChecks, value: output.shape },
                  { label: "評分指標", icon: ChartNoAxesColumnIncreasing, value: output.metrics },
                ].map(({ label, icon: Icon, value }) => (
                  <div key={label} className="min-w-0 rounded-lg bg-slate-50 p-2">
                    <p className="flex items-center gap-2 text-xs font-semibold">
                      <Icon size={14} className="shrink-0 text-indigo-600" aria-hidden="true" />
                      {label}
                    </p>
                    <p className="mt-1 break-words text-sm text-slate-700">{value}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-slate-600">
        技術基線與合成輸入。多輸出的評分分別保留，組成分數向量。標記者間一致性（IAA）另依每種輸出獨立計算。
      </p>
    </div>
  );
}
