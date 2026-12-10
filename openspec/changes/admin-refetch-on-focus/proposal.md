# Proposal

## Why

規格 07-02 §權限或資料失效 第 4 條與 Q12 規定系統不主動推播權限變更、狀態只在下一次切回頁籤時重新檢查，主規格 `workspace-tabs` 也寫明 MUST NOT 在視窗重新取得焦點時重新檢查。使用者管理的帳號列表、異動紀錄面板與角色設定的操作紀錄抽屜卻沿用讀取函式庫的預設，瀏覽器視窗重新取得焦點或網路恢復連線就重讀；被降級的系統管理員沒有切換頁籤，只要切回瀏覽器視窗就被帶離頁面（issue #1012 §問題描述）。這三處會漏掉，是因為工作頁籤當初的實作規則只要求「會畫攔阻畫面的讀取」自己關掉回焦重讀，範圍比規格窄（system-analysis §需求矛盾 第 4 點）；#730 任務列表等之後的登入後頁面也會遇到同一個缺口，所以這次改的是全站讀取的預設（clarification D1）。

同一張單另外併入兩件事：維護者 2026-12-10 裁定的稽核抽屜 Esc 規則（規格 06-01 Q21、06-02 Q39，#1021 已寫回），以及兩支沒有真的驗到「回焦不重讀」的既有測試（issue §工作項「修正兩個沒有真的驗到『回焦不重讀』的既有測試」）。

## What Changes

只改前端。版面、文案與控制項不變（ui-design.md）；API、資料模型、錯誤碼與端點授權不變（api-contract.md）。回焦與恢復連線採方案 A：改全站讀取的預設（clarification D1）。

- **回焦與恢復連線不重讀**：`frontend/src/app/query-client.ts` 的 `createQueryClient()` 把查詢的預設改成視窗重新取得焦點、網路恢復連線時都不重讀；`retry` 照舊關掉，頁面重新掛載（進入頁面、切回頁籤）時的重讀不動。
  - issue §工作項「全站讀取預設改成視窗回焦、重新連線都不重讀」由這個預設做到；使用者列表、角色設定的操作紀錄抽屜、使用者管理的異動紀錄抽屜三項「關掉視窗回焦與重新連線時的重讀」也由它做到。`use-user-list.ts`、`audit-log-sheet.tsx` 與 `role-audit-log-sheet.tsx` 的讀取不另寫 `false`（D1；system-design §issue 工作項的對應）。
  - 其他讀取時機照舊：進入頁面、切回頁籤、使用者自己的操作（搜尋、篩選、換頁、切換每頁筆數、按「重試」、開啟面板或抽屜、捲到底載入下一批、送出異動），以及寫入成功後的失效（system-analysis §範圍 第 2 點）。
  - 被降級、停用或改 Email 的系統管理員切回瀏覽器視窗時，不再被帶離頁面；畫面上已顯示的內容留著，到下一次操作或切回這個頁籤才被擋下，擋下之後的去處不變（規格 06-01 §卡控機制 第 3 條；06-02 §怎麼進來、誰進得來 第 5、9 條）。
  - 讀取失敗之後，回焦或恢復連線都不會讓畫面自己重讀，畫面停在錯誤說明與「重試」。離線時使用者自己發起的讀取，恢復連線後接續送出，不算重讀（clarification D4；system-design 技術待決 8）。
  - 已明寫關掉回焦或恢復連線重讀的讀取（權限矩陣、個人設定、儀表板卡 A、登入狀態、頁籤夾具）保留原寫法（D1）。
  - 連帶改變是 system-design §讀取盤點 第 4–8 列：
    - 開發用健康檢查頁 `/dev/health` 的讀取明寫打開回焦與恢復連線重讀，保留原行為（D2）。
    - 登入頁設定讀取失敗後不再自動補讀、註冊頁不再在使用者填到一半時換成說明卡、已儲存的頭像下載失敗後不再自動重試；三項照接受，列在 PR 說明（D3）。
    - 登入狀態與頁籤夾具在恢復連線時也不再重讀；頁籤夾具因此符合 `workspace-tabs` 新增的恢復連線 Scenario。
