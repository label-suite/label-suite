import { useState } from "react";
import { Braces, ChevronDown, FileCode2, Globe, Server, Workflow } from "lucide-react";

const STAGES = [
  { id: "page", label: "頁面", icon: FileCode2 },
  { id: "feature", label: "功能元件", icon: Workflow },
  { id: "generated", label: "Orval 產物", icon: Braces },
  { id: "transport", label: "HTTP 邊界", icon: Globe },
  { id: "endpoint", label: "後端端點", icon: Server },
] as const;

type StageId = (typeof STAGES)[number]["id"];

type StageDetail = {
  symbol: string;
  file: string;
  description: string;
};

const ROUTES = ["login", "register", "health"] as const;
type RouteId = (typeof ROUTES)[number];

type RouteGuide = {
  path: string;
  availability: string;
  trigger: string;
  stages: Record<Exclude<StageId, "transport">, StageDetail>;
  componentTest: string;
  endToEndTest: string;
};

const TRANSPORT: StageDetail = {
  symbol: "apiFetch → fetch",
  file: "frontend/src/api/mutator.ts",
  description: "Orval 呼叫同一個 HTTP 出口。這一層統一處理 API 位址、憑證、語言與錯誤回應。",
};

const GENERATED_FILE = "frontend/src/api/generated/label-suite.ts";
const ACCOUNT_ROUTER = "backend/app/modules/account/router.py";

const GUIDES: Record<RouteId, RouteGuide> = {
  login: {
    path: "/account/login",
    availability: "開發模式與正式建置",
    trigger: "未登入的使用者送出 Email 與密碼。",
    stages: {
      page: {
        symbol: "LoginPage",
        file: "frontend/src/pages/account-login/login-page.tsx",
        description: "路由經 PublicOnlyRoute 守門。LoginPage 掛載 LoginView。",
      },
      feature: {
        symbol: "LoginView → useLoginController",
        file: "frontend/src/features/auth/login/use-login-controller.ts",
        description:
          "控制器在前端驗證通過後呼叫 createSession。畫面另以 useGetAuthOptions 讀取可用的登入方式。",
      },
      generated: {
        symbol: "createSession",
        file: GENERATED_FILE,
        description: "生成函式把明確的請求型別、HTTP 方法與路徑交給 apiFetch。",
      },
      endpoint: {
        symbol: "POST /api/v1/sessions",
        file: ACCOUNT_ROUTER,
        description: "create_session 驗證 Email 與密碼，成功後建立登入狀態並回傳 201。",
      },
    },
    componentTest: "frontend/src/features/auth/login/login-view.test.tsx",
    endToEndTest: "e2e/account/login.spec.ts",
  },
  register: {
    path: "/account/register",
    availability: "開發模式與正式建置",
    trigger: "未登入的使用者在已開放自行註冊的部署送出表單。",
    stages: {
      page: {
        symbol: "RegisterPage",
        file: "frontend/src/pages/account-register/register-page.tsx",
        description: "路由經 PublicOnlyRoute 守門。RegisterPage 掛載 RegisterView。",
      },
      feature: {
        symbol: "RegisterView → useRegisterController",
        file: "frontend/src/features/auth/registration/use-register-controller.ts",
        description:
          "畫面用 useGetAuthOptions 判定自行註冊是否開放，控制器在表單驗證通過後呼叫 createRegistration。",
      },
      generated: {
        symbol: "createRegistration",
        file: GENERATED_FILE,
        description: "生成函式把註冊資料及 POST 端點交給 apiFetch。",
      },
      endpoint: {
        symbol: "POST /api/v1/registrations",
        file: ACCOUNT_ROUTER,
        description:
          "create_registration 先確認部署開放自行註冊，再把申請交給服務層。受理時回傳 202。",
      },
    },
    componentTest: "frontend/src/features/auth/registration/register-view.test.tsx",
    endToEndTest: "e2e/account/register.spec.ts",
  },
  health: {
    path: "/dev/health",
    availability: "只在開發模式註冊",
    trigger: "開發者開啟健康檢查頁，面板讀取後端與資料庫狀態。",
    stages: {
      page: {
        symbol: "DevHealthPage",
        file: "frontend/src/pages/dev-health/dev-health-page.tsx",
        description: "開發路由載入 DevHealthPage，再掛載 HealthStatusPanel。",
      },
      feature: {
        symbol: "HealthStatusPanel",
        file: "frontend/src/features/system-health/health-status-panel.tsx",
        description: "面板透過 useGetHealth 查詢狀態，將查詢結果轉為畫面狀態。",
      },
      generated: {
        symbol: "useGetHealth → getHealth",
        file: GENERATED_FILE,
        description:
          "生成的 TanStack Query hook 以 getHealth 為查詢函式，再透過 apiFetch 送出 GET 請求。",
      },
      endpoint: {
        symbol: "GET /api/v1/health",
        file: "backend/app/modules/health/router.py",
        description: "get_health 呼叫 HealthService 檢查資料庫，成功時回傳狀態資料。",
      },
    },
    componentTest: "frontend/src/features/system-health/health-status-panel.test.tsx",
    endToEndTest: "e2e/system-health/dev-health.spec.ts",
  },
};

