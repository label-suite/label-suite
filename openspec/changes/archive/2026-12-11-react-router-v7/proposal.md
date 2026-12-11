# Proposal

## Why

前端使用的 React Router 6.30.6 落在 GHSA-x8j4-g9rr-8j87（路徑比對 ReDoS，受影響範圍 `>=6.0.0 <7.18.3`），6.x 沒有修正版，只能升到 v7 的 7.18.3 以上；目前 CI 的 `dependency-audit` 靠豁免這則公告維持通過。維護者 2026-12-11 決定把本單移回優先處理（#839 已併入本單；升級須排在「登入後回原頁」這類由網址參數決定導向的功能之前）。

## What Changes

- 前端路由套件由 `react-router-dom` 6.30.x 升到 `react-router` 7（`^7.18.7`，公告修補下限 7.18.3），移除 `react-router-dom`；以 `pnpm --filter frontend add`／`remove` 操作（Hard Rule 3）。
- **沿用 data mode**（`createBrowserRouter` 加 `RouterProvider`，維護者 2026-12-11 裁定）：只換套件與匯入來源，約 70 個前端檔案（含 `render-*.test-helper.tsx`、`render-gallery.test-helper.tsx` 等測試輔助）機械式改匯入。框架模式、宣告式模式、loader、action、型別安全路由產生器、任何 `future` 旗標都不納入。
- 依 system-design D-3，非測試 13 檔 21 處 `navigate(...)` 改為 `void navigate(...)`，維持「發出即走」的時序，不放寬 lint、不加 `eslint-disable`、不用 `any`（Hard Rule 7）。
- 採用 v7 預設行為（D-1 的 `startTransition` 等）；既有測試不改斷言，若需改斷言或加等待才能通過，視為行為改變，停下回報。
- 移除 `pnpm-workspace.yaml` 的 `auditConfig.ignoreGhsas` 豁免區塊與註解；`dependency-audit` 指令不變，且不得新增其他豁免。
- 同步文件與規劃規則中的版本字樣：`docs/development/architecture.mdx`（§技術選型、§部署與維運 CI 安全掃描列、決策紀錄）、`openspec/config.yaml` 的 `rules.ui-design`；其餘文件範圍見待決問題 6。
- 無 **BREAKING** 的使用者可見變更；唯一的破壞性變動是相依套件的大版本升級，內部匯入來源改變。
- 不包含：任何畫面、文案、路徑、頁籤與守門規則的改變；`docs/specs/`、`design/prototype/`、`design/system/tokens/`；後端、API 契約、資料模型（`frontend/src/api/generated` 不應漂移）；#1036 的其他間接相依升版；React Router 8。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

無（建議 `.openspec.yaml` 設 `skip_specs: true`，理由見待決問題 7）。使用者可見行為不變，既有 `frontend-routing`、`auth-guard`、`workspace-tabs`、`app-shell-sidebar` 的 Scenario 必須原封通過，作為「行為未變」的證據，不改寫其 Requirement。

## Impact

- 程式：`frontend/package.json`、`pnpm-lock.yaml`、`frontend/src/app/router.tsx` 與外殼、頁籤、守門；`frontend/src/features/{auth,admin,account-profile,dashboard,task-management,app-shell}`、`frontend/src/pages/*`、`frontend/src/components/`、`frontend/src/lib/route-paths` 與全部測試輔助。動到共用層，依 AGENTS.md Dispatch 不與其他產品單並行。
- 設定與文件：`pnpm-workspace.yaml`、`frontend/eslint.config.js`（若採 T1）、`docs/development/architecture.mdx`、`openspec/config.yaml`；其餘依待決問題 6。`docs/diagrams/architecture/` 常駐文件預期無異動（`frontend-routes.mdx` 沒有版本字樣）。
- 依賴與順序：#1036 已合併（鎖檔不衝突）；#730、#1019、#1012 都動共用層，須排在本單之後或前後串行。
- 驗證：`pnpm --filter frontend typecheck`、`lint`、`test`、`build`、e2e 全過；`rg "react-router-dom"` 為 0；移除豁免後 `pnpm audit --prod --audit-level high` 通過。

## 引用的需求來源

本變更是技術遷移，沒有 `docs/specs/` 規格可追溯（spec-migration D4），改追溯：

- Issue #881 與其留言（含 #839 併入、2026-12-11 移回優先）；公告 GHSA-x8j4-g9rr-8j87。
- `docs/development/architecture.mdx` §技術選型（前端列）、§部署與維運（CI 安全掃描列）、決策紀錄 2026-12-02。
- `docs/development/adr/005-frontend-architecture.mdx` D1。
- `docs/development/rules/frontend-agent-rules.mdx` F1；`AGENTS.md` Hard Rule 3、7。
- `openspec/specs/frontend-routing`、`auth-guard`、`workspace-tabs`、`app-shell-sidebar`（維持不變的行為）。
- 本 change 的 `system-analysis.md`、`system-design.md`（D-1 至 D-10、T1 至 T3）、`ui-design.md`（R1 至 R13）、`api-contract.md`（無 API 異動）。

## 待決問題（交 clarification 一次問完）

已決：sa 1（沿用 data mode，維護者 2026-12-11）。已查證：sa 4（React 19.3.1、Node `>=26` 滿足 `react-router@7.18.7` 的 peer 與 engines，無須先升其他相依）。以下為仍待決的 11 題，每題附建議答案。

