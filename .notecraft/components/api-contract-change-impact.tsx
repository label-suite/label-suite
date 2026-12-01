import { useState } from "react";
import { ArrowRight, FileCode, GitCompareArrows } from "lucide-react";

const changes = [
  {
    id: "route",
    name: "新增端點",
    backend: "加入 FastAPI router 與 request／response schema，並為新行為補測試。",
    contract: "OpenAPI 增加 path、HTTP method、schema 與推導出的 operationId。",
    frontend: "Orval 產生可用的請求函式、hook、型別與 mock。需要此端點的頁面再新增引用。",
    verify: "確認匯出的端點與 Orval 產物都已提交，前端使用端通過型別檢查。",
  },
  {
    id: "field",
    name: "修改回應欄位",
    backend: "從後端回應 schema 修改欄位，也一併調整相應測試。",
    contract: "OpenAPI 反映欄位名稱、型別、必填或可空的變化。",
    frontend: "生成型別與 mock 資料會跟著欄位更新。檢查讀取欄位的元件和測試，評估相容性。",
    verify: "以生成型別找出仍讀取舊欄位的地方，並提交更新的契約產物。",
  },
  {
    id: "operation",
    name: "修改 operationId",
    backend: "從路由或回傳型別註記變更推導結果。由 generate_operation_id 統一命名。",
    contract: "例：將 /health 改成 /healthz，推導的名稱從 getHealth 改為 getHealthz。",
    frontend: "改用新生成的請求函式、hook、query key／options、型別與 MSW helper。",
    verify: "型別檢查會指出仍引用舊名稱的呼叫端和測試。契約與生成產物應和原始碼一起提交。",
  },
] as const;

type Change = (typeof changes)[number];

const steps = [
  { id: "backend", label: "FastAPI" },
  { id: "contract", label: "OpenAPI" },
  { id: "frontend", label: "Orval 與前端" },
  { id: "verify", label: "型別與 CI" },
] as const satisfies ReadonlyArray<{ id: keyof Change; label: string }>;

type StepId = (typeof steps)[number]["id"];

const artifacts: Record<StepId, readonly string[]> = {
  backend: ["backend/app/modules/…"],
  contract: ["backend/openapi.json", "docs/diagrams/architecture/api.openapi.json"],
  frontend: [
    "frontend/src/api/generated/label-suite.ts",
    "frontend/src/api/generated/label-suite.msw.ts",
    "frontend/src/api/generated/label-suite.faker.ts",
  ],
  verify: ["pnpm --filter frontend typecheck", "api-contract CI"],
};

export default function ApiContractChangeImpact() {
  const [changeId, setChangeId] = useState<Change["id"]>("route");
  const [stepId, setStepId] = useState<StepId>("backend");
  const change = changes.find(({ id }) => id === changeId) ?? changes[0];
  const step = steps.find(({ id }) => id === stepId) ?? steps[0];

  return (
    <div className="not-prose grid gap-4 text-indigo-950">
      <div className="flex flex-wrap gap-2" role="group" aria-label="API 變更情境">
        {changes.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            aria-pressed={changeId === id}
            onClick={() => setChangeId(id)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 aria-pressed:border-indigo-600 aria-pressed:bg-indigo-600 aria-pressed:text-white"
          >
            {name}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="契約影響節點">
        {steps.map(({ id, label }, index) => (
          <button
            key={id}
            type="button"
            aria-label={label}
            aria-pressed={stepId === id}
            onClick={() => setStepId(id)}
            className="flex min-w-0 items-center gap-2 rounded-lg border border-slate-200 px-2 py-2 text-left text-sm font-semibold hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 aria-pressed:border-indigo-200 aria-pressed:bg-indigo-50 aria-pressed:text-indigo-600"
          >
            <span aria-hidden="true" className="font-mono text-xs">
              {index + 1}
            </span>
            {label}
          </button>
        ))}
      </div>
      <div
        aria-live="polite"
        aria-atomic="true"
        className="grid min-w-0 gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-4"
      >
        <p className="flex items-center gap-2 text-sm font-semibold">
          {change.name}
          <ArrowRight size={15} className="text-indigo-600" aria-hidden="true" />
          {step.label}
        </p>
        <p className="text-sm text-slate-700">{change[step.id]}</p>
        <div className="flex flex-wrap gap-2">
          {artifacts[step.id].map((artifact) => (
            <div
              key={artifact}
              className="flex min-w-0 items-center gap-2 rounded border border-indigo-200 bg-white px-2 py-1"
            >
              <FileCode size={14} className="shrink-0 text-indigo-600" aria-hidden="true" />
              <code className="break-words text-xs text-indigo-950">{artifact}</code>
            </div>
          ))}
        </div>
      </div>
      <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
        <GitCompareArrows
          size={16}
          className="mt-0.5 shrink-0 text-indigo-600"
          aria-hidden="true"
        />
        <p>
          <code className="text-xs font-semibold text-indigo-950">pnpm run api:sync</code>{" "}
          先匯出再重產。<code className="text-xs font-semibold text-indigo-950">api-contract</code>{" "}
          CI 重跑這兩步，將結果與提交比對；有漂移就列出檔案。
        </p>
      </div>
    </div>
  );
}
