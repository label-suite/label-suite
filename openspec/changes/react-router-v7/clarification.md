# Clarification

## 檢查範圍

關卡模式：檢查 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`、`proposal.md` 五份產出。specs、design、tasks 尚未產生，相關檢查項標「後續產物」。對照基準是 issue #881 與其留言、公告 GHSA-x8j4-g9rr-8j87、`docs/development/architecture.mdx`、ADR-005、`docs/development/rules/frontend-agent-rules.mdx` 與既有主規格 `frontend-routing`、`auth-guard`、`workspace-tabs`、`app-shell-sidebar`。

本 change 沒有 `docs/specs/` 的業務需求可追溯（技術 change），來源追溯到公告、ADR 與規則文件的條號。

`sa` 留下 10 個待決問題，`sd` 另提 T1–T3。sa1 由維護者在規劃期間裁定；sa4 由 `sd` 查證後結案；其餘 11 題由維護者在 2026-12-11 以問答方式逐題裁定，記為下面的 Q1–Q11。

## 檢查結論

| 面向             | 結論                                                                                                                                                                                    | 問題數 |
| :--------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----- |
| 規格完整性       | 待釐清（Q5 要不要 spec delta；已裁定）；specs、design、tasks 為後續產物                                                                                                                 | 1      |
| API Contract     | 通過：沒有 API 變更，前端單一 HTTP client 與生成型別不受影響（api-contract）                                                                                                            | 0      |
| 邏輯一致性       | 待釐清（Q1、Q4 的版本字樣同步範圍；已裁定）                                                                                                                                             | 2      |
| 可行性           | 通過：React 19.3.1、Node >=26 滿足 `react-router@^7.18.7` 的 peer 與 engines（sa4 已查證）；`navigate()` 回傳型別改變會觸發 `no-floating-promises`，以 `void` 處理（system-design D-3） | 0      |
| 邊界情況         | 通過：守門導向、取代導向、上一頁、頁籤還原、查詢參數狀態都列入 ui-design R1–R13 回歸清單                                                                                                | 0      |
| 跨功能影響       | 待釐清（Q8 稽核豁免移除的時機；已裁定）；共用層 `frontend/src/app/` 會改，本 change 執行期間不與其他產品單並行                                                                          | 1      |
| 可測試性         | 待釐清（Q6、Q7 行為未變的證據與 e2e；已裁定）                                                                                                                                           | 2      |
| 規格範圍         | 通過：不改 `docs/specs/`、`00-prd.mdx`、`design/prototype/`、`design/system/tokens/`；不改畫面                                                                                          | 0      |
| 任務設定驅動     | 通過：只換路由套件，不碰任務類型或任務設定                                                                                                                                              | 0      |
| 測試集答案不外露 | 通過：沒有新的端點、回應或畫面                                                                                                                                                          | 0      |

## 決議（Q）

### Q1. v7 的模式（sa1）

- **來源**：system-analysis §待決問題 1
- **問題**：維持 data mode，或改 declarative／framework mode。
- **決議**：維持 data mode（`createBrowserRouter` 加 `RouterProvider`），只換套件與匯入。
- **理由**：行為不變、改動最小，最快修掉公告。
- **已回修**：system-design 依此撰寫。
- **日期**：`2026-12-11`（維護者）

### Q2. v7 預設行為與 `future` 旗標（sa2、system-design D-1）

- **來源**：system-analysis §待決問題 2；system-design D-1
- **問題**：導覽包進 `startTransition` 等 v7 預設要全採，還是保留舊行為。
- **決議**：全採 v7 預設，不開任何 `future` 旗標。以既有測試與 e2e 證明行為不變；若有測試必須改斷言或加等待才能通過，停下回報，不遷就測試。
- **理由**：路由樹裡沒有 Suspense，預期可觀察行為不變。
- **已回修**：system-design D-1 的提案即為此決議。
- **日期**：`2026-12-11`（維護者）

### Q3. 匯入來源與 `RouterProvider`（sa3、sd T2）

- **來源**：system-analysis §待決問題 3；system-design T2
- **決議**：全面改從 `react-router` 匯入並移除 `react-router-dom`；`RouterProvider` 從 `react-router/dom` 匯入（帶 `flushSync`，與 v6 等價）。
- **理由**：維持單一來源；`react-router/dom` 的 `RouterProvider` 行為與 v6 相同。
- **已回修**：system-design 匯入對照表。
- **日期**：`2026-12-11`（維護者）

### Q4. 文件同步範圍（sa6）

- **來源**：system-analysis §待決問題 6、需求矛盾 C1、C2
- **決議**：把 `docs/development/architecture.mdx`、`openspec/config.yaml`（`rules.ui-design` 的「路由 React Router v6」）、ADR-005 D1、`docs/development/rules/frontend-agent-rules.mdx`、`pnpm-workspace.yaml`、`.github/workflows/ci.yml` 註解、`nginx.conf` 與 `.notecraft` 註解，以及 `.claude/agents/frontend-developer.md`、`.claude/agents/ui-ux.md` 的版本字樣由 v6 改成 v7；只改版本字樣，不動其他內容；有決策紀錄的文件各加一列。
- **理由**：版本升級不是新的技術選型，只同步字樣（C2 的結論：不是新決策）。
- **已回修**：交給 tasks。
- **日期**：`2026-12-11`（維護者）

### Q5. 要不要寫 spec delta（sa7）

- **來源**：system-analysis §待決問題 7；proposal §Capabilities
- **決議**：不寫。使用者可見行為不變，`.openspec.yaml` 設 `skip_specs: true`；驗收靠既有主規格的 Scenario、`pnpm audit` 通過與 `rg "react-router-dom"` 為 0。
- **理由**：沒有新的或修改的需求。
- **已回修**：交給 `planner` 設定 `.openspec.yaml`。
- **日期**：`2026-12-11`（維護者）

### Q6. 要不要補 e2e 旅程（sa8）

- **決議**：不新增。tasks 把守門導向、上一頁、頁籤還原與捲動逐條對到既有測試；找不到覆蓋的才補回歸測試。
- **日期**：`2026-12-11`（維護者）

### Q7. 行為未變的證據（sa10）

- **決議**：`frontend-routing`、`auth-guard`、`workspace-tabs`、`app-shell-sidebar` 的既有測試不改斷言且全數通過，再加 ui-design R1–R13 的瀏覽器比對。
- **日期**：`2026-12-11`（維護者）

### Q8. 稽核豁免何時移除（sa9）

- **決議**：與升級同一個 PR 移除 `pnpm-workspace.yaml` 對 GHSA-x8j4-g9rr-8j87 的豁免；若移除後 `pnpm audit --prod --audit-level high` 因其他公告失敗，不加新豁免，停下回報。
- **日期**：`2026-12-11`（維護者）

### Q9. `handle` 型別（sa5）

- **決議**：最小改動，沿用現有的 `unknown` 收窄，不寫 `any`（system-design D-8）。
- **日期**：`2026-12-11`（維護者）

### Q10. 防止再裝回 `react-router-dom`（sd T1）

- **決議**：加。用既有的 `restrictedImports(...)` 機制在 ESLint 禁止匯入 `react-router-dom`，允許 `react-router/dom` 子路徑，並更新 `frontend/build/eslint-config.test.ts` 的探針。
- **日期**：`2026-12-11`（維護者）

### Q11. React Router 8（sd T3）

- **決議**：這次只升到 v7（`^7.18.7`），React Router 8 另開單評估。
- **日期**：`2026-12-11`（維護者）

### Q12. 實作中發現 transitions 改變 03-01-S66 的行為（推翻 Q2 中 transitions 的部分）

- **來源**：實作第 1 組 1.4；`frontend/src/features/task-management/task-list/task-list-toolbar.test.tsx`「[03-01-S66] 切換語言不清掉篩選」
- **問題**：v7 預設把路由更新包進 `React.startTransition` 後，切換語言時超出範圍的頁碼從「停在最後一頁」變成「跳回第 1 頁」，測試穩定失敗；加 `useTransitions={false}` 即恢復。
- **決議**：關掉 transitions。正式 `RouterProvider` 與所有測試建立的 router（`RouterProvider`、`MemoryRouter`）都設 `useTransitions={false}`，維持 v6 時序；`use-task-list-params.ts` 與所有斷言不改。採用 transitions 另開單評估。
- **理由**：本單只為修安全公告，行為必須完全不變（Q7）；改 hook 等於擴大範圍，其他頁面也可能有同類時序問題。
- **已回修**：第 1 組 commit 7aecd1cc；design、tasks 由 `planner` 同步。
- **日期**：`2026-12-11`（維護者）

### Q13. Vitest 同時載入兩份 react-router

- **來源**：實作第 1 組；Q3 決議 `RouterProvider` 從 `react-router/dom` 匯入
- **問題**：Vitest 預設解析條件把 `react-router` 解析成 CJS，而 `react-router/dom` 以 Node 原生 `require` 取到 ESM，兩份實例的 context 不同，697 個測試失敗；正式建置走 browser 條件不受影響。
- **決議**：在 `frontend/vitest.config.ts` 加 `resolve.conditions`（拿掉 `module`、加 `module-sync`），讓測試與 Node 解析一致；不推翻 Q3。
- **理由**：一行設定即解決，維持 Q3 與 v6 等價的 `flushSync` 行為。
- **已回修**：第 1 組 commit 7aecd1cc；tasks 由 `planner` 同步。
- **日期**：`2026-12-11`（維護者）

## 已修正（P）

| 編號 | 位置             | 問題                                        | 修正                               |
| :--- | :--------------- | :------------------------------------------ | :--------------------------------- |
| P1   | `.openspec.yaml` | Q5 決議不寫 spec delta，但未設 `skip_specs` | 交 `planner` 設 `skip_specs: true` |

另記：`ui-design.md` 在「本次無 UI 變更」之後附了 R1–R13 回歸清單，比 `openspec/config.yaml` `rules.ui-design` 的「只寫一行」多。清單是行為未變的驗收依據（Q7），主 session 接受，不視為缺陷。

## 移出本次的驗收標準

無。

## 交給後續產出

- **specs**：不產生（Q5，`skip_specs: true`）。
- **design**：記錄 Q1–Q11 的決議與理由；D-3（`navigate` 的 `no-floating-promises`）以 `void navigate(...)` 處理，不改 `await`、不關規則、不加 `eslint-disable`。
- **tasks**：
  - 依 system-design 匯入對照表改所有匯入，移除 `react-router-dom`，升 `react-router@^7.18.7`（用 `pnpm add`，不改 `frontend/package.json` 的 version）。
  - ESLint 禁止匯入 `react-router-dom`（Q10）。
  - 同 PR 移除稽核豁免（Q8）。
  - Q4 列的文件與設定只改版本字樣，有決策紀錄的加一列。
  - 驗證：`rg "react-router-dom"` 為 0；前端 lint、typecheck、test、build；正式建置仍剪掉 `/dev/` 頁；前端型別漂移無差異；完整 e2e；`pnpm audit --prod --audit-level high` 通過；ui-design R1–R13 的瀏覽器比對。
  - 既有測試的斷言一律不改；必須改才能過就停下回報（Q2）。
