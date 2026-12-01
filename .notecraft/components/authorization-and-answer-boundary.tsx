import { useState } from "react";
import {
  ArrowRight,
  Database,
  DoorClosed,
  FileCheck2,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";

const checks = [
  {
    name: "驗證 session",
    detail: "查驗登入身分、帳號啟用狀態、credential_version 與 token family。",
  },
  { name: "讀取目前角色", detail: "每次從資料庫讀取系統角色。任務操作另讀該任務的有效成員身分。" },
  {
    name: "查權限矩陣",
    detail: "在相符的層級找到啟用的 permission key，確認角色的權限格允許操作。",
  },
  { name: "檢查附加條件", detail: "依操作核對任務歸屬、狀態、指派、資料集可見性與答案隔離。" },
] as const;

const scenarios = [
  {
    id: "allow",
    name: "允許",
    result: "允許回應",
    stoppedAt: null,
    reason: "四段授權都通過，後端依回應 schema 的 allowlist 恰當選取可讀欄位。",
  },
  {
    id: "deny",
    name: "無權限",
    result: "拒絕 · 403",
    stoppedAt: 2,
    reason: "可見資源上的任務操作沒有被目前角色的權限格允許，在第三段拒絕。",
  },
  {
    id: "hide",
    name: "隱藏存在",
    result: "找不到 · 404",
    stoppedAt: 3,
    reason: "資源可見性在第四段擋下請求。對呼叫者只顯示找不到。",
  },
  {
    id: "mask",
    name: "欄位遮蔽",
    result: "允許回應 · 部分欄位遮蔽",
    stoppedAt: null,
    reason: "四段授權都通過。後端回應 schema 只送允許的欄位及遮蔽標記，前端依標記顯示。",
  },
] as const;

type ScenarioId = (typeof scenarios)[number]["id"];

export default function AuthorizationAndAnswerBoundary() {
  const [scenarioId, setScenarioId] = useState<ScenarioId>("allow");
  const [checkIndex, setCheckIndex] = useState(0);
  const scenario = scenarios.find(({ id }) => id === scenarioId) ?? scenarios[0];
  const check = checks[checkIndex];
  const didReach = scenario.stoppedAt === null || checkIndex <= scenario.stoppedAt;
  const didStop = scenario.stoppedAt === checkIndex;
  const checkState = didStop ? "此處擋下" : didReach ? "通過" : "未執行";

  return (
    <div className="not-prose grid gap-4 text-indigo-950">
      <div className="flex flex-wrap gap-2" role="group" aria-label="合成授權情境">
        {scenarios.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === scenarioId}
            onClick={() => setScenarioId(id)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 aria-pressed:border-indigo-600 aria-pressed:bg-indigo-600 aria-pressed:text-white"
          >
            {name}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="授權順序">
        {checks.map(({ name }, index) => (
          <button
            key={name}
            type="button"
            aria-label={name}
            aria-pressed={index === checkIndex}
            onClick={() => setCheckIndex(index)}
            className={`flex min-w-0 items-center gap-2 rounded-lg border px-2 py-2 text-left text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 aria-pressed:bg-indigo-50 aria-pressed:text-indigo-600 ${scenario.stoppedAt === index ? "border-red-200 bg-red-50 text-red-700" : "border-slate-200 bg-white hover:bg-slate-50"}`}
          >
            <span aria-hidden="true" className="font-mono text-xs">
              {index + 1}
            </span>
            {name}
          </button>
        ))}
      </div>
      <div className="grid gap-2" aria-live="polite" aria-atomic="true">
        <div className="grid gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">{check.name}</p>
            <span
              className={`rounded border bg-white px-2 py-1 text-xs font-semibold ${didStop ? "border-red-200 text-red-700" : "border-indigo-200 text-indigo-950"}`}
            >
              {checkState}
            </span>
          </div>
          <p className="text-sm text-slate-700">{check.detail}</p>
        </div>
        <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white p-3">
          {scenario.stoppedAt === null ? (
            <FileCheck2 size={18} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
          ) : (
            <DoorClosed size={18} className="mt-0.5 shrink-0 text-red-700" aria-hidden="true" />
          )}
          <div>
            <p className="text-sm font-semibold">{scenario.result}</p>
            <p className="mt-1 text-sm text-slate-700">{scenario.reason}</p>
          </div>
        </div>
      </div>
      <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <p className="flex items-center gap-2 text-xs font-semibold">
          <LockKeyhole size={15} className="text-indigo-600" aria-hidden="true" />{" "}
          答案隔離的技術基線
        </p>
        <div
          className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm"
          role="group"
          aria-label="答案隔離資料流"
        >
          <span className="flex items-center gap-1">
            <Database size={15} className="text-indigo-600" aria-hidden="true" />
            受控答案儲存
          </span>
          <ArrowRight size={15} className="text-indigo-600" aria-hidden="true" />
          <span>後端 worker 讀取並計算</span>
          <ArrowRight size={15} className="text-indigo-600" aria-hidden="true" />
          <span className="flex items-center gap-1">
            <ShieldCheck size={15} className="text-indigo-600" aria-hidden="true" />
            允許的結果
          </span>
        </div>
        <p className="text-xs leading-relaxed text-slate-600">
          答案留在受控邊界內。標記員可達的
          API、匯出、快取及前端資產均受隔離規則約束。上方情境為概念示意。
        </p>
      </div>
    </div>
  );
}
