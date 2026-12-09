# Proposal

## Why

#994 架構審查留下三處不改變使用者可見行為的重構缺口：角色設定儲存寫稽核紀錄時用了第二個時鐘、兩個稽核抽屜各複製一份「載入中」與「讀取失敗」畫面、通知型別有三份平行定義。第一項注入固定時鐘時會讓稽核紀錄與資料列時間不一致；後兩項在日後加欄位或改文案時，容易有一份沒跟上而靜默漏改。維護者 2026-12-09 決定合成一張處理，並同時評估 agent、skill 與規則文件要不要補寫這三個單一入口。

## What Changes

本單沒有 `docs/specs/` 規格頁可追溯，依 spec-migration D4 追溯到規則文件條號與審查來源。畫面、文字與對外 API 不變。

- **重構一（後端）**：`backend/app/modules/admin/service/role_settings.py` 寫稽核紀錄時，改傳同一次儲存取得的 `now`，與資料列時間同源（比照 `backend/app/modules/account/service/user_admin.py`）。補一個注入固定時鐘、斷言三處時間一致的整合測試。不動 Router、schema、`app/core/`。
- **重構二（前端）**：在 `frontend/src/features/admin/audit-log/` 抽出共用的「讀取失敗」與「載入中」元件，`audit-log-sheet.tsx` 與 `role-settings/role-audit-log-sheet.tsx` 都改用；查詢與分頁邏輯各留各的。
- **重構三（前端）**：中性的通知型別只定義一次，`features/admin/notice.ts`、`features/app-shell/toast-store.ts`、`components/app-shell/types.ts` 三處都從它延伸。
- **同步評估**：評估 `.claude/agents/`、`.claude/skills/`、`docs/development/rules/`（B13、F1、F5）是否補寫上述單一入口。要改的檔案列進 `tasks.md`；不改的在 PR 說明寫一句理由。
- 沒有 **BREAKING** 變更。

### 待 clarification 定案的項目

以下都不在本檔定案，括號內是暫採讀法，上游產物以此為前提。

| #   | 項目（一句話）                                                                                                                                                      | 暫採讀法                                                                                                                                                                     | 來源                                             |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------- |
| 1   | #998 留言的「使用者列表視窗回焦會重讀」，與規格 07-02 §權限或資料失效 第 4 條、Q12、主規格 `workspace-tabs` 不一致，是否併進本單（併進會改變本單「行為不變」）      | 不併進本單，維持「畫面與行為完全不變」；sa 建議（a）併進並改寫行為不變那一句，維護者若要保持純重構則另開單                                                                   | system-analysis 待決 1、需求矛盾 A、B            |
| 2   | 回焦重讀修正的範圍是否含兩個稽核抽屜（現況也未關閉回焦重讀，規格未明講是否同一條規則）                                                                              | 隨待決 1 不處理；若待決 1 併入，範圍暫只含使用者列表                                                                                                                         | system-analysis 待決 2                           |
| 3   | 中性通知型別放哪裡：`sd` 主張同檔放 `frontend/src/components/ui/toast.tsx`（與 `ToastVariant` 同檔），`ui-ux` 主張新開 `frontend/src/components/ui/toast-notice.ts` | 兩案都在 `components/ui/`，都排除 `lib/` 與留在 `features/app-shell/`；檔案路徑尚未定案，`tasks.md` 與共用層異動清單等 clarification 拍板後才寫死                            | system-analysis 待決 3；system-design、ui-design |
| 4   | `ShellNotice.variant` 是否改為取自 `ToastVariant`                                                                                                                   | 改為取自 `ToastVariant`；`sd`、`ui-ux` 都查證四個值與順序完全一致，屬純型別收斂                                                                                              | system-analysis 待決 4                           |
| 5   | agent、skill、規則文件的同步範圍（B13 正例是否補「稽核寫入傳同一次 `now`」；F1、F5 是否補通知型別單一入口與稽核抽屜共用元件）                                       | 依 system-analysis 初步判斷：B13、`backend-developer.md`、`code-reviewer.md` 補寫；通知型別單一入口進 F1／F5；稽核抽屜共用元件偏向實踐慣例；`dba.md`、`.claude/skills/` 不改 | system-analysis 待決 5、同步評估表               |
| 6   | 重構一的 specs 來源寫法與驗收依據（沒有規格 Scenario 可引用）                                                                                                       | Scenario 來源引用 backend-agent-rules B13；驗收依測試要點（固定時鐘、無差異不寫、整次只取一次時間）                                                                          | system-analysis 待決 6；system-design            |
| 7   | 兩個稽核抽屜的 Esc 處理不一致（只有使用者管理那個有 `onKeyDown`）是否算缺口                                                                                         | 視為既有差異，本單不改、不對齊；維護者要對齊則另開單                                                                                                                         | ui-design 待決 3                                 |
| 8   | `toast-store.ts` 的 `ToastEntry`（`ToastRequest` 加 `key`）與 `ShellNotice` 形狀相同，是否一併收斂                                                                  | 只動 #998 已列的三份，不擴大                                                                                                                                                 | system-design 待決 3 補充                        |

## Capabilities

### New Capabilities

無。本單沒有新的持久行為。

### Modified Capabilities

- `role-settings`：Requirement「真的有變更的儲存寫一筆權限更新稽核事件」新增可測行為，稽核事件的發生時間與同一次儲存的資料列時間取自同一個時間點（注入固定時鐘時三者相等）。來源：backend-agent-rules B13。

以下三個既有主規格是否需要 delta，取決於上表待決，clarification 後再定案：

- `backend-code-boundaries`：「後端取得現在時間一律經過共用時鐘入口」是否補「寫稽核紀錄沿用同一次取得的時間」（待決 5、6）。
- `frontend-code-boundaries`：是否補通知型別單一入口的 Requirement（待決 5）；目前該 spec 沒有通知相關條文。
- `workspace-tabs`／`user-management`：只有待決 1 併入時才會動，補使用者列表視窗回焦不重讀的 Scenario（待決 1、2）。

重構二、三沒有任何主規格的 Requirement 會變，畫面行為由既有測試與 `role-settings`、`user-management` 現有 Scenario 守住。

## Impact

- 後端：`backend/app/modules/admin/service/role_settings.py`（建構子以 `registry` 取代 `recorder`，每次儲存現建 recorder）；新測試放 `backend/tests/integration/admin/test_role_matrix_save.py`。無 migration、無端點、無 `openapi.json` 與 `frontend/src/api/generated/` 異動（見 `api-contract.md`）。
- 前端：`frontend/src/features/admin/audit-log/`、`frontend/src/features/admin/role-settings/role-audit-log-sheet.tsx`、`frontend/src/features/admin/notice.ts`。
- 共用層：`frontend/src/features/app-shell/toast-store.ts`、`frontend/src/components/app-shell/types.ts`，加上中性型別的新家（`components/ui/toast.tsx` 或 `components/ui/toast-notice.ts`，待定案）。依 AGENTS.md Dispatch，本單不與其他動共用層的單並行，已與 #730 約定本單先合併。
- 文件與 agent：視待決 5，可能涉及 `docs/development/rules/backend-agent-rules.mdx`、`frontend-agent-rules.mdx`、`.claude/agents/backend-developer.md`、`code-reviewer.md`、`frontend-developer.md`。
- 引用來源：Issue #998 本文與 2026-12-09 留言、#994 第 1、4、5 條、backend-agent-rules B13、frontend-agent-rules F1、F5、規格 06-01 §異動紀錄、規格 06-02 §操作紀錄抽屜（Q32、06-02-S63）、規格 07-02 §權限或資料失效。