- **Esc**：角色設定的操作紀錄抽屜被錯誤提示蓋住時按 Esc，抽屜關閉，錯誤提示留在頁面上，正在編輯的內容不受影響（規格 06-02 Q39、06-02-S77；issue §工作項「角色設定的操作紀錄抽屜被錯誤提示蓋住時，Esc 直接關抽屜，錯誤提示留在頁面上」）。
  - 不論提示與抽屜誰先出現，結果都相同（06-02-S77 的條件不分先後；system-analysis §待決問題 第 2 題）。
  - 提示不分種類（成功、提示、警告蓋在抽屜上也一樣）是設計推論，不是維護者決議：與使用者管理的現況一致，原型的提示也不接 Esc（clarification D7；ui-design §互動：Esc 與提示、system-design §Esc：錯誤提示蓋在操作紀錄抽屜上）。
  - 只改 `frontend/src/features/admin/role-settings/role-audit-log-sheet.tsx`，寫法與使用者管理的異動紀錄面板相同。
  - 使用者管理的異動紀錄面板現況已符合 06-01-S91，不改行為。它的 Esc 測試補上「錯誤提示仍在頁面上」的斷言（D5），另加兩支守門測試：錯誤提示先出現、再開面板的順序，以及走真實頁面、驗面板關閉後回到列表的那一支（design D7）。
  - 使用者管理的四個對話框、`frontend/src/components/ui/toast.tsx`、`frontend/src/components/ui/sheet.tsx` 與 `design/system/components/toast.md` 都不動。
- **兩支既有測試**：`frontend/src/app/app-shell-layout.test.tsx:260` 與 `e2e/app-shell/workspace-tabs.spec.ts:741` 在 `document` 上派發不冒泡的 `visibilitychange`，讀取機制收不到。改成讓 `window` 收得到（system-design 技術待決 4），真的驗到主規格 `app-shell-sidebar`「視窗重新取得焦點 MUST NOT 讓側欄改變」與 `workspace-tabs` Scenario「視窗回焦時不重新檢查」。被測的讀取本來就不回焦重讀，修正後照樣通過；「先失敗」要另外證明修正後的測試抓得到回焦重讀，做法寫在 design.md 與 tasks（system-analysis §範圍 第 4 點）。
- **測試先行**：每一項都有先在修正前的程式上失敗、修正後通過的測試（issue §工作項「以上每一項都有先失敗、修正後通過的測試」；system-design §失敗測試先行計畫）。
- 沒有 **BREAKING** 變更。

不在本次範圍（system-analysis §範圍「這次不包含」）：被擋下之後的去處；沒有錯誤提示時的 Esc（照原型直接關）；錯誤提示本身的位置、秒數、單一實例、不能用 Esc 關，以及鍵盤碰不到關閉鈕的既有缺口（`design/system/design-gaps.md` G-08）；讀取的網路模式（D4）；後端、`docs/specs/`、PRD、`design/prototype/` 與 `design/system/`。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `frontend-api-client`：新增一條與「伺服器資料快取不自動重試」並列的 Requirement「伺服器資料快取不在回焦或恢復連線時重讀」：預設不在瀏覽器視窗重新取得焦點或網路恢復連線時重讀；頁面重新掛載、使用者自己的操作與寫入成功後的失效照常讀取；例外寫成封閉清單，唯一的例外是開發用健康檢查頁（D2），新增例外要以 delta 修改這一條的例外清單（design D3）；離線時發起、被暫停的讀取在恢復連線時送出原本那一次，不算重讀（D4）。權限矩陣既有的「不回焦重讀」也由這一條涵蓋（D6）。來源：規格 07-02 §權限或資料失效 第 4 條、Q12；clarification D1、D2。
- `workspace-tabs`：修改 Requirement「切回時權限或資料失效顯示攔阻畫面且不自動關閉」，把網路恢復連線與視窗重新取得焦點並列為 MUST NOT 重新檢查的時機，新增 Scenario「恢復連線時不重新檢查」；既有 6 個 Scenario 的文字不變。來源：規格 07-02 §權限或資料失效 第 4 條「狀態只在下一次切回時重新檢查」、§不支援的事 第 4 條、Q12、07-02-S29；system-analysis §需求矛盾 第 6 點。頁籤夾具原本恢復連線會重讀（system-design §讀取盤點 第 8 列），新預設讓它符合這一條。
- `user-management`：
  - 新增 Requirement「帳號列表與異動紀錄不在回焦或恢復連線時重讀」：被降級的系統管理員回焦時不被帶離頁面，到下一次操作或切回頁籤才被擋下；讀取失敗後恢復連線，畫面停在錯誤說明與「重試」。來源：規格 07-02 §權限或資料失效 第 4 條、Q12；06-01 §存取與分頁切換 條列後第 1 點、§卡控機制 第 3 條。
  - 新增 Requirement「異動紀錄面板被錯誤提示蓋住時按 Esc 仍關閉」：面板關閉、錯誤提示留在頁面上；Scenario 沿用 06-01-S91「錯誤通知蓋在異動紀錄面板上時按 Esc」。來源：06-01 §邊界情況「異動紀錄」最後一條、Q21。行為現況已是如此，這一條讓 capability 寫明，並由測試守住。