const BUTTON_FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600";

export default function FrontendRouteToApi() {
  const [routeId, setRouteId] = useState<RouteId>("login");
  const [stageId, setStageId] = useState<StageId>("page");
  const guide = GUIDES[routeId];
  const stage = stageId === "transport" ? TRANSPORT : guide.stages[stageId];

  function selectRoute(nextRoute: RouteId) {
    if (nextRoute === routeId) return;
    setRouteId(nextRoute);
    setStageId("page");
  }

  return (
    <div className="not-prose grid min-w-0 gap-4 text-sm text-indigo-950">
      <div role="group" aria-label="範例路由" className="flex flex-wrap gap-2">
        {ROUTES.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === routeId}
            className={`min-h-10 rounded-lg border px-3 font-mono text-xs font-semibold transition-colors motion-reduce:transition-none ${BUTTON_FOCUS} ${
              id === routeId
                ? "border-indigo-600 bg-indigo-600 text-white"
                : "border-slate-200 bg-white hover:bg-indigo-50"
            }`}
            onClick={() => selectRoute(id)}
          >
            {GUIDES[id].path}
          </button>
        ))}
      </div>

      <div className="grid min-w-0 items-start gap-4 sm:grid-cols-[12rem_minmax(0,1fr)]">
        <div role="group" aria-label="請求階段" className="grid min-w-0">
          {STAGES.map(({ id, label, icon: Icon }, index) => (
            <div key={id} className="grid min-w-0">
              {index > 0 && (
                <ChevronDown
                  aria-hidden="true"
                  size={14}
                  className="my-0.5 justify-self-center text-slate-500"
                />
              )}
              <button
                type="button"
                aria-pressed={id === stageId}
                className={`flex min-h-10 items-center gap-2 rounded-lg border px-3 text-left text-sm font-semibold transition-colors motion-reduce:transition-none ${BUTTON_FOCUS} ${
                  id === stageId
                    ? "border-indigo-500 bg-indigo-50 text-indigo-600"
                    : "border-slate-200 bg-white hover:bg-indigo-50"
                }`}
                onClick={() => setStageId(id)}
              >
                <Icon aria-hidden="true" size={16} className="shrink-0" />
                {label}
              </button>
            </div>
          ))}
        </div>

        <div
          aria-live="polite"
          aria-atomic="true"
          className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-4"
        >
          <div className="grid gap-2 border-b border-slate-200 pb-3">
            <p className="text-xs font-semibold text-indigo-600">{guide.availability}</p>
            <p>{guide.trigger}</p>
          </div>
          <div className="grid min-w-0 gap-2 py-3">
            <strong className="break-words font-mono text-sm">{stage.symbol}</strong>
            <code className="break-all font-mono text-xs leading-relaxed text-slate-500">
              {stage.file}
            </code>
            <p className="leading-relaxed">{stage.description}</p>
          </div>
          <dl className="grid min-w-0 gap-2 border-t border-slate-200 pt-3 text-xs">
            <div className="grid min-w-0 gap-1">
              <dt className="font-semibold">元件測試</dt>
              <dd className="break-all font-mono leading-relaxed text-slate-500">
                {guide.componentTest}
              </dd>
            </div>
            <div className="grid min-w-0 gap-1">
              <dt className="font-semibold">端對端測試</dt>
              <dd className="break-all font-mono leading-relaxed text-slate-500">
                {guide.endToEndTest}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}
