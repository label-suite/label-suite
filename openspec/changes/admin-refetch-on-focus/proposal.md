# Proposal

## Why

規格 07-02 §權限或資料失效 第 4 條與 Q12 規定系統不主動推播權限變更、狀態只在下一次切回頁籤時重新檢查，主規格 `workspace-tabs` 也寫明 MUST NOT 在視窗重新取得焦點時重新檢查。使用者管理的帳號列表、異動紀錄面板與角色設定的操作紀錄抽屜卻沿用讀取函式庫的預設，瀏覽器視窗重新取得焦點或網路恢復連線就重讀；被降級的系統管理員沒有切換頁籤，只要切回瀏覽器視窗就被帶離頁面（issue #1012 §問題描述）。這三處會漏掉，是因為工作頁籤當初的實作規則只要求「會畫攔阻畫面的讀取」自己關掉回焦重讀，範圍比規格窄（system-analysis §需求矛盾 第 4 點）；#730 任務列表等之後的登入後頁面也會遇到同一個缺口。

同一張單另外併入兩件事：維護者 2026-12-10 裁定的稽核抽屜 Esc 規則（規格 06-01 Q21、06-02 Q39，#1021 已寫回），以及兩支沒有真的驗到「回焦不重讀」的既有測試（issue §工作項 第 6 項）。

## What Changes