- `role-settings`：
  - 新增 Requirement「操作紀錄不在回焦或恢復連線時重讀」：已載入的每一批都不重讀；第一批或下一批讀取失敗後恢復連線，抽屜停在錯誤說明與「重試」。來源：規格 07-02 §權限或資料失效 第 4 條、Q12；06-02 §怎麼進來、誰進得來 第 5 條、§查看操作紀錄 › 操作紀錄抽屜 第 7–9、11 條。
  - 新增 Requirement「操作紀錄抽屜被錯誤提示蓋住時按 Esc 仍關閉」：抽屜關閉、錯誤提示留在頁面上，正在編輯的內容不受影響；Scenario 沿用 06-02-S77「錯誤通知蓋在操作紀錄抽屜上時按 Esc」。來源：06-02 §邊界情況「操作紀錄」最後一條、Q39。

不出 delta 的相關 capability：

- `dev-health-page`：健康檢查明寫打開回焦與恢復連線重讀、保留原行為，Requirement「等待回應時顯示載入中」舉的背景更新例子「切回分頁」照舊成立，不修改（D2）。
- `app-shell-sidebar`：Requirement「導覽項依系統角色顯示」已寫「視窗重新取得焦點 MUST NOT 讓側欄改變」，本次只修驗它的測試。
- `account-login`、`self-registration`、`account-profile`：新預設拿掉登入頁設定與已儲存頭像讀取失敗後的自動補讀，這幾個 capability 都沒寫讀取失敗後何時再讀，條文不動（D3；system-design §登入與註冊頁、§讀取盤點 第 5、6 列）。`account-profile`「個人設定頁只在進入、切回與被擋下後的重查時讀取」與 `dashboard`「只有還沒有任務角色的平台成員才讀卡 A 的兩格」也不變。
- 權限矩陣既有的「不回焦重讀」不寫進 `role-settings`：它已明寫關掉、行為不變，也不在 issue 的工作項裡；補 Scenario 只會多一支修正前也通過的測試。它由 `frontend-api-client` 的新條文涵蓋（D6）。

## Impact

