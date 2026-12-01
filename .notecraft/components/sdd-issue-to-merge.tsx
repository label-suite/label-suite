import { useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, GitFork } from "lucide-react";

const stages = [
  {
    label: "Issue",
    owner: "維護者／規劃者",
    output: "Issue 工作清單",
    detail: "先開列有工作項目的 Issue，再進行規劃。產品變更需符合看板的 Ready 條件。",
  },
  {
    label: "Ready",
    owner: "維護者／主 agent",
    output: "Project Board · Ready",
    detail:
      "依 Epic 核准範圍、blocked-by 與規模檢查判定。介面變更也要依 Ready 規則核對規格與原型。",
  },
  {
    label: "認領",
    owner: "主 agent",
    output: "In Progress、Issue 留言、工作分支",
    detail:
      "將工作卡移到 In Progress，留下 agent 與分支名稱。後續 SDD 角色共用同一個 Issue 和分支。",
  },
  {
    label: "規劃",
    owner: "sa → sd／ui-ux → planner",
    output: "分析、系統設計、介面設計、API 契約、提案",
    detail:
      "系統分析完成後，系統設計與介面設計可以並行。API 契約接續系統設計，提案等四份上游產物完成再整理。",
    branches: ["sd · system-design.md → api-contract.md", "ui-ux · ui-design.md"],
  },
  {
    label: "釐清",
    owner: "主 agent／原負責角色／維護者",
    output: "clarification.md",
    detail: "釐清通過後，planner 補齊規格、設計和任務，再交設計審閱。",
    branches: ["Q · 等維護者逐題決定", "P · 交回原負責角色修正"],
  },
  {
    label: "實作",
    owner: "開發角色",
    output: "已驗證的任務群組與提交",
    detail: "依 tasks.md 的分組實作，跑完各組要求的檢查再提交。",
  },
  {
    label: "程式審查",
    owner: "code-reviewer／實作角色",
    output: "審查結果與回修提交",
    detail: "由程式審查者檢查實作，實作角色依審查結果修正。",
  },
  {
    label: "驗收",
    owner: "acceptance-verifier",
    output: "acceptance.md",
    detail: "驗收紀錄保留可重現步驟與實際結果。通過後交給 ops 歸檔。",
  },
  {
    label: "歸檔",
    owner: "ops",
    output: "主規格更新、OpenSpec 歸檔",
    detail: "驗收通過後執行 /opsx:archive，把歸檔改動放入同一張 PR。",
  },
  {
    label: "合併",
    owner: "主 agent／維護者",
    output: "合併提交、Issue 關閉、看板 Done",
    detail: "必要檢查全綠且通過獨立審查後以 merge commit 合併。Issue 依 PR 的 Closes 關閉。",
  },
] as const;

type Stage = (typeof stages)[number];

export default function SddIssueToMerge() {
  const [index, setIndex] = useState(0);
  const stage: Stage = stages[index];

  return (
    <div className="not-prose grid gap-4 text-indigo-950">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5" role="group" aria-label="SDD 階段">
        {stages.map(({ label }, step) => (
          <button
            key={label}
            type="button"
            aria-label={label}
            aria-current={step === index ? "step" : undefined}
            aria-pressed={step === index}
            onClick={() => setIndex(step)}
            className={`flex min-w-0 items-center gap-2 rounded-lg border px-2 py-2 text-left text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 aria-pressed:border-indigo-600 aria-pressed:bg-indigo-600 aria-pressed:text-white ${step < index ? "border-indigo-200 bg-indigo-50" : "border-slate-200 bg-white hover:bg-slate-50"}`}
          >
            <span aria-hidden="true" className="font-mono text-xs tabular-nums">
              {step + 1}
            </span>
            {label}
          </button>
        ))}
      </div>
      <div
        aria-live="polite"
        aria-atomic="true"
        className="grid gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-base font-semibold">{stage.label}</p>
          <p className="text-xs font-semibold text-indigo-600">{stage.owner}</p>
        </div>
        <p className="text-sm text-slate-700">{stage.detail}</p>
        {"branches" in stage && (
          <div className="grid gap-2 sm:grid-cols-2">
            {stage.branches.map((branch) => (
              <p
                key={branch}
                className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-white p-2 text-xs font-medium"
              >
                <GitFork size={15} className="shrink-0 text-indigo-600" aria-hidden="true" />
                {branch}
              </p>
            ))}
          </div>
        )}
        <p className="flex items-start gap-2 border-t border-indigo-200 pt-2 text-sm font-medium">
          <ArrowRight size={16} className="mt-0.5 shrink-0 text-indigo-600" aria-hidden="true" />
          {stage.output}
        </p>
      </div>
      <div className="flex items-center justify-between gap-2" role="group" aria-label="步驟切換">
        <button
          type="button"
          disabled={index === 0}
          onClick={() => setIndex(index - 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50"
        >
          <ChevronLeft size={16} aria-hidden="true" />
          上一步
        </button>
        <span className="text-xs tabular-nums text-slate-600">
          {index + 1} / {stages.length}
        </span>
        <button
          type="button"
          disabled={index === stages.length - 1}
          onClick={() => setIndex(index + 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50"
        >
          下一步
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
