# Design

## Context

三項重構都不改變使用者可見行為，也沒有 API 變更（見 `api-contract.md`）。現況與缺口見 `system-analysis.md` §三項重構的現況與目標。沒有 `docs/specs/` 規格頁可追溯，依 backend-agent-rules B13、frontend-agent-rules F1、F5 與 #994 第 1、4、5 條。本 change 的決議是 `clarification.md` 的 D1–D8。

## Goals / Non-Goals

**Goals:**

- 角色設定儲存時，稽核事件與資料列的時間取自同一個 `now`，且有測試鎖住。
- 兩個稽核抽屜的「載入中」與「讀取失敗」各只剩一份實作。
- 中性通知型別只定義一次，三處都從它延伸。
- 依 D5 同步 B13、F5 與兩個 agent 檔。

**Non-Goals:**

- 使用者列表與稽核抽屜的視窗回焦重讀修正：另開 #1012（D1、D2）。
- 兩個抽屜 Esc 處理的差異：記為既有差異，不改（D7）。
- `ToastEntry` 的收斂（D8）。
- 抽屜的查詢、分頁、外框、焦點處理與標題文案：維持各自的寫法。

## Decisions

### D-1 稽核寫入改用同一次取得的 `now`（重構一）

`RoleSettingsService` 建構子的 `recorder: AuditRecorder | None` 換成 `registry: AuditRegistry = AUDIT_REGISTRY`；每次 `save_matrix` 取得 `now` 後，現建 `AuditRecorder(registry=…, clock=lambda: now)`，比照 `backend/app/modules/account/service/user_admin.py`。不保留可注入的 `recorder`，因為注入的 recorder 自帶時鐘，缺口會換個形式留著；已查證沒有任何呼叫端傳過 `recorder=`。不另做共用 helper（只有兩處，不到 R1 值得抽的程度）。細節、類別圖與 Sequence 見 `system-design.md` §分層與類別、§關鍵情境；測試要點見 §測試要點，其中包含「整次儲存只取一次時間」的斷言（tasks 1.1）。

替代方案：保留 `recorder` 參數並在測試注入 → 缺口仍在；改 `AuditRecorder` 預設行為 → 動 `app/core/`，影響所有呼叫端，超出範圍。

### D-2 稽核抽屜只共用載入中與讀取失敗兩塊（重構二）

在 `frontend/src/features/admin/audit-log/` 新增 `AuditLogReadFailed`（props `error: unknown`、`onRetry: () => void`）與 `AuditLogLoading`（props `count: number`）。兩邊現況文案與版面逐項相同（`ui-design.md` §兩個抽屜現況逐項對照），所以不收 className 與文案 props。外框、標題、關閉鈕、焦點回到開啟鈕、Esc 處理、查詢、分頁、何時顯示錯誤的判斷與重試動作都留在各抽屜。元件只有 `features/admin` 一個 feature 用到，依 F5 留在該 feature，不升到 `components/`；角色設定抽屜從 `features/admin/role-settings/` import `features/admin/audit-log/` 屬同一 feature 內，不違反 F1。

替代方案：做成共用抽屜外殼或共用 hook → 兩邊分頁與錯誤時機不同，會逼出大量參數，違反 F5「同一個概念才抽」。

### D-3 中性通知型別放 `components/ui/toast.tsx`，名稱 `ToastNotice`（重構三，clarification D3）

型別加在 `frontend/src/components/ui/toast.tsx`，與 `ToastVariant`、`ToastPlacement` 並列：`variant`、`message`、`description?`、`traceId?: string | null`、`placement?`。`AdminNotice`、`ToastRequest` 改為它的別名，`ShellNotice` 改為 `ToastNotice & { key: number }`，`variant` 因此取自 `ToastVariant`（D4，已查證集合與順序一致）。三個既有名稱保留，使用端的匯入與簽章不變。`key` 不進中性型別，`Toast` 元件 props 不動，`ToastEntry` 不動（D8）。

為何不放 `lib/`：F1 規定 `lib/` 不能 import 上層，拿不到 `ToastVariant`，要放就得搬兩個型別與改 toast 元件，範圍變大。為何不留在 `features/app-shell/`：`features/admin` 不得 import 它（F1）。為何同檔而非新檔：少一個共用層檔案，且符合 F5「同一概念放一起」。對照 `ui-design.md` §重構三、`system-design.md` §待決 3。

### D-4 文件同步範圍（clarification D5）

改：`docs/development/rules/backend-agent-rules.mdx` B13 正例；`.claude/agents/backend-developer.md` 與 `.claude/agents/code-reviewer.md` 的 B13 項；`docs/development/rules/frontend-agent-rules.mdx` F5 補通知型別單一定義。不改：`frontend-developer.md`、`dba.md`、`ui-ux.md`、`acceptance-verifier.md`、`.claude/skills/`，稽核抽屜共用元件也不寫進規則（理由見 clarification D5，需寫進 PR 說明）。

### D-5 specs 範圍

只修改 `role-settings` 的一條 Requirement（時間一致性）。`backend-code-boundaries`、`frontend-code-boundaries`、`workspace-tabs`、`user-management` 不改（D1、D2、D5）。重構二、三沒有主規格行為變化，以既有測試全過證明畫面與行為不變。

## Risks / Trade-offs

- **共用層改動**：`components/ui/toast.tsx`、`features/app-shell/toast-store.ts`、`components/app-shell/types.ts` 屬共用層，依 AGENTS.md Dispatch 不與 #730 等動共用層的單並行；本單先合併。
- **型別別名遺漏讀取方**：`app-shell.tsx`、`shell-main.tsx` 等讀取方靠 `typecheck` 與既有測試確認；欄位未變，風險低。
- **抽出元件造成畫面微差**：以既有 `audit-log-sheet.test.tsx`、`role-audit-log-sheet.test.tsx` 全過，加上驗收時與 `main`（`177a1bb6`）同畫面逐項比對。
- **遷移與回滾**：無 migration、無資料變動、無 API 變動。回滾是還原 commit；後端改動只在 service 內，前端為純型別與元件搬移。
- **取捨**：換掉 `recorder` 建構子參數是對 service 簽章的內部變更，已查無呼叫端，若日後有人需要注入 recorder，改傳 `registry` 即可。