- 程式：`frontend/src/app/query-client.ts`（兩個新預設與檔頭註解）、`frontend/src/features/system-health/health-status-panel.tsx`（健康檢查明寫打開，D2）、`frontend/src/features/admin/role-settings/role-audit-log-sheet.tsx`（Esc）。`use-user-list.ts` 與 `audit-log-sheet.tsx` 不改；`role-audit-log-sheet.tsx` 的讀取也不改，只改 Esc（D1）。
- 測試：`frontend/src/app/query-client.test.ts`（第 119 行的等值斷言改成新的整組預設，另加回焦、恢復連線、重新掛載三種，以及鎖住 D4 的「離線時發起的讀取在恢復連線時送出一次」）、`frontend/src/features/system-health/health-status-panel.test.tsx`（健康檢查仍會回焦與恢復連線重讀）、`frontend/src/features/admin/user-management/user-list.test.tsx`、`frontend/src/features/admin/audit-log/audit-log-sheet.test.tsx`、`frontend/src/features/admin/role-settings/role-audit-log-sheet.test.tsx`、`e2e/app-shell/workspace-tabs.spec.ts`（新增「恢復連線時不重新檢查」），以及上述兩支既有測試；各支的操作與斷言見 system-design §失敗測試先行計畫 與 design.md。
- 共用層與派工：動到 `frontend/src/app/`，依 AGENTS.md「Project Board and Dispatch」的 Dispatch，本單不與其他產品單同一波平行。
- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx` 兩個頁面元件列、兩條路由的規格欄與決策紀錄，已由 ui-ux 在 ed5cad25 改好。另需改四處，由改 `query-client.ts` 的 [@frontend-developer] task 同步：§前端骨架 › 單一 HTTP 邊界「`createQueryClient()` 把查詢與寫入的 `retry` 都關掉」那一句；§頁面與功能元件 `DevTabFixturePage` 列與 §前端骨架 › 登入狀態與守門 `useSessionState`、`sessionQueryOptions` 列的「視窗取得焦點不重查」都補上恢復連線；§決策紀錄 2026-12-10 那一列補上這幾處異動，以及 §單一 HTTP 邊界、§登入狀態與守門 的連結。`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 不動。
- API 與後端：無。`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 與 `frontend/src/api/generated/` 不需重新產生。
- 使用者看得到的差異：system-analysis §修正後使用者看得到的差異 第 1–4 點。其中第 2 點：其他系統管理員新增或修改的帳號與紀錄，要等切回頁籤或自己操作才出現在畫面上。登入前頁面與頭像的連帶改變見 D3，由 PR 說明列出。
- 驗收：acceptance 的規格頁覆蓋表要列 06-01-S91、06-02-S77；兩個真實的系統管理頁替 07-02 §權限或資料失效 第 4 條補上證據。06-01-S06、S07 的觸發是改篩選與停用帳號，修正後照樣成立；07-02-S26～S29、S80 不在 `scenario-ledger.json` 的移交清單裡（system-analysis §會影響或被依賴的部分）。
- 下游：之後的登入後頁面直接沿用新預設，不必逐處關掉。#730 任務列表的 clarification P7 已規劃在 `listTasks` 與名單的讀取上明寫 `refetchOnWindowFocus: false`、`refetchOnReconnect: false`，與本單 D1「讀取不另寫 `false`」不一致。本單合併後，主 session 在 #730 留言，請它改成沿用新預設、不逐處明寫（clarification P4）。
- Hard Rule 5、6：不涉及。只動系統管理兩頁的讀取時機、Esc 與測試，以及全站讀取的預設，不碰任務類型；兩頁只有系統管理員到得了，讀到的資料不含標準答案或測試集標記。

## 引用的需求來源

- PRD §權限矩陣「06 使用者管理」「06 角色設定」「07 共用介面」三列；§模組依賴 第 1 列（角色變更從下一次操作起生效）。權限上限不變。
- 規格 07-02 §權限或資料失效 第 1–5 條（主要依據第 4 條）、§切換頁籤與狀態還原 第 3 條、§業務流程「切換頁籤」主流程第 3 步與 A1、E1、§不支援的事 第 4 條、§驗收標準 07-02-S28、S29、§已確認決議 Q12、Q18。
- 規格 06-01 §存取與分頁切換 條列後第 1 點、§異動紀錄 第 1–3 條、§卡控機制 第 3 條、§邊界情況「異動紀錄」最後一條、§驗收標準 06-01-S06、S07、S91、§已確認決議 Q21。
- 規格 06-02 §怎麼進來、誰進得來 第 5、7、9 條、§查看操作紀錄 › 操作紀錄抽屜 第 7–9、11 條、§儲存成功與失敗的回饋 第 3、5 條、§邊界情況「操作紀錄」最後一條、§驗收標準 06-02-S63、S77、§已確認決議 Q11、Q39。
- 規格 01-05 §每一次操作都用最新的身分判定 第 1、2 條、§業務流程「安全事件撤銷」「時間到了自然結束」。
- 規格 07-04 §不在本頁範圍 第 2 條：issue 與規格說的「錯誤通知」是頁面內的操作回饋提示，不是側欄的通知；本檔敘述稱「錯誤提示」，Scenario 名稱照規格原文。
- Issue #1012 本文 §問題描述、§重現步驟、§預期結果 vs 實際結果、§併入、§工作項（每一項；其中「用 spec-writing 把 Esc 規則寫回規格 06-01、06-02」已由 #1021 完成）；留言「Esc 的決定更正（2026-12-10）」，取代留言「Ready gate 對照（2026-12-10）」裡的「先關通知、再關抽屜」。PR #1021。
- 主規格：`workspace-tabs`、`frontend-api-client`、`user-management`、`role-settings`、`app-shell-sidebar`、`dev-health-page`、`account-login`、`self-registration`；前例 `account-profile`「個人設定頁只在進入、切回與被擋下後的重查時讀取」、`dashboard`「只有還沒有任務角色的平台成員才讀卡 A 的兩格」。
- 已歸檔 change：`2026-12-10-admin-review-refactors` clarification D1、D2、D7（本單的來由）；`2026-11-29-workspace-tabs` design.md「已載入過的頁籤先顯示上次的內容、同時重新檢查」那一段；`2026-11-20-frontend-skeleton` design.md D6。
- 設計參考：`design/system/components/toast.md`、`design/system/components/sheet.md` §鍵盤與焦點；`design/system/ux-conventions.md` UXC-07。
- 上游產出：system-analysis（674dbe27）、system-design（f61f501e）、ui-design（ed5cad25）、api-contract（63c7e6fc）；clarification（7553cb34）D1–D7、P2、P4。

## 待決問題

無。原列三題由主 session 依維護者授權，於 2026-12-10 在 clarification 裁定，本檔已照裁定回修：

| #   | 問題                                                                                     | 決議                                                                                                           | 對本 proposal 的影響                                                                                                                                       | 來源                                                                                   |
| :-- | :--------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------- |
| 1   | 回焦與恢復連線不重讀，要改全站讀取的預設（方案 A），還是只在三處讀取各自設定（方案 B）？ | 已決（D1）：方案 A。`createQueryClient()` 預設兩個 `false`；三個目標讀取不另寫 `false`，既有已明寫的保留       | `frontend-api-client`、`workspace-tabs` 出 delta；改 `query-client.ts` 與 `query-client.test.ts`，同步 `frontend-routes.mdx`；本單不與其他產品單同一波平行 | system-analysis 待決 4；system-design §待決問題 4 的提案、技術待決 1；ui-design 待決 2 |
| 2   | 方案 A 下，開發用健康檢查頁 `/dev/health` 的讀取要不要明寫打開回焦與恢復連線重讀？       | 已決（D2）：明寫打開，保留原行為                                                                               | 多改 `health-status-panel.tsx`；`dev-health-page` 不出 delta；`frontend-api-client` 的新條文把它列為唯一的例外（封閉清單）                                 | system-design 技術待決 2                                                               |
| 3   | 方案 A 下，登入前頁面的行為改變要不要接受？                                              | 已決（D3）：接受。登入頁設定讀取失敗後不再自動補讀；註冊頁不再填到一半被換成說明卡；頭像下載失敗後不再自動重試 | 程式不另外處理；`account-login`、`self-registration`、`account-profile` 的條文不動；PR 說明列出這三項連帶改變                                              | system-design §登入與註冊頁、技術待決 3；system-analysis 待決 4 的影響欄               |

上游待決的狀態：

| 上游待決                                                                    | 狀態                                                                                                                                           |
| :-------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| system-analysis 待決 1、2、3、5；system-design 技術待決 5；ui-design 待決 1 | 已決或已解決：Esc 直接關抽屜、不分先後、四個對話框不動、#1021 寫回 06-01、06-02；system-analysis 已在 674dbe27 依更正後的決定回修              |
| system-analysis 待決 4；system-design 技術待決 1；ui-design 待決 2          | 已決（D1）：方案 A                                                                                                                             |
| system-design 技術待決 2、3                                                 | 已決（D2、D3）                                                                                                                                 |
| system-design 技術待決 4                                                    | 已由 issue §工作項「修正兩個沒有真的驗到『回焦不重讀』的既有測試」併入本單                                                                     |
| system-design 技術待決 6                                                    | 本檔 §Capabilities 採用；Esc 的 Scenario 名稱定為 06-01-S91、06-02-S77 的名稱；另加 `workspace-tabs` 一項（system-analysis §需求矛盾 第 6 點） |
| system-design 技術待決 7                                                    | 已決（D5）：兩頁的 Esc 測試都斷言錯誤提示仍留在頁面上                                                                                          |
| system-design 技術待決 8；ui-design 待決 3                                  | 已決（D4）：離線時暫停的讀取恢復連線後接續送出，不算重讀，網路模式不改                                                                         |
| system-design 技術待決 9                                                    | 不需決定                                                                                                                                       |
| ui-design 待決 4                                                            | 已解決：api-contract（63c7e6fc）寫明本次無 API 變更                                                                                            |

本檔先前交給 clarification 的兩個明確問題（ui-design §觀察與幾處過時的狀態說明），已由 clarification P5、P6 派回 ui-ux、sd 回修。
