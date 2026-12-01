# Clarification

## 檢查範圍

關卡模式：system-analysis、system-design、ui-design、api-contract、proposal。specs、design、tasks 尚未產生，相關檢查項標「後續產物」。

需求依據為規格 01-04（commit `f1e8ef51` 版，含 Q41～Q51、S105～S135）、01-03-S54、01-05 §四種改動讓所有裝置重新登入，以及 #868 上的 Ready gate 與裁定檢查點（2026-12-01）。

## 檢查結論

| 面向             | 結論                                                                                        | 問題數 |
| :--------------- | :------------------------------------------------------------------------------------------ | :----- |
| 規格完整性       | 問題（已修）                                                                                | 2      |
| API Contract     | 通過                                                                                        | 0      |
| 邏輯一致性       | 問題（已修）                                                                                | 3      |
| 可行性           | 通過                                                                                        | 0      |
| 邊界情況         | 通過                                                                                        | 0      |
| 跨功能影響       | 問題（已修）                                                                                | 2      |
| 可測試性         | 通過；S89 部分驗證，見下                                                                    | 0      |
| 規格範圍         | 問題（已修）                                                                                | 1      |
| 任務設定驅動     | 通過：只動帳號模組，不碰任務類型                                                            | 0      |
| 測試集答案不外露 | 通過：三個新端點與兩個新欄位只回本人的 Email 與冷卻秒數，沒有任何任務、標準答案或測試集資料 | 0      |

各面向的依據：

- **規格完整性**：proposal 涵蓋 64 列與本文移交項目；system-analysis 仍寫 39 列、13 個待決全標未決（P5）。
- **API Contract**：每個需要後端的 Scenario 都對得到端點；權限、CSRF 放行、遮蔽（目前 Email 遮蔽、新 Email 只回本人）都寫進契約；看不到的資源只有重新寄送的「沒有待驗證」，是本人自己的資源，回 404；operationId 皆為動詞加資源且未與既有重複。
- **邏輯一致性**：ui-design 的資料來源仍標「待定」、冷卻秒數取法與契約不同、重寄成功的快取處理前後不一（P1～P3）。
- **可行性**：沿用既有 `ReauthLimitService`、`invalidate_open_for_user`、session revoke-all 與 Redis 狀態儲存；沒有假設不存在的結構。`architecture.mdx` §待決 未被碰到。
- **邊界情況**：並發送出（主鍵碰撞重試一次後 409）、寄信排程失敗還原、驗證時重查、連結在另一帳號的瀏覽器點開、落地頁重試都有處理；四個區塊的四種狀態在 ui-design 都有定義。
- **跨功能影響**：`frontend-routes.mdx` 沒更新（P4）；Google 登入自動連結也取消待驗證，但 `account-login` 沒有對應 requirement（P6）。資料表上下游：`account_email_change_request` 只參照 `users`、不被參照，字典與 ER 已改、`pnpm check:er` 通過。
- **可測試性**：每個 Scenario 都能落在 pytest integration、Vitest 或 Playwright；S89 的前置條件（管理員改 Email）屬 #728，本次以直接改 `users.email` 後呼叫取消掛勾驗使用者那一半，標「部分驗證」移交 #728。
- **規格範圍**：三顆主按鈕靠右的依據是原型與 Ready gate，不是 01-04 的條文；不能寫成 spec delta 的 requirement（P7）。

## 決議（Q）

無。需要維護者決定的事項已在規劃前問完並寫回規格（#868 檢查點 issuecomment-7304765629、issuecomment-7305408787，01-04 Q41～Q51，2026-12-01）。其餘技術題依維護者 2026-11-25 起的授權採用建議，記在 system-design 的 T1～T10 處理表。

## 已修正（P）