只改前端。版面、文案與控制項不變（ui-design.md）；API、資料模型、錯誤碼與端點授權不變（api-contract.md）。回焦的做法照 sd 建議的方案 A 寫，方案 A 或 B 由 clarification 定案（[§待決問題](#待決問題) 第 1 題）。

- **回焦與恢復連線不重讀**：`frontend/src/app/query-client.ts` 的 `createQueryClient()` 把查詢的預設改成視窗重新取得焦點、網路恢復連線時都不重讀；`retry` 照舊關掉，頁面重新掛載（進入頁面、切回頁籤）時的重讀不動。issue §工作項 第 1–3 項由這個預設做到，`use-user-list.ts`、`audit-log-sheet.tsx` 與 `role-audit-log-sheet.tsx` 的讀取不必為此改（system-design §issue 工作項的對應）。
  - 其他讀取時機照舊：進入頁面、切回頁籤、使用者自己的操作（搜尋、篩選、換頁、切換每頁筆數、按「重試」、開啟面板或抽屜、捲到底載入下一批、送出異動），以及寫入成功後的失效（system-analysis §範圍 第 2 點）。
  - 被降級、停用或改 Email 的系統管理員切回瀏覽器視窗時，不再被帶離頁面；畫面上已顯示的內容留著，到下一次操作或切回這個頁籤才被擋下，擋下之後的去處不變（規格 06-01 §卡控機制 第 3 條；06-02 §怎麼進來、誰進得來 第 5、9 條）。
  - 讀取失敗之後，回焦或恢復連線都不會讓畫面自己重讀，畫面停在錯誤說明與「重試」。離線時使用者自己發起的讀取，恢復連線後接續送出，不算重讀（system-design 技術待決 8）。
  - 已明寫關掉回焦或恢復連線重讀的讀取（權限矩陣、個人設定、儀表板卡 A、登入狀態、頁籤夾具）保留原寫法。方案 A 的連帶改變是 system-design §讀取盤點 第 4–8 列，其中 `/dev/health` 與登入前頁面待 clarification（待決 2、3）。
- **Esc**：角色設定的操作紀錄抽屜被錯誤提示蓋住時按 Esc，抽屜關閉，錯誤提示留在頁面上，正在編輯的內容不受影響（規格 06-02 Q39、06-02-S77）。
  - 不論提示與抽屜誰先出現、提示是哪一種，結果都相同（system-analysis §待決問題 第 2 題）。
  - 只改 `frontend/src/features/admin/role-settings/role-audit-log-sheet.tsx`，寫法與使用者管理的異動紀錄面板相同。
  - 使用者管理的異動紀錄面板現況已符合 06-01-S91，不改行為，只在它的 Esc 測試補上「錯誤提示仍在頁面上」的斷言。
  - 使用者管理的四個對話框、`frontend/src/components/ui/toast.tsx`、`frontend/src/components/ui/sheet.tsx` 與 `design/system/components/toast.md` 都不動。
- **兩支既有測試**：`frontend/src/app/app-shell-layout.test.tsx:260` 與 `e2e/app-shell/workspace-tabs.spec.ts:741` 在 `document` 上派發不冒泡的 `visibilitychange`，讀取機制收不到。改成讓 `window` 收得到（system-design 技術待決 4），真的驗到主規格 `app-shell-sidebar`「視窗重新取得焦點 MUST NOT 讓側欄改變」與 `workspace-tabs` Scenario「視窗回焦時不重新檢查」。被測的讀取本來就不回焦重讀，修正後照樣通過；「先失敗」要另外證明修正後的測試抓得到回焦重讀，證明方式寫在 tasks（system-analysis §範圍 第 4 點）。
- **測試先行**：每一項都有先在修正前的程式上失敗、修正後通過的測試（issue §工作項 第 7 項；system-design §失敗測試先行計畫）。
- 沒有 **BREAKING** 變更。

不在本次範圍（system-analysis §範圍「這次不包含」）：被擋下之後的去處；沒有錯誤提示時的 Esc（照原型直接關）；錯誤提示本身的位置、秒數、單一實例、不能用 Esc 關，以及鍵盤碰不到關閉鈕的既有缺口（`design/system/design-gaps.md` G-08）；讀取的網路模式；後端、`docs/specs/`、PRD、`design/prototype/` 與 `design/system/`。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

依方案 A 列出。標「方案 A」的兩項，選方案 B 時不出 delta。

- `frontend-api-client`（方案 A）：新增一條與「伺服器資料快取不自動重試」並列的 Requirement：伺服器資料快取的預設不在瀏覽器視窗重新取得焦點或網路恢復連線時重讀；頁面重新掛載、使用者自己的操作與寫入成功後的失效照常讀取；例外只限 clarification 定案的讀取（待決 2、3）。來源：規格 07-02 §權限或資料失效 第 4 條、Q12；system-design §待決問題 4 的提案（登入前頁面也用同一個預設，見待決 3）。
- `workspace-tabs`（方案 A）：修改 Requirement「切回時權限或資料失效顯示攔阻畫面且不自動關閉」，把網路恢復連線與視窗重新取得焦點並列為 MUST NOT 重新檢查的時機，新增恢復連線的 Scenario；既有 Scenario「視窗回焦時不重新檢查」文字不變。來源：規格 07-02 §權限或資料失效 第 4 條「狀態只在下一次切回時重新檢查」、§不支援的事 第 4 條、Q12、07-02-S29；system-analysis §需求矛盾 第 6 點。頁籤夾具現在恢復連線會重讀（system-design §讀取盤點 第 8 列），只有方案 A 會讓它符合，所以這條只在方案 A 成立。
- `user-management`：
  - 新增 Requirement：帳號列表與異動紀錄面板不在視窗重新取得焦點或網路恢復連線時重讀；被降級的系統管理員回焦時不被帶離頁面，到下一次操作或切回頁籤才被擋下；讀取失敗後恢復連線，畫面停在錯誤說明與「重試」。來源：規格 07-02 §權限或資料失效 第 4 條、Q12；06-01 §存取與分頁切換 條列後第 1 點、§卡控機制 第 3 條。
  - 新增 Requirement：異動紀錄面板開著、錯誤提示蓋在面板上時按 Esc，面板關閉、錯誤提示留在頁面上；Scenario 沿用 06-01-S91「錯誤通知蓋在異動紀錄面板上時按 Esc」。來源：06-01 §邊界情況「異動紀錄」最後一條、Q21。行為現況已是如此，這條讓 capability 寫明，並由測試守住。
- `role-settings`：
  - 新增 Requirement：操作紀錄抽屜不在視窗重新取得焦點或網路恢復連線時重讀，已載入的每一批都不重讀；讀取失敗後恢復連線，抽屜停在錯誤說明與「重試」。來源：規格 07-02 §權限或資料失效 第 4 條、Q12；06-02 §怎麼進來、誰進得來 第 5 條、§查看操作紀錄 › 操作紀錄抽屜 第 7–9、11 條。
  - 新增 Requirement：操作紀錄抽屜開著、錯誤提示蓋在抽屜上時按 Esc，抽屜關閉、錯誤提示留在頁面上，正在編輯的內容不受影響；Scenario 沿用 06-02-S77「錯誤通知蓋在操作紀錄抽屜上時按 Esc」。來源：06-02 §邊界情況「操作紀錄」最後一條、Q39。

視 clarification 而定：

- `dev-health-page`：只有待決 2 選「跟著新預設」時才修改 Requirement「等待回應時顯示載入中」，把背景更新的例子「切回分頁」改成「重新進入頁面」；照 sd 的建議明寫打開時不出 delta。

不出 delta 的相關 capability：

- `app-shell-sidebar`：Requirement「導覽項依系統角色顯示」已寫「視窗重新取得焦點 MUST NOT 讓側欄改變」，本次只修驗它的測試。
- `account-login`、`self-registration`、`account-profile`：方案 A 會拿掉登入頁設定與已儲存頭像讀取失敗後的自動補讀，這幾個 capability 都沒寫讀取失敗後何時再讀，條文不動（system-design §登入與註冊頁、§讀取盤點 第 5、6 列）。`account-profile`「個人設定頁只在進入、切回與被擋下後的重查時讀取」與 `dashboard`「只有還沒有任務角色的平台成員才讀卡 A 的兩格」也不變。
- 權限矩陣既有的「不回焦重讀」不寫進 `role-settings`（system-analysis §與既有 capability 的關係 交 planner 決定）：它已明寫關掉、行為不變，也不在 issue 的工作項裡；補 Scenario 只會多一支修正前也通過的測試。方案 A 下它由 `frontend-api-client` 的新條文涵蓋。

## Impact

- 程式（方案 A）：`frontend/src/app/query-client.ts`（兩個新預設與檔頭註解）、`frontend/src/features/admin/role-settings/role-audit-log-sheet.tsx`（Esc）；待決 2 採 sd 的建議時，另改 `frontend/src/features/system-health/health-status-panel.tsx`。方案 B 改的則是 `frontend/src/features/admin/user-management/use-user-list.ts`、`frontend/src/features/admin/audit-log/audit-log-sheet.tsx` 與 `role-audit-log-sheet.tsx` 三處讀取。
- 測試：`frontend/src/app/query-client.test.ts`（第 119 行的等值斷言改成新的整組預設，另加回焦、恢復連線與重新掛載三種）、`frontend/src/features/admin/user-management/user-list.test.tsx`、`frontend/src/features/admin/audit-log/audit-log-sheet.test.tsx`、`frontend/src/features/admin/role-settings/role-audit-log-sheet.test.tsx`，以及上述兩支既有測試；各支的操作與斷言見 system-design §失敗測試先行計畫。`workspace-tabs` 恢復連線的 Scenario 另需一支測試，那份計畫沒有列，由 design 與 tasks 補上。
- 共用層與派工：方案 A 動到 `frontend/src/app/`，依 AGENTS.md「Project Board and Dispatch」的 Dispatch，本單不與其他產品單同一波平行。`frontend/src/app/app-shell-layout.test.tsx` 不論方案都要改，測試檔算不算動到共用層由主 session 判斷（system-analysis §跨模組依賴）。
- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx` 兩個頁面元件列、兩條路由的規格欄與決策紀錄，已由 ui-ux 在 ed5cad25 改好；方案 A 另需改 §前端骨架 › 單一 HTTP 邊界「`createQueryClient()` 把查詢與寫入的 `retry` 都關掉」那一句，由改 `query-client.ts` 的 [@frontend-developer] task 同步。`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 不動。
- API 與後端：無。`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 與 `frontend/src/api/generated/` 不需重新產生。
- 使用者看得到的差異：system-analysis §修正後使用者看得到的差異 第 1–4 點。其中第 2 點：其他系統管理員新增或修改的帳號與紀錄，要等切回頁籤或自己操作才出現在畫面上。
- 驗收：acceptance 的規格頁覆蓋表要列 06-01-S91、06-02-S77；兩個真實的系統管理頁替 07-02 §權限或資料失效 第 4 條補上證據。06-01-S06、S07 的觸發是改篩選與停用帳號，修正後照樣成立；07-02-S26～S29、S80 不在 `scenario-ledger.json` 的移交清單裡（system-analysis §會影響或被依賴的部分）。
- 下游：方案 A 下，之後的登入後頁面（例：#730 任務列表）直接沿用新預設，不必逐處關掉。
- Hard Rule 5、6：不涉及。只動系統管理兩頁的讀取時機、Esc 與測試，不碰任務類型；兩頁只有系統管理員到得了，讀到的資料不含標準答案或測試集標記。

## 引用的需求來源

- PRD §權限矩陣「06 使用者管理」「06 角色設定」「07 共用介面」三列；§模組依賴 第 1 列（角色變更從下一次操作起生效）。權限上限不變。
- 規格 07-02 §權限或資料失效 第 1–5 條（主要依據第 4 條）、§切換頁籤與狀態還原 第 3 條、§業務流程「切換頁籤」主流程第 3 步與 A1、E1、§不支援的事 第 4 條、§驗收標準 07-02-S28、S29、§已確認決議 Q12、Q18。
- 規格 06-01 §存取與分頁切換 條列後第 1 點、§異動紀錄 第 1–3 條、§卡控機制 第 3 條、§邊界情況「異動紀錄」最後一條、§驗收標準 06-01-S06、S07、S91、§已確認決議 Q21。
- 規格 06-02 §怎麼進來、誰進得來 第 5、7、9 條、§查看操作紀錄 › 操作紀錄抽屜 第 7–9、11 條、§儲存成功與失敗的回饋 第 3、5 條、§邊界情況「操作紀錄」最後一條、§驗收標準 06-02-S63、S77、§已確認決議 Q11、Q39。
- 規格 01-05 §每一次操作都用最新的身分判定 第 1、2 條、§業務流程「安全事件撤銷」「時間到了自然結束」。
- 規格 07-04 §不在本頁範圍 第 2 條：issue 與規格說的「錯誤通知」是頁面內的操作回饋提示，不是側欄的通知；本檔敘述稱「錯誤提示」，Scenario 名稱照規格原文。
- Issue #1012 本文 §問題描述、§重現步驟、§預期結果 vs 實際結果、§併入、§工作項 第 1–7 項；留言「Esc 的決定更正（2026-12-10）」，取代留言「Ready gate 對照（2026-12-10）」裡的「先關通知、再關抽屜」。PR #1021。
- 主規格：`workspace-tabs`、`frontend-api-client`、`user-management`、`role-settings`、`app-shell-sidebar`、`dev-health-page`、`account-login`、`self-registration`；前例 `account-profile`「個人設定頁只在進入、切回與被擋下後的重查時讀取」、`dashboard`「只有還沒有任務角色的平台成員才讀卡 A 的兩格」。
- 已歸檔 change：`2026-12-10-admin-review-refactors` clarification D1、D2、D7（本單的來由）；`2026-11-29-workspace-tabs` design.md「已載入過的頁籤先顯示上次的內容、同時重新檢查」那一段；`2026-11-20-frontend-skeleton` design.md D6。
- 設計參考：`design/system/components/toast.md`、`design/system/components/sheet.md` §鍵盤與焦點；`design/system/ux-conventions.md` UXC-07。
- 上游產出：system-analysis（674dbe27）、system-design（f61f501e）、ui-design（ed5cad25）、api-contract（63c7e6fc）。

## 待決問題

以下三題由主 session 在 clarification 定案；本檔照 sd 的建議寫，沒有先定案。

| #   | 問題                                                                                     | sd 的建議                                                                                                                                                                                                                                                                                                                                                                                                     | 對本 proposal 的影響                                                                                                                                                                                                                                                                                                                                                                                         | 來源                                                                                   |
| :-- | :--------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------- |
| 1   | 回焦與恢復連線不重讀，要改全站讀取的預設（方案 A），還是只在三處讀取各自設定（方案 B）？ | 方案 A。理由：規則本來就適用於每一個頁籤（07-02 §權限或資料失效 第 4 條、Q12）；它堵住「新頁面忘了關」這個漏掉的機制，方案 B 修好三處，下一個新頁面仍會漏，也沒有檢查會發現；連帶改變只有 system-design §讀取盤點 第 4–8 列（健康檢查頁、登入頁設定、已儲存的頭像、登入狀態、頁籤夾具），其中已儲存的頭像下載失敗後不再自動再試；代價是 `query-client.test.ts` 一條等值斷言要改，以及這一波不與其他產品單平行 | 選 B：`frontend-api-client`、`workspace-tabs` 不出 delta（頁籤夾具恢復連線仍會重讀）；改 `use-user-list.ts`、`audit-log-sheet.tsx`、`role-audit-log-sheet.tsx` 三處讀取，`query-client.ts`、`query-client.test.ts` 與 `frontend-routes.mdx` §前端骨架 › 單一 HTTP 邊界 不動；待決 2、3 不必回答；可與模組、功能目錄不重疊的產品單同一波（`app-shell-layout.test.tsx` 是否算動到共用層，仍由主 session 判斷） | system-analysis 待決 4；system-design §待決問題 4 的提案、技術待決 1；ui-design 待決 2 |
| 2   | 方案 A 下，開發用健康檢查頁 `/dev/health` 的讀取要不要明寫打開回焦與恢復連線重讀？       | 明寫打開，保留原行為。理由：它是開發頁，不在登入後外殼與規格 07-02 的範圍內；主規格 `dev-health-page`「等待回應時顯示載入中」舉的背景更新例子就是「切回分頁」，保留就不必改那份規格                                                                                                                                                                                                                           | 明寫打開：多改 `frontend/src/features/system-health/health-status-panel.tsx`，`dev-health-page` 不出 delta，`frontend-api-client` 的新條文要容許明確宣告的例外。跟著新預設（零例外）：`dev-health-page` 的 Requirement「等待回應時顯示載入中」要修改，例子改成「例如重新進入頁面」                                                                                                                           | system-design 技術待決 2                                                               |
| 3   | 方案 A 下，登入前頁面的行為改變要不要接受？                                              | 接受。登入頁：開頁時登入頁設定讀取失敗之後，Google 按鈕、「或」分隔線與「前往註冊」不再因回焦或恢復連線自己出現，要重新進入或重新整理；Email 與密碼登入不受影響；主規格 `account-login` 沒寫讀取失敗後何時再讀。註冊頁：表單不再在使用者填到一半時被換成「目前不開放自行註冊」說明卡，更貼近 `self-registration`「由送出的結果決定後續」                                                                      | 接受：程式不另外處理。不接受：要保留自動補讀的頁面（登入頁、註冊頁各自決定），照 system-design §給使用者的介面說明 的例外寫法明寫打開。兩種答案都不改 `account-login`、`self-registration` 的條文                                                                                                                                                                                                            | system-design §登入與註冊頁、技術待決 3；system-analysis 待決 4 的影響欄               |

上游待決的狀態：

| 上游待決                                                                    | 狀態                                                                                                                                           |
| :-------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| system-analysis 待決 1、2、3、5；system-design 技術待決 5；ui-design 待決 1 | 已決或已解決：Esc 直接關抽屜、不分先後、四個對話框不動、#1021 寫回 06-01、06-02；system-analysis 已在 674dbe27 依更正後的決定回修              |
| system-analysis 待決 4；system-design 技術待決 1；ui-design 待決 2          | 本檔待決 1                                                                                                                                     |
| system-design 技術待決 2、3                                                 | 本檔待決 2、3                                                                                                                                  |
| system-design 技術待決 4                                                    | 已由 issue §工作項 第 6 項併入本單，不論方案 A 或 B                                                                                            |
| system-design 技術待決 6                                                    | 本檔 §Capabilities 採用；Esc 的 Scenario 名稱定為 06-01-S91、06-02-S77 的名稱；另加 `workspace-tabs` 一項（system-analysis §需求矛盾 第 6 點） |
| system-design 技術待決 7                                                    | 採用，而且不是可選：06-01-S91 的 Then 要求錯誤通知仍留在頁面上，使用者管理的 Esc 測試要補這個斷言                                              |
| system-design 技術待決 8；ui-design 待決 3                                  | sd 已確認，不需維護者決定：離線時暫停的讀取恢復連線後接續送出，不算重讀，網路模式不改                                                          |
| system-design 技術待決 9                                                    | 不需決定                                                                                                                                       |
| ui-design 待決 4                                                            | 已解決：api-contract（63c7e6fc）寫明本次無 API 變更                                                                                            |

明確問題（P，交 clarification 派回原撰寫角色，不需維護者決定）：

1. ui-design §觀察（不在本次範圍）仍寫兩支既有測試「只回報，不在本單修」，與 issue §工作項 第 6 項（2026-12-10 併入）、system-analysis §範圍 第 4 點不一致；本檔照 issue 寫。交 ui-ux 回修。
2. 幾處狀態說明寫在上游回修之前，已過時，不影響行為：ui-design 開頭「`system-analysis.md` 寫在這個更正之前」那段、§待決問題 第 1、4 列與 §資料來源 表下第一點（說 system-analysis 尚未回修、api-contract 尚未產出）；system-design 技術待決 4、5 的狀態欄，以及 §關鍵情境 Esc 情境標題的「暫名」。交 ui-ux、sd 順手更新。
