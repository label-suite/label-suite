# Design

## Context

前端是 Vite 單頁應用，路由用 `createBrowserRouter` 加 `RouterProvider`（data mode），守門、`handle`、開發頁 `lazy` 都依賴它。現況依賴 `react-router-dom` 6.30.6。動機見 proposal.md「Why」。本次沒有後端、API、資料模型與畫面異動（api-contract.md、ui-design.md），所以沒有 specs（`.openspec.yaml` 設 `skip_specs: true`）。各項細節以 system-design.md 為準，這份只記決策、取捨與遷移；下表的「依據」欄指回該份的段落。

## Goals / Non-Goals

**Goals:**

- 以最小改動升到 `react-router@^7.18.7`，修掉 GHSA-x8j4-g9rr-8j87，並在同一個 PR 移除稽核豁免。
- 使用者可見行為與升級前完全一致，用既有測試與 ui-design R1 至 R13 證明。
- 之後不會有人把 `react-router-dom` 裝回來形成雙來源。

**Non-Goals:**

- 不採用 v7 新能力（框架模式、loader、action、型別安全路由產生器、任何 `future` 旗標）。
- 不升 React Router 8；不處理 #1036 的其他間接相依；不改 `docs/specs/`、`design/`。

## Decisions

| 決策                                                                                               | 內容與理由                                                                                                                                                                                                                                                                                                                                                                                                | 放棄的替代方案                                                                                         | 依據                                              |
| :------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- | :------------------------------------------------ |
| Q1 沿用 data mode                                                                                  | 只換套件與匯入，行為不變、改動最小，最快修掉公告                                                                                                                                                                                                                                                                                                                                                          | 宣告式會失去 `useMatches`，頁籤與側欄判定須重寫；框架模式要動建置設定與 `import.meta.env.DEV` 剪除機制 | system-design「套件與版本」「路由模組與匯入關係」 |
| Q2 全採 v7 預設、不開 `future` 旗標；transitions 例外（見 Q12）                                    | 路由樹沒有 Suspense，其餘預設行為可觀察結果預期不變，以既有測試與 e2e 證明；若任何既有測試必須改斷言或加等待才能通過，視為行為改變，停下回報，不遷就測試                                                                                                                                                                                                                                                  | 保留舊行為需另查並新增設定與測試                                                                       | system-design D-1、D-2、D-4 至 D-7、D-9、D-10     |
| Q12 關閉 transitions（推翻 Q2 中 `startTransition` 的部分）                                        | 實作時發現 v7 預設把路由更新包進 `React.startTransition` 後，`[03-01-S66]` 切換語言時超出範圍的頁碼由「停在最後一頁」變成「跳回第 1 頁」。正式 `RouterProvider` 與所有測試建立的 router（`RouterProvider`、`MemoryRouter`，含 `blocked-flow.test.tsx` 檔內的 `RouterWrapper`）一律設 `useTransitions={false}`，維持 v6 時序；`use-task-list-params.ts` 與所有斷言不改。是否採用 transitions 由 #1042 評估 | 改 hook 擴大本單範圍，且其他頁面可能有同類時序問題；留著預設行為會改變可觀察行為，違反 Q7              | system-design D-1                                 |
| Q13 Vitest 解析條件                                                                                | Vitest 預設條件把 `react-router` 解析成 CJS，而 `react-router/dom` 以 Node 原生 `require` 取到 ESM，兩份實例的 context 不同（697 個測試失敗）。在 `frontend/vitest.config.ts` 的 `resolve.conditions` 拿掉 `module`、加 `module-sync`，讓測試與 Node 解析一致；正式建置走 browser 條件不受影響，不推翻 Q3                                                                                                 | 改回從 `react-router` 匯入 `RouterProvider` 會失去與 v6 等價的 `flushSync`（推翻 Q3）                  | system-design T2                                  |
| Q3 全面改匯入 `react-router`，移除 `react-router-dom`；`RouterProvider` 從 `react-router/dom` 匯入 | 單一套件來源；`react-router/dom` 的 `RouterProvider` 帶 `flushSync`，與 v6 等價，之後用 `flushSync` 選項不會靜默失效                                                                                                                                                                                                                                                                                      | 保留 `react-router-dom` 7 留下雙來源；`RouterProvider` 從根匯入少了 `flushSync`                        | system-design「匯入對照」、T2                     |
| D-3 `void navigate(...)`                                                                           | v7 `useNavigate()` 回傳 `void \| Promise<void>`，`strictTypeChecked` 的 `no-floating-promises` 會擋下非測試 13 檔 21 處。兩個測試輔助的 `navigate` 變數宣告為 `(to: string) => void`，不會被擋，是否加 `void` 以 lint 結果為準，沒被擋就不加。每處改為 `void navigate(...)`，明示丟棄 Promise，維持 v6「發出即走」的時序                                                                                  | 改 `await` 會改變後續程式的執行時機；關閉規則或加 `eslint-disable` 違反既有 lint 約束                  | system-design D-3                                 |
| Q4 版本字樣同步只改字樣                                                                            | 升版不是新的技術選型（sa 矛盾 C2 的結論），所以只把 v6 改 v7，有決策紀錄的文件各加一列，不重寫 ADR 內容                                                                                                                                                                                                                                                                                                   | 在 ADR 新增一條決策會把升版誤記成新選型                                                                | system-analysis「需求矛盾」C1、C2                 |
| Q5 不寫 spec delta                                                                                 | 使用者可見行為不變，沒有新的或修改的需求；驗收靠既有主規格 Scenario 原封通過、`pnpm audit` 通過、`rg "react-router-dom"` 為 0                                                                                                                                                                                                                                                                             | 在 `frontend-routing` 加「路由套件版本」不是業務 Requirement                                           | proposal「Capabilities」                          |
| Q6、Q7 不新增 e2e，行為證據用既有測試加 R1 至 R13                                                  | 守門導向、上一頁、頁籤還原與捲動已有單元或 e2e 覆蓋；既有斷言不改，找不到覆蓋才補回歸測試                                                                                                                                                                                                                                                                                                                 | 新增 e2e 旅程增加 CI 時間且測的是舊行為                                                                | system-design「測試策略」、ui-design R1 至 R13    |
| Q8 同一個 PR 移除稽核豁免                                                                          | 升級即修補，留著豁免等於繼續忽略公告。移除後若 `pnpm audit --prod --audit-level high` 因其他公告失敗，不加新豁免，停下回報                                                                                                                                                                                                                                                                                | 等 #1036 合併再移除（#1036 已合併，沒有必要）                                                          | system-design「稽核豁免移除」                     |
| Q9 `handle` 型別最小改動                                                                           | 沿用現有 `unknown` 收窄，不新增泛型型別，不寫 `any`（Hard Rule 7）                                                                                                                                                                                                                                                                                                                                        | 借機型別重構擴大改動與驗證範圍                                                                         | system-design D-8                                 |
| Q10 ESLint 禁止匯入 `react-router-dom`                                                             | 用既有 `restrictedImports(...)` 機制，訊息指向 `react-router`，且不影響 `react-router/dom`；同步更新 `frontend/build/eslint-config.test.ts` 的探針                                                                                                                                                                                                                                                        | 只靠審查守住，無法機械擋下                                                                             | system-design T1                                  |
| Q11 只升 v7                                                                                        | v7 是修補公告的最小大版本，React Router 8 有另外的破壞性變更，混入會擴大「行為不變」的證明範圍，另開單評估                                                                                                                                                                                                                                                                                                | 直接升 8                                                                                               | system-design T3                                  |

