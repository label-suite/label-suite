# Design

## Context

動機見 proposal.md §Why；要的行為見本 change 的四份 spec delta。這裡只寫怎麼做，以及 system-design 沒有寫到的實作決策。

- **現況**：`frontend/src/app/query-client.ts` 的 `createQueryClient()` 只關掉 `retry`，其餘沿用 TanStack Query 的預設（已歸檔 `frontend-skeleton` design D6）。三個目標讀取全用預設；讀取函式庫的回焦與恢復連線只聽 `window` 上的事件（system-design §設計依據 最後一列、§讀取盤點）。`RoleAuditLogSheet` 少了 `AuditLogSheet` 那段「錯誤提示蓋著也照樣關」的 `onKeyDown`（system-design §Esc：錯誤提示蓋在操作紀錄抽屜上 › 現況的成因）。
- **已定案的限制**：clarification D1 方案 A、clarification D2 `/dev/health` 明寫打開、clarification D3 接受連帶改變、clarification D4 網路模式不改、clarification D5 兩頁的 Esc 測試都斷言錯誤提示仍在、clarification D6 權限矩陣不另出 delta、clarification D7「提示不分種類」是設計推論。本檔寫「Dn」指本檔自己的決策，寫「clarification Dn」指 clarification 的裁定。
- **規則**：[T2](../../../docs/development/rules/testing-agent-rules.mdx#t2-tdd-與紅燈的原因) 先寫會紅的測試、測試與實作同一個 task；[T1](../../../docs/development/rules/testing-agent-rules.mdx#t1-三層的範圍位置指令與生命週期) 的測試位置；`openspec/config.yaml` 的常駐文件寫法約束。
- **範圍邊界**：只動前端。沒有後端、資料模型、端點、錯誤碼與授權的異動（api-contract.md），不需重新匯出 `openapi.json`。

## Goals / Non-Goals

**Goals:**

- 「回焦與恢復連線不重讀」只寫在一個地方（全站預設），由測試鎖住；要例外的讀取先以 delta 加進 `frontend-api-client` 那一條的例外清單，再在自己的讀取明寫打開（D3）。
- 每一項行為改變都有一支在改動前的程式上失敗的測試；兩支沒有真的驗到回焦的舊測試，另外證明修好之後抓得到回焦重讀。
- 角色設定的 Esc 與使用者管理一致，不動共用原語。

**Non-Goals:**

- 不改 `refetchOnMount`、`staleTime`、`gcTime`、`networkMode` 與 `retry` 的預設。
- 不刪既有已明寫的 `false`（權限矩陣、個人設定、儀表板卡 A、登入狀態、頁籤夾具）。
- 不抽共用的 Esc 處理，不改 `components/ui/sheet.tsx`、`components/ui/toast.tsx`。
- Esc 不寫 e2e：那是單一頁內的鍵盤互動，依 T1 屬前端 integration（Vitest 加 RTL 加 MSW）。
- 不處理 `design/system/pages/admin-user-management.md`、`admin-role-settings.md`「入口」節的舊描述（clarification §交給後續產出 › 不在本單處理）。

## Decisions

### D1 回焦與恢復連線不重讀寫成全站預設

`createQueryClient()` 的 `queries` 預設加上 `refetchOnWindowFocus: false`、`refetchOnReconnect: false`，`retry: false` 照舊，`refetchOnMount`、`staleTime`、`gcTime` 不設。檔頭註解的「其他維持函式庫預設」改寫成整組規則：失敗不自動重試、回焦與恢復連線不重讀、頁面重新掛載照常重讀，例外以 `frontend-api-client` 那一條的例外清單為準，在自己的 hook 明寫並寫出理由（D3）。對應 system-design §分層與類別 的 `createQueryClient`、§待決問題 4 的提案；clarification D1。

替代方案：

- **方案 B（三處各自設定）**：之後的頁面仍要各自記得關，沒有任何檢查會發現漏掉（system-design §兩種做法 的「漏掉的風險」列）。不採用。
- **把 `staleTime` 預設成無限，或關掉 `refetchOnMount`**：兩者都會讓切回頁籤時不再重新檢查，違反規格 07-02 §切換頁籤與狀態還原 第 3 條；那是修正後這三處唯一會自動發生的重新檢查（system-design §讀取盤點 表下「兩個方案都不影響的讀取時機」第 1 點）。不採用。
- **把 `networkMode` 改成 `always`**：離線時的讀取會直接失敗，改變每一頁的離線行為（clarification D4、system-design 技術待決 8）。不採用。

### D2 三個目標讀取不另寫 `false`，已明寫的保留

`use-user-list.ts`、`audit-log-sheet.tsx`、`role-audit-log-sheet.tsx` 的讀取不加任何選項；權限矩陣、個人設定、儀表板卡 A、登入狀態與頁籤夾具已明寫的設定保留。理由見 system-design §既有已個別關掉的讀取：兩處都寫就有兩個真相；刪掉既有的會擴散改動，而且 `fixture-store.test.tsx` 驗的正是夾具明寫的設定。

### D3 `/dev/health` 是唯一明寫打開的讀取

`frontend/src/features/system-health/health-status-panel.tsx` 的 `useGetHealth()` 傳入 `query` 選項 `refetchOnWindowFocus: true`、`refetchOnReconnect: true`，旁邊一行英文註解寫出理由（開發頁不在規格 07-02 範圍內，主規格 `dev-health-page` 以切回分頁為背景更新的例子）。對應 system-design §分層與類別 的 `HealthStatusPanel`；clarification D2。由 `health-status-panel.test.tsx` 的守門測試鎖住：只改預設、漏了這兩個 `true` 時它會失敗。替代方案「零例外、改 `dev-health-page` 的條文」由 clarification D2 否決。

`frontend-api-client` 那一條把例外寫成封閉清單，目前只有這一個。新增例外須以 delta 修改 `frontend-api-client` 這一條的例外清單，不能只在 hook 明寫 `true`；proposal 與檔頭註解照這個說法寫。

### D4 Esc 寫在 `RoleAuditLogSheet` 自己

`RoleAuditLogSheet` 的 `SheetContent` 加 `onKeyDown`：`event.key === "Escape"` 時呼叫 `onClose`；同時加 `onEscapeKeyDown` 呼叫 `event.preventDefault()`，關掉 Radix 自己的 Esc 關閉，讓 `onKeyDown` 成為按鍵關閉的唯一路徑，同一次 Esc 只呼叫一次 `onClose`，不論有沒有提示、誰先出現。`features/admin/audit-log/audit-log-sheet.tsx` 原本是 Radix 與 `onKeyDown` 各關一次，一併改成同一寫法。理由：Radix 只讓最上層在 `document` 的擷取階段處理 Esc；抽屜是最上層時它先 `preventDefault`、再以 `onOpenChange(false)` 關掉抽屜，同一個事件接著冒泡到 `onKeyDown`；提示是最上層時，提示自己的 `onEscapeKeyDown` 也會 `preventDefault`。兩種情況到了 `onKeyDown` 時 `event.defaultPrevented` 都是 true，分不出 Radix 有沒有關過。焦點由 Radix 的焦點陷阱留在抽屜內，所以 `onKeyDown` 一定收得到 Esc。兩種先後順序與提示種類的分析見 system-design §Esc：錯誤提示蓋在操作紀錄抽屜上 › 改法；「提示不分種類」是設計推論（clarification D7），所以只寫進 design，不寫進 spec。

替代方案：

- **放進 `components/ui/sheet.tsx`**：會改變每一個抽屜，超出維護者「改角色設定那邊」的裁定（ui-design §元件樹 的放置理由）。不採用。
- **改 `components/ui/toast.tsx` 讓提示吃 Esc**：違反 `design/system/components/toast.md` §鍵盤與焦點，維護者明示不改。不採用。
- **在 `onKeyDown` 以 `event.defaultPrevented` 判斷 Radix 是否已關閉**：抽屜是最上層與提示是最上層兩種情況都是 true，分不出來。不採用。
- **抽共用 helper**：每個抽屜只有兩個事件處理，多一層間接（[R4](../../../docs/development/rules/agent-rules.mdx#r4-不過度抽象)、[F5](../../../docs/development/rules/frontend-agent-rules.mdx#f5-重用與不過度抽象)）。不採用。

### D5 先寫全部紅燈，再改那一行預設

一行預設同時做到四個工作項（全站預設、使用者列表、操作紀錄抽屜、異動紀錄抽屜），所以這四項的紅燈測試都寫在改 `query-client.ts` 的同一個 task 裡、在改那一行之前（T2）。紅燈的原因要確認是「預設還會重讀」：請求數多了、錯誤說明被換掉，或攔阻畫面消失；不是 import、替身或事件派送寫錯。`/dev/health` 的守門測試在改預設之前是綠的，改預設之後變紅，補上 `/dev/health` 明寫的兩個 `true`（D3）之後回綠，這就是它的紅燈。

替代方案「每頁一個 task、靠暫時還原預設來證明先失敗」：那是先寫實作再補測試，T2 禁止。不採用。

### D6 事件的派送與請求的計數

照 system-design §失敗測試先行計畫 «事件的派送方式»：回焦對 `window` 派送 `visibilitychange`；恢復連線對 `window` 依序派送 `offline`、`online`，Vitest 測試檔在 `afterEach` 呼叫 `onlineManager.setOnline(true)`；派送後先等一個巨集任務（60 毫秒）再比對 MSW `request:start` 的計數。e2e 以 `page.evaluate` 對 `window` 派送同樣的事件。

### D7 Scenario 與測試的對應

| Spec delta                          | Scenario                                        | 測試檔                                                                    | 改動前                                            |
| :---------------------------------- | :---------------------------------------------- | :------------------------------------------------------------------------ | :------------------------------------------------ |
| `frontend-api-client`               | 視窗回焦時不重讀                                | `frontend/src/app/query-client.test.ts`（以 `renderHealthQuery` 讀）      | 失敗                                              |
| `frontend-api-client`               | 恢復連線時不重讀                                | 同上                                                                      | 失敗                                              |
| `frontend-api-client`               | 重新掛載時照常重讀                              | 同上（`renderHealthQuery` 改成可傳入同一個 client）                       | 通過（守門）                                      |
| `frontend-api-client`               | 離線時發起的讀取在恢復連線時送出一次            | 同上                                                                      | 通過（守門，鎖住 clarification D4）               |
| `frontend-api-client`               | 開發用健康檢查頁照舊在回焦與恢復連線時重讀      | `frontend/src/features/system-health/health-status-panel.test.tsx`        | 通過；改預設後失敗，補上明寫的 `true`（D3）後通過 |
| `frontend-api-client`（預設值本身） | —                                               | `query-client.test.ts` 第 119 行那一支改成新的整組預設                    | 失敗                                              |
| `workspace-tabs`                    | 恢復連線時不重新檢查                            | `e2e/app-shell/workspace-tabs.spec.ts`                                    | 失敗                                              |
| `user-management`                   | 被降級的系統管理員視窗回焦時不被帶離頁面        | `frontend/src/features/admin/user-management/user-list.test.tsx`          | 失敗                                              |
| `user-management`                   | 恢復連線時不重讀帳號列表                        | 同上                                                                      | 失敗                                              |
| `user-management`                   | 列表讀取失敗後恢復連線停在錯誤與重試            | 同上                                                                      | 失敗                                              |
| `user-management`                   | 異動紀錄面板回焦與恢復連線時不重讀              | `frontend/src/features/admin/audit-log/audit-log-sheet.test.tsx`          | 失敗                                              |
| `user-management`                   | 異動紀錄讀取失敗後恢復連線停在錯誤與重試        | 同上                                                                      | 失敗                                              |
| `user-management`                   | 錯誤通知蓋在異動紀錄面板上時按 Esc（06-01-S91） | 同上，三支（兩支 harness、一支真實頁面）                                  | 通過（現況，守門）                                |
| `role-settings`                     | 操作紀錄抽屜回焦與恢復連線時不重讀              | `frontend/src/features/admin/role-settings/role-audit-log-sheet.test.tsx` | 失敗                                              |
| `role-settings`                     | 操作紀錄讀取失敗後恢復連線停在錯誤與重試        | 同上                                                                      | 失敗                                              |
| `role-settings`                     | 下一批讀取失敗後恢復連線停在錯誤與重試          | 同上                                                                      | 失敗                                              |
| `role-settings`                     | 錯誤通知蓋在操作紀錄抽屜上時按 Esc（06-02-S77） | 同上，三支                                                                | 兩支失敗、一支通過（守門）                        |

各支的操作與斷言照 system-design §失敗測試先行計畫 的同名列；那份計畫沒有的四支，做法如下：

- **`workspace-tabs` 恢復連線**：放在「視窗回焦時不重新檢查」旁邊，開頭呼叫 `test.slow()`，與同檔相鄰的測試一致；沿用同檔的 `blockedWithRestorePending` 與 `expectStillBlockedAfterRestore`。等背景恢復已經發生之後才派送 `offline`、`online`，否則重讀讀到的仍是無權限，改動前也會通過。派送之後以派送當下為錨點，呼叫 `expectStillBlockedAfterRestore(page, Date.now() - RESTORE_SECONDS * 1000)`，讓攔阻畫面在派送後再撐 `HOLD_AFTER_RESTORE_MS`；沿用最初的 `asked` 當錨點時，它已是約 10 秒前，第一次 poll 就回 `held`，重讀還沒換掉畫面就結束，紅燈看不到。放 e2e 而不放 `fixture-store.test.tsx`：夾具任務的恢復連線靠全站預設（`fixture-store.ts` 只明寫關掉回焦），而 `fixture-store.test.tsx` 直接 `new QueryClient()`，看不到這組預設；e2e 跑的是應用本身的 client，也是同一條 Requirement 其他 Scenario 驗的地方。
- **離線時發起的讀取**：先對 `window` 派送 `offline`，再以 `renderHealthQuery` 開始讀，確認沒有請求；派送 `online` 後恰好 1 次請求並讀到結果。
- **06-01-S91 的另一種先後順序**：同檔「the panel under an error toast」的 harness 先畫錯誤提示、再掛上面板，按 Esc。
- **06-01-S91 走真實頁面**：同檔以 `renderUserManagement` 照 ui-design §瀏覽器重現方式 第 4 點製造「提示在面板開著之後才出現」：尚未設定密碼那一列（Rachel Su）的「重發設定密碼信」（`POST /api/v1/users/{userId}/password-setup-mails`）延遲後回 `503 ACCOUNT_SETUP_MAIL_FAILED`；按下後、回應前開另一列的「查看 … 的異動紀錄」，等錯誤提示出現，焦點在面板內按 Esc。斷言 `dialog` 不在、錯誤提示仍在、焦點回到那一列的「查看 … 的異動紀錄」。改動前就通過，是守門測試。

06-01-S91 的三支：harness 兩支證明錯誤提示蓋著時（兩種順序）仍會觸發關閉、錯誤提示仍在（clarification D5）；真實頁面那一支證明面板真的關閉、回到列表、焦點回到那一列，harness 的 `onClose` 是 `vi.fn()`，證明不了這一段。06-02-S77 的真實頁面那兩支以 `renderRoleSettings` 走儲存失敗的流程：儲存的回應延遲後回 `500 INTERNAL_ERROR`，在回應前或回應後開抽屜，斷言抽屜不在、錯誤提示仍在、焦點回到「操作紀錄」、改過的那一格與「有未儲存的變更」橫幅都在。

### D8 兩支舊測試的「先失敗」以暫時改動證明，不提交

照 clarification §交給後續產出 › design。兩支測試各走同一套步驟：

1. 暫時改被測讀取的設定，讓它會在回焦時重讀：頁籤夾具（`frontend/src/pages/dev-tab-fixtures/fixture-store.ts`，`staleTime` 0）把 `refetchOnWindowFocus` 改成 `true`；登入狀態（`frontend/src/features/auth/session-query.ts`，`staleTime` 無限）改成 `'always'`。登入狀態的資料不會過時，`true` 只重讀過時的資料，所以要用 `'always'` 才會真的重讀。
2. 在這個暫時改動下跑修改前的測試：照樣通過，證明它看不到回焦。
3. 把測試改成對 `window` 派送 `visibilitychange`，再跑：失敗，證明它看得到。e2e 那一支同時把派送之後的 `expectStillBlockedAfterRestore(page, asked)` 改成以派送當下為錨點（`Date.now() - RESTORE_SECONDS * 1000`），理由同 D7 的 `workspace-tabs` 恢復連線。
4. 還原暫時改動，再跑：通過。

暫時改動不提交。三次結果（測試名稱與失敗訊息摘要）寫進實作回報，由主 session 放進 PR 說明，acceptance-verifier 記進 acceptance.md。

### D9 Scenario ID 標籤與 ledger

06-01-S91、06-02-S77 的測試名稱以 `[06-01-S91]`、`[06-02-S77]` 開頭，`pnpm check:scenarios` 才比對得到。這兩個 ID 的測試都只在 `frontend/src` 一個測試位置，`scenario-ledger.json` 不加 owner（只有兩個以上的測試位置都帶同一個 ID 才需要，多加會報 `OWNER_NOT_NEEDED`）。其他 Scenario 在規格頁沒有驗收列（clarification §交給後續產出 › specs），測試名稱以 delta 的 Scenario 名稱開頭，不自編 ID。

### D10 常駐文件在改 `query-client.ts` 的同一個 task 同步

`docs/diagrams/architecture/frontend-routes.mdx` 改四處，依 `openspec/config.yaml` 的常駐文件寫法約束（正文只寫現況、不寫 issue 編號與決議代號）：

- §前端骨架 › 單一 HTTP 邊界：「`createQueryClient()` 把查詢與寫入的 `retry` 都關掉」補上查詢也不在視窗重新取得焦點或網路恢復連線時重讀、頁面重新掛載照常重讀，以及唯一明寫打開的是 `/dev/health` 的健康檢查。
- §頁面與功能元件 `DevTabFixturePage` 列：「視窗取得焦點不重查」補上恢復連線。
- §前端骨架 › 登入狀態與守門 的 `useSessionState`、`sessionQueryOptions` 列：「視窗取得焦點不重查」同樣補上恢復連線（system-design §讀取盤點 第 7 列）。
- §決策紀錄 2026-12-10、來源 #1012 那一列：補上前三處異動，以及 §單一 HTTP 邊界、§登入狀態與守門 的連結；「取代了什麼」補上原本只關掉 `retry`。不另加一列。

其餘常駐文件不動（system-design §常駐文件異動、api-contract §常駐文件異動）。ui-ux 已改好的兩個頁面元件列，實作後照程式核對；Esc 的寫法與它們描述的不同時才校正。

## Risks / Trade-offs

- [其他頁面原本靠回焦更新，改預設後悄悄不更新] → system-design §讀取盤點 列出全部查詢 observer，連帶改變只有第 4–8 列；clarification D3 接受的三項寫進 PR 說明；前端全套測試與相關 e2e 都要過。
- [之後的讀取真的需要回焦更新，卻忘了明寫] → 預設寫在 `frontend-api-client` 的 Requirement 與檔頭註解；例外要先以 delta 加進那一條的例外清單，再在 hook 明寫理由（D3）；`query-client.test.ts` 以等值斷言鎖住整組預設。
- [事件派送的對象錯了，測試永遠通過] → 每支新測試都先在改動前的程式上看到紅燈（D5），兩支舊測試另以暫時改動證明（D8）。
- [`onlineManager` 是模組層級的單例，離線狀態漏到下一支測試] → `afterEach` 呼叫 `onlineManager.setOnline(true)`。
- [e2e 依賴 8 秒的背景恢復，時間抓不準] → 沿用同檔既有的兩個 helper 與門檻，不另設等待；派送之後以派送當下為錨點再撐 `HOLD_AFTER_RESTORE_MS`，讓重讀有時間換掉畫面（D7）。
- [Radix 與 `onKeyDown` 都處理 Esc，同一次按鍵呼叫兩次 `onClose`] → 兩個抽屜的 `onEscapeKeyDown` 都取消 Radix 自己的 Esc 關閉，Esc 只經 `onKeyDown` 關一次（D4）；由兩個抽屜各一支「沒有提示時按 Esc」與「提示先出現、再開抽屜」的 harness 測試以 `toHaveBeenCalledTimes(1)` 鎖住。前提是焦點在抽屜內，由 Radix 的焦點陷阱保證。
- [其他系統管理員的新增或修改，要等切回頁籤或自己操作才看得到] → 這正是規格 07-02 Q12 的取捨；寫在 proposal §Impact 的使用者看得到的差異。
- [動到共用層 `frontend/src/app/`] → 本單不與其他產品單同一波平行（AGENTS.md Dispatch）。
- [#730 已規劃逐處明寫兩個 `false`] → 本單合併後由主 session 在 #730 留言，請它沿用預設（clarification P4）；它若先合併，多寫的 `false` 也只是多餘、不會出錯。

## Migration Plan

- 沒有資料、schema 或 API 的異動，沒有 migration；部署就是前端重新建置。
- 回滾：還原本單的合併 commit，讀取預設回到函式庫的預設、角色設定的 Esc 回到原樣；沒有資料要清理，也不必先停機。
- 合併後的後續：主 session 在 #730 留言（clarification P4）；`design/system/pages/` 那兩份「入口」節的舊描述回報維護者（clarification §交給後續產出 › 不在本單處理）。