| #    | 問題                                                                                                      | 建議答案                                                                                                                                                                                                                                                                                                                               | 影響                                                                                                                                          |
| :--- | :-------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| sa2  | v7 的 `future` 旗標與預設行為（D-1 `startTransition` 為主要取捨）：全採 v7 預設，還是對風險項保留舊行為？ | 全採 v7 預設、不開任何 `future` 旗標；以既有守門、頁籤、捲動還原測試與 e2e 證明行為不變，測試顯示行為改變即停下回報，不在測試補 `waitFor` 遷就                                                                                                                                                                                         | 決定 tasks 是否需要退出開關的備案；若選保留舊行為，要查證 7.18 的 transition 開關並新增設定與其測試                                           |
| sa3  | 全面改匯入 `react-router` 並移除 `react-router-dom`，還是保留 `react-router-dom` 7？                      | 全面改 `react-router`、移除 `react-router-dom`（issue 任務項目寫法，單一來源）                                                                                                                                                                                                                                                         | 決定約 70 檔是否機械式改匯入、相依清單與 `rg` 驗收指令；保留則留下雙來源                                                                      |
| sa5  | 路由 `handle` 型別：借機調整，還是最小改動？                                                              | 最小改動（D-8）：沿用現有收窄、不新增泛型型別、不寫 `any`                                                                                                                                                                                                                                                                              | 影響型別檢查的改動範圍，不影響行為；選調整則 tasks 增加型別重構                                                                               |
| sa6  | 文件同步範圍：哪些納入本單？ADR 與規則文件改版本字樣還是新增決策紀錄（對應 sa 矛盾 C2）？                 | 納入：`architecture.mdx`、`openspec/config.yaml`、ADR-005 D1、`frontend-agent-rules.mdx`、`pnpm-workspace.yaml`、`ci.yml` 註解、`nginx.conf` 與 `.notecraft` 註解；現況敘述改版本字樣，並在各文件決策紀錄加一列。`.claude/agents/frontend-developer.md`、`ui-ux.md` 屬工具設定，**請維護者確認是否一併改**（建議一併改，只動版本字樣） | 決定 PR 的文件範圍、`technical-writer` 任務與 design-reviewer 檢查範圍；`.claude/agents/` 不改會留下過時字樣                                  |
| sa7  | 是否需要 spec delta？                                                                                     | 不需要：使用者可見行為不變，套件版本不是業務 Requirement；`.openspec.yaml` 設 `skip_specs: true`，驗收以既有 Scenario 原封通過加 `pnpm audit` 與 `rg` 指令表達，不為通過驗證硬造 Requirement                                                                                                                                           | 決定 specs 產物為空、acceptance 覆蓋表以既有 capability Scenario 對照；若要寫進 capability，需在 `frontend-routing` 加 delta 並多一份 spec 檔 |
| sa8  | e2e 要不要補旅程？                                                                                        | 不新增 e2e；三種守門導向、上一頁、頁籤還原與捲動已有單元或 e2e 覆蓋（system-design 測試策略表），tasks 逐條對到既有測試，找不到覆蓋的 Scenario 才補回歸測試                                                                                                                                                                            | 決定測試任務量、CI 時間與 acceptance.md 的覆蓋表                                                                                              |
| sa9  | 豁免移除時點與其他公告的邊界？                                                                            | 與升級同一個 PR 移除（#1036 已合併，鎖檔無衝突）；移除後若 `pnpm audit --prod --audit-level high` 因其他公告失敗，不加新豁免，停下回報由維護者決定（撰寫時查證沒有此情形）                                                                                                                                                             | 決定 CI 能否在 PR 全綠與 tasks 順序                                                                                                           |
| sa10 | 以哪些 Scenario 作為「行為未變」的證據？                                                                  | 既有 `frontend-routing`、`auth-guard`、`workspace-tabs`、`app-shell-sidebar` 測試不改斷言、全數通過，加 ui-design R1 至 R13 的瀏覽器比對；不新增回歸測試，除非找不到覆蓋                                                                                                                                                               | 決定 acceptance-verifier 驗證範圍與是否新增測試                                                                                               |
| T1   | 要不要在 `frontend/eslint.config.js` 加 `no-restricted-imports` 禁止匯入 `react-router-dom`？             | 加（走既有 `restrictedImports(...)` 機制，訊息指向 `react-router`），並更新 `frontend/build/eslint-config.test.ts` 的探針（若列舉限制集合）                                                                                                                                                                                            | 多一個 eslint 設定與測試的 task；不加則靠審查守住單一來源                                                                                     |
| T2   | `RouterProvider` 從 `react-router/dom` 還是 `react-router` 匯入？                                         | `react-router/dom`（帶 `flushSync`，與 v6 等價、官方對 DOM 應用的寫法）；代價是同一套件兩個匯入來源，T1 的限制規則須允許此子路徑                                                                                                                                                                                                       | 影響 `main` 或 router 入口一處匯入與 T1 的 lint 規則寫法，不影響行為                                                                          |
| T3   | 是否直接升 React Router 8（8.5.4，peer `react >=19.2.7`、`node >=22.22.0`）？                             | 不升，照 issue 升 `^7.18.7`；v7 是修補公告的最小大版本，8 有另外的破壞性變更，混入會擴大「行為不變」的證明範圍；升 8 另開單評估                                                                                                                                                                                                        | 選 8 則範圍、相依與驗證全部重估，且須重新確認 peer 要求（React 19.3.1 是否滿足）                                                              |
