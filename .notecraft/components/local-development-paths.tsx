import { useState } from "react";
import { ArrowRight, CalendarClock, Database, Monitor, Server, UserRound } from "lucide-react";

const paths = [
  {
    id: "lite",
    name: "Compose Lite",
    purpose: "用預設設定試用整套服務",
    database: "SQLite，由 Compose 掛載持久資料。",
    migration: "Compose 的 migrate 服務自動套用 migration。",
    launch: "docker compose up --build --wait --wait-timeout 300",
    seeder: "啟動後在 backend 容器執行 create_seeder。",
    entry: "http://localhost:8080",
    services: "前端、後端、Redis、worker、scheduler",
    daily: "scheduler 每天自動觸發。也可以在 backend 容器手動執行 run_daily_jobs。",
    guide: "用 Docker Compose 起整套",
    href: "#用-docker-compose-起整套",
  },
  {
    id: "production",
    name: "Compose 正式層",
    purpose: "用 PostgreSQL 驗證正式部署設定",
    database: "PostgreSQL 容器。啟動前先在 .env 填 POSTGRES_PASSWORD。",
    migration: "正式層的 migrate 服務自動套用 migration。",
    launch: "docker compose -f docker-compose.prod.yml up --build --wait --wait-timeout 300",
    seeder: "使用正式層編排檔，在 backend 容器執行 create_seeder。",
    entry: "http://localhost:8080",
    services: "前端、後端、PostgreSQL、Redis、worker、scheduler",
    daily: "scheduler 每天自動觸發。手動執行 run_daily_jobs 時也使用正式層編排檔。",
    guide: "用 Docker Compose 起整套",
    href: "#用-docker-compose-起整套",
  },
  {
    id: "split",
    name: "前後端分開啟動",
    purpose: "修改程式時使用開發伺服器與熱重載",
    database: "預設使用本機 SQLite 檔案。",
    migration: "先在 backend/ 執行 uv run alembic upgrade head。",
    launch: "pnpm run dev",
    seeder: "啟動前執行 create_seeder；也可依本機環境設定由 dev 指令建立。",
    entry: "前端 http://localhost:5173，後端預設 http://localhost:8000",
    services: "Vite 前端、Uvicorn 後端，背景工作預設在後端行程內執行",
    daily: "每日工作用 run_daily_jobs 手動觸發。若要驗證真佇列，可另外啟動 Redis 和 worker。",
    guide: "前後端分開起",
    href: "#前後端分開起",
  },
] as const;

type PathId = (typeof paths)[number]["id"];

export default function LocalDevelopmentPaths() {
  const [pathId, setPathId] = useState<PathId>("lite");
  const path = paths.find(({ id }) => id === pathId) ?? paths[0];

  return (
    <div className="not-prose grid gap-4 text-indigo-950">
      <div className="flex flex-wrap gap-2" role="group" aria-label="本機開發跑法">
        {paths.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            aria-pressed={pathId === id}
            onClick={() => setPathId(id)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 aria-pressed:border-indigo-600 aria-pressed:bg-indigo-600 aria-pressed:text-white"
          >
            {name}
          </button>
        ))}
      </div>
      <div className="grid gap-4" aria-live="polite" aria-atomic="true">
        <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4">
          <p className="text-sm font-semibold text-indigo-950">{path.purpose}</p>
          <code className="mt-2 block break-words rounded bg-white px-3 py-2 text-xs text-indigo-950">
            {path.launch}
          </code>
        </div>
        <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="啟動前置與入口">
          {[
            { label: "資料庫與 migration", icon: Database, lines: [path.database, path.migration] },
            { label: "初始管理員", icon: UserRound, lines: [path.seeder] },
            { label: "啟動服務", icon: Server, lines: [path.services] },
            { label: "瀏覽器入口", icon: Monitor, lines: [path.entry] },
          ].map(({ label, icon: Icon, lines }) => (
            <div key={label} className="min-w-0 rounded-lg border border-slate-200 bg-white p-3">
              <p className="flex items-center gap-2 text-xs font-semibold text-indigo-950">
                <Icon size={16} className="shrink-0 text-indigo-600" aria-hidden="true" />
                {label}
              </p>
              {lines.map((line) => (
                <p key={line} className="mt-1 break-words text-sm text-slate-600">
                  {line}
                </p>
              ))}
            </div>
          ))}
        </div>
        <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
          <CalendarClock size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            <strong>每日工作</strong> {path.daily}
          </p>
        </div>
      </div>
      <a
        href={path.href}
        className="inline-flex w-fit items-center gap-2 text-sm font-semibold text-indigo-600 underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
      >
        {path.guide}
        <ArrowRight size={16} aria-hidden="true" />
      </a>
    </div>
  );
}