| 編號 | 位置                                             | 問題                                                                                     | 修正                                                                                                                                                                                                                                   |
| :--- | :----------------------------------------------- | :--------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1   | `ui-design.md` §頁面與路由、§資料來源、待決 6    | operationId 與落地頁路徑仍標「待 sd／api-contract 定案」                                 | 改成 api-contract 的定案：`createEmailChange`、`createEmailChangeResend`、`createEmailChangeVerification`、`getCurrentProfile` 的 `pendingEmailChange`／`emailChangeAvailable`，路由 `/account/verify-email-change#token=…`（`ui-ux`） |
| P2   | `ui-design.md` §資料來源                         | 寫「冷卻未到時回剩餘秒數」；契約的錯誤回應一律 `data: null`                              | 收到 `429 ACCOUNT_EMAIL_CHANGE_COOLDOWN` 時重讀 `getCurrentProfile`，以 `pendingEmailChange.resendAvailableInSeconds` 起算倒數（`ui-ux`）                                                                                              |
| P3   | `ui-design.md` §狀態管理                         | 重新寄送成功後「以回應更新快取」與「使快取失效」兩種寫法並存                             | 統一為：送出與重寄成功都使 `getCurrentProfile` 失效；倒數以回應的 `resendAvailableInSeconds` 立即起算，不等重讀（`ui-ux`）                                                                                                             |
| P4   | `docs/diagrams/architecture/frontend-routes.mdx` | ui-design 列了要改的列，但規劃階段沒人改                                                 | 依 ui-design §常駐文件異動 改好：新增 `/account/verify-email-change` 路由列、`VerifyEmailChangePage`，`/account/profile` 與 `ProfilePage` 列補換 Email，結尾決策紀錄一列（`ui-ux`）                                                    |
| P5   | `system-analysis.md`                             | 範圍仍寫 39 列；13 個待決全標未決；`account-password-change` 列為「參照」                | 範圍改 64 列（加 S112～S135、01-03-S54）；13 題逐條標結論與出處（Q45～Q51、#868 檢查點、system-design T1～T10）；`account-password-change` 改為修改（`sa`）                                                                            |
| P6   | `proposal.md` capability 清單                    | Google 登入自動連結也取消待驗證，但 `account-login` 判定為不修改，行為會沒有 requirement | `account-login` 改列為修改：自動連結分支取消待驗證的換 Email，追溯 01-04 §換 Email 的取消條文（Q48：連結 Google 取消待驗證），不新增 01-01 的 Scenario，以後端 integration 測試覆蓋（`planner`）                                       |
| P7   | `proposal.md` `account-profile` 修改內容         | 把「三顆主按鈕靠右」列成 delta 的行為                                                    | 從 delta 移除；它是對齊原型，只寫在 ui-design 的版面與控制項對照與 tasks，由驗收的畫面對照把關（`planner`）                                                                                                                            |

SA 待決 10～13 的收尾：10（01-05 的「已被使用」字句）已在 `f1e8ef51` 對齊；11（PRD 的寄信與模組依賴表）與 12（06-01 變更歷程）不在本次範圍，不影響行為；13（issue 本文列數）已更新為 64 列。

## 移出本次的驗收標準

無。S89 不移出，在本次以使用者那一半驗證、標「部分驗證」，端到端的管理員那一半由 #728 接手：

| 規格頁 | Scenario 名稱                                                | 接手 issue |
| :----- | :----------------------------------------------------------- | :--------- |
| 01-04  | S89（管理員改 Email 時取消待驗證的變更）的管理員端到端那一半 | `#728`     |

`scenario-ledger.json` 對 `01-04-S89` 寫 `status: "partial"`、`issue: 728`。

## 交給後續產出

- specs 依 proposal 的 capability 清單寫 delta；新增 `account-email-change`，修改 `account-profile`、`account-password-change`、`google-account-link`、`login-session`、`password-reset`、`account-retention`、`csrf-protection`、`auth-guard`、`frontend-routing`、`account-login`（P6）。
- 每條 requirement 追溯 01-04／01-03／01-05 的條文與 Scenario 名稱；Scenario 名稱沿用規格頁驗收標準那一條的名稱。
- 三顆主按鈕靠右與「修改密碼」停用例外不寫進 delta（P7），寫進 tasks 的前端任務與驗收的畫面對照。
- tasks 要有：`frontend/src/api/mutator.test.ts` 偶發測試的修正、`openapi.json` 匯出與 Orval 重新生成、migration、每日清除第五支、四處取消掛勾（含 Google 登入自動連結）、`FakeLoginFailureStore.hit` 與測試夾具換掉三個狀態儲存。
- 測試不得連到 `localhost:6379`；Redis 實測只在 `redis` marker 下用 `TEST_REDIS_URL`。
- 計數規則照 api-contract：通過寄信與密碼檢查後的送出與重寄都算，含「已被使用」、寄信排程失敗與並發 409；密碼錯、冷卻、404、沒有寄信服務與 422 不算。
- 驗收的畫面對照照 ui-design 的「版面與控制項對照」六個區塊，桌面 1470 與手機 390。