## Risks / Trade-offs

- [v7 預設的 `startTransition` 改變導向後的渲染時機（已在 `[03-01-S66]` 實測出差異）] → 關閉 transitions（Q12），維持 v6 時序；既有測試與 e2e 不改斷言，需要改斷言或加等待才能過的測試都停下回報。採用 transitions 由 #1042 評估。
- [測試環境同時載入兩份 `react-router`] → `frontend/vitest.config.ts` 調整 `resolve.conditions`（Q13）；若之後升級套件出現同類現象，先檢查解析條件。
- [約 70 個檔案機械式改匯入，漏改造成混用兩個套件] → `rg "react-router-dom"` 只剩防護本身（`frontend/eslint.config.js`、`frontend/build/eslint-config.test.ts`）與決策紀錄列、lint 規則（Q10）、`pnpm-lock.yaml` 只剩 `react-router@7`。
- [`void navigate(...)` 漏改] → `pnpm --filter frontend lint` 與 `typecheck` 會在 `no-floating-promises` 或 `no-misused-promises` 擋下。
- [`/dev/` 頁剪除機制被套件結構破壞] → `pnpm --filter frontend build` 與既有「正式建置不含開發頁」驗證，並檢查輸出不含 `/dev/` 字串。
- [移除豁免後出現其他高風險公告] → 不加豁免，停下回報（Q8）；撰寫時查證沒有。
- [共用層改動與其他產品單衝突] → 依 AGENTS.md Dispatch 不並行；本單排在 #730、#1019、#1012 之前或串行。
- [開發主控台出現 v7 的 `HydrateFallback` 或 future 提示] → 接受提示，不為消提示而加畫面或開旗標（D-4、D-7）。

## Migration Plan

1. 以 `pnpm --filter frontend add react-router@^7.18.7`、`pnpm --filter frontend remove react-router-dom` 更新相依與鎖檔（不改 `frontend/package.json` 的 version）。
2. 依匯入對照改全部匯入，`navigate(...)` 加 `void`；加 ESLint 規則與探針；跑前端 lint、typecheck、test、build。
3. 移除 `pnpm-workspace.yaml` 的稽核豁免，跑 `pnpm audit --prod --audit-level high`。
4. 同步文件與設定的版本字樣與決策紀錄。
5. 跑完整 e2e 與 R1 至 R13 瀏覽器比對。

沒有資料或 migration。回滾：還原此 PR（merge commit）即可回到 v6 與豁免；沒有資料、API 或使用者狀態需要處理。`sessionStorage` 的 `labelsuite.workspaceTabs` 格式不變，升級前後互相相容。
