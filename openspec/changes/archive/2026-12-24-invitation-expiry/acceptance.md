## 驗收：invitation-expiry

結論：**通過**（1 筆畫面差異已由維護者於 2026-12-24 接受，見[該節](#待維護者確認)）。有一個 Low 的測試缺口，不擋合併，見[缺陷](#缺陷)

90 個情境都有證據。規格頁 20 條有 19 條完整、1 條一部分（S404 剩下的交給 #962）。沒有發現誰看得到或改得到不該碰的東西。

驗收的提交是 `2839cae4b`。各項是在哪個版本驗的：

- **`4924d17b8`**：API 實測、規則破壞、樣式腳本、四個端對端測試檔
- **`2839cae4b`**（併入 #778 之後）：遷移兩種資料庫、全部的瀏覽器實測、`task-invitation-expiry` 與 `task-invitations` 兩個端對端測試檔、邀請的整合測試。兩個版本之間，邀請的程式只有遷移的 `down_revision` 改過
- **完整的測試由 CI 跑**，寫這份時 `2839cae4b` 的 CI 還在排隊；合併前由主 session 確認最後版本全綠

證據有五種：

- **自動測試**：每一條的主責測試逐則讀過斷言
- **規則破壞**：一次改壞一條規則，看測試變紅，再放回去
- **API 實測**：自己的服務（SQLite，`localhost:8312`）與測試用的寄信替身，每個人以 Email 與密碼登入；每一次拒絕前後都比對全部資料表（登入狀態兩張表除外）
- **瀏覽器實測**：自己的前後端，正式建置的前端（`localhost:5312`），Chromium
- **CI**

### Scenario 結果

「瀏覽器實測」與「HTTP 實測」是測試之外另外操作過的。

| 規格             | Scenario                                     | 規格頁驗收標準           | 證據                                                                                                                          | 結果 |
| :--------------- | :------------------------------------------- | :----------------------- | :---------------------------------------------------------------------------------------------------------------------------- | :--- |
| task-invitations | 滿 7 天之前仍可接受                          | 03-03-S405               | `test_task_invitation_expiry.py`；HTTP 實測                                                                                   | 通過 |
| task-invitations | 過期的連結不算接受邀請                       | 03-03-S404               | `task-invitation-expiry.spec.ts`（登入頁停太久那一半）；`test_task_invitation_expiry.py`；瀏覽器實測                          | 通過 |
| task-invitations | 規則實施前寄出的邀請從原本的時間算           | 無                       | `test_task_member_overview.py`；`test_task_invitation_expiry_migration.py`；[遷移](#遷移)                                     | 通過 |
| task-invitations | 搜尋加入邀請已過期的人                       | 03-03-S409               | `test_task_invitation_expiry.py`                                                                                              | 通過 |
| task-invitations | 重寄邀請寄出新的信                           | 03-03-S401               | `test_task_invitation_resend.py`；`task-invitations.spec.ts`；HTTP 實測                                                       | 通過 |
| task-invitations | 重寄後先前的連結失效                         | 03-03-S402               | `test_task_invitation_resend.py`；`task-invitation-expiry.spec.ts`；HTTP 實測；瀏覽器實測                                     | 通過 |
| task-invitations | 過期後重寄可以加入                           | 03-03-S406               | `test_task_invitation_resend.py`；HTTP 實測                                                                                   | 通過 |
| task-invitations | 重寄沒有寄出時邀請不變                       | 03-03-S407               | `test_task_invitation_resend.py`；`task-invitations.spec.ts`；HTTP 實測                                                       | 通過 |
| task-invitations | 寄信逾時而信其實送到                         | 無                       | `test_task_invitation_resend.py`；HTTP 實測（真的等到逾時）                                                                   | 通過 |
| task-invitations | 重寄時對方已經接受                           | 03-03-S408               | `test_task_invitation_resend.py`；`task-invitations.spec.ts`；HTTP 實測；瀏覽器實測                                           | 通過 |
| task-invitations | 舊連結在重寄的同時送出                       | 無                       | `test_task_invitation_resend_races.py`（PostgreSQL 連跑 10 次）                                                               | 通過 |
| task-invitations | 兩人同時重寄只有一封有效                     | 無                       | `test_task_invitation_resend_races.py`（同上）；HTTP 實測                                                                     | 通過 |
| task-invitations | 寄出之後任務被封存或失去角色                 | 無                       | `test_task_invitation_resend.py`                                                                                              | 通過 |
| task-invitations | 只有專案負責人能重寄                         | 無                       | `test_task_invitation_resend.py`；`test_task_members_authz.py`；HTTP 實測；瀏覽器實測                                         | 通過 |
| task-invitations | 重寄的結果各有一句                           | 03-03-S401、S407、S408   | `member-list-panel.test.tsx`；`member-errors.test.ts`；瀏覽器實測                                                             | 通過 |
| task-invitations | 沒有寄信服務時不能重寄                       | 03-03-S348               | `member-list-panel.test.tsx`；`member-row-actions.test.tsx`；`task-invitations.spec.ts`；瀏覽器實測（真的沒有寄信服務的部署） | 通過 |
| task-invitations | 同時重寄兩列互不影響                         | 無                       | `member-list-panel.test.tsx`；`use-invitation-resend.test.tsx`；瀏覽器實測                                                    | 通過 |
| task-invitations | 點失效的邀請連結會說明                       | 03-03-S418、S439         | `task-invitation-expiry.spec.ts`；`task-invitation-gate.test.tsx`；瀏覽器實測                                                 | 通過 |
| task-invitations | 加入成功或連結是別人的時候沒有通知           | 03-03-S437               | `task-invitation-gate.test.tsx`；`task-invitation-expiry.spec.ts`；瀏覽器實測                                                 | 通過 |
| task-invitations | 已有別的通知時等它不見                       | 無                       | `dashboard-page.test.tsx`                                                                                                     | 通過 |
| task-invitations | 登出之後下一個人看不到                       | 無                       | `task-invitation-gate.test.tsx`；瀏覽器實測                                                                                   | 通過 |
| task-invitations | 答案晚到而人已經登出                         | 無                       | `task-invitation-gate.test.tsx`                                                                                               | 通過 |
| task-invitations | 平台沒有回答時先開頁面                       | 無                       | `task-invitation-gate.test.tsx`；瀏覽器實測                                                                                   | 通過 |
| task-invitations | 登入狀態結束後再登入會再處理                 | 無                       | `task-invitation-gate.test.tsx`                                                                                               | 通過 |
| task-invitations | 登入狀態結束，另一個人登入                   | 無                       | `task-invitation-gate.test.tsx`；瀏覽器實測                                                                                   | 通過 |
| task-invitations | 下一個人在同一個分頁登入不會用到             | 無                       | `task-invitation-gate.test.tsx`；`account-change.test.tsx`；`session-query.test.ts`                                           | 通過 |
| task-invitations | 邀請成功顯示邀請中                           | 03-03-S168               | `test_task_member_invitations.py`；`task-invitations.spec.ts`；HTTP 實測                                                      | 通過 |
| task-invitations | 沒有寄信服務時寄不出邀請                     | 03-03-S348               | `test_task_member_invitations.py`                                                                                             | 通過 |
| task-invitations | 寄信失敗時什麼都不記                         | 無                       | `test_task_member_invitations.py`；`task-invitations.spec.ts`                                                                 | 通過 |
| task-invitations | 兩人同時第一次邀請同一個人                   | 無                       | `test_task_member_invitations.py`                                                                                             | 通過 |
| task-invitations | Email 格式不對擋下                           | 03-03-S166（不屬於本單） | `test_task_member_invitations.py`；`task-invitations.spec.ts`                                                                 | 通過 |
| task-invitations | 重複邀請同角色擋下                           | 03-03-S167               | `test_task_member_invitations.py`；`task-invitations.spec.ts`                                                                 | 通過 |
| task-invitations | 已持有角色的帳號不能再以同角色邀請           | 03-03-S167               | `test_task_member_invitations.py`；`task-invitations.spec.ts`；HTTP 實測                                                      | 通過 |
| task-invitations | 停用的帳號照樣可以被邀請                     | 無                       | `test_task_member_invitations.py`                                                                                             | 通過 |
| task-invitations | 已過期的邀請仍算重複                         | 03-03-S167               | `test_task_member_invitations.py`；`task-invitations.spec.ts`；HTTP 實測                                                      | 通過 |
| task-invitations | 邀請信的內容                                 | 03-03-S401               | `test_invitation_mail.py`；HTTP 實測                                                                                          | 通過 |
| task-invitations | 邀請信與回應不含答案或代碼                   | 無                       | `test_task_member_invitations.py`；`task-invitations.spec.ts`；`test_dataset_leak_scan.py`；HTTP 實測                         | 通過 |
| task-invitations | 移除邀請                                     | 無                       | `test_task_member_invitations.py`；`task-invitations.spec.ts`；HTTP 實測；瀏覽器實測                                          | 通過 |
| task-invitations | 已被接受的邀請移除不了                       | 無                       | HTTP 實測                                                                                                                     | 通過 |
| task-invitations | 移除邀請有自己的確認句子                     | 03-03-S422               | `member-list-panel.test.tsx`；`member-action-copy.test.ts`；瀏覽器實測                                                        | 通過 |
| task-invitations | 用受邀的 Email 接受                          | 無                       | `test_task_invitation_acceptance.py`；HTTP 實測                                                                               | 通過 |
| task-invitations | 用別的 Email 登入不算接受邀請                | 03-03-S437               | `test_task_invitation_acceptance.py`；`test_task_invitation_expiry.py`；HTTP 實測                                             | 通過 |
| task-invitations | 代碼不對或任務已封存                         | 03-03-S439               | `test_task_invitation_acceptance.py`；`test_task_invitation_expiry.py`；HTTP 實測                                             | 通過 |
| task-invitations | 沒有登入不能接受                             | 無                       | `test_task_invitation_acceptance.py`；HTTP 實測                                                                               | 通過 |
| task-invitations | 代碼太長                                     | 無                       | `test_task_invitation_acceptance.py`；HTTP 實測                                                                               | 通過 |
| task-invitations | 受邀者接受邀請寫一筆稽核事件                 | 03-03-S410（不屬於本單） | `test_task_invitation_acceptance_audit.py`                                                                                    | 通過 |
| task-invitations | 沒有新增成員就沒有事件                       | 03-03-S411               | `test_task_invitation_acceptance_audit.py`                                                                                    | 通過 |
| task-invitations | 受邀者接受時稽核事件寫不成                   | 03-03-S412（不屬於本單） | `test_task_invitation_acceptance_audit.py`                                                                                    | 通過 |
| task-invitations | 同時接受與搜尋加入同一個人只有一筆事件       | 03-03-S410（不屬於本單） | `test_membership_audit_races.py`                                                                                              | 通過 |
| task-invitations | 失效的連結只說失效                           | 03-03-S418               | `test_task_invitation_expiry.py`；HTTP 實測                                                                                   | 通過 |
| task-invitations | 陌生人點有效的連結什麼都不說                 | 03-03-S437、S438         | `test_task_invitation_expiry.py`；`task-invitation-expiry.spec.ts`；HTTP 實測                                                 | 通過 |
| task-invitations | 用別的 Email 開失效的連結也是同一句          | 無                       | `test_task_invitation_expiry.py`；HTTP 實測；瀏覽器實測                                                                       | 通過 |
| task-invitations | 邀請信的連結落在登入頁                       | 03-03-S169（不屬於本單） | `task-invitation-login.spec.ts`；瀏覽器實測                                                                                   | 通過 |
| task-invitations | 受邀者登入後成員資格變啟用                   | 03-03-S170（不屬於本單） | `task-invitation-login.spec.ts`；`test_task_invitation_acceptance.py`                                                         | 通過 |
| task-invitations | 已登入的受邀者點連結就變啟用                 | 03-03-S171（不屬於本單） | `task-invitation-login.spec.ts`；`task-invitation-gate.test.tsx`                                                              | 通過 |
| task-invitations | 用 Google 登入也算接受                       | 無                       | `task-invitation-login.spec.ts`（Google 是替身）；`task-invitation-gate.test.tsx`                                             | 通過 |
| task-invitations | 用別的 Email 登入的人照常進儀表板            | 03-03-S347、S437         | `task-invitation-login.spec.ts`；`task-invitation-expiry.spec.ts`；瀏覽器實測                                                 | 通過 |
| task-invitations | 接受的請求失敗也照原落點                     | 無                       | `task-invitation-login.spec.ts`；`task-invitation-gate.test.tsx`；瀏覽器實測                                                  | 通過 |
| task-invitations | Google 取消後改用 Email 登入也處理連結       | 無                       | `task-invitation-gate.test.tsx`；`task-invitation-expiry.spec.ts`                                                             | 通過 |
| task-invitations | 同一個分頁完成註冊也處理連結                 | 無                       | `task-invitation-gate.test.tsx`；`task-invitation-expiry.spec.ts`                                                             | 通過 |
| task-invitations | 先後打開兩個連結只處理後開的                 | 無                       | `task-invitation-gate.test.tsx`；瀏覽器實測                                                                                   | 通過 |
| task-members     | 加入成員只有兩個入口                         | 03-03-S161（不屬於本單） | `task-members.spec.ts`                                                                                                        | 通過 |
| task-members     | 成員清單欄位                                 | 03-03-S172（不屬於本單） | `task-members.spec.ts`；`member-list-table.test.tsx`                                                                          | 通過 |
| task-members     | 審核負荷對標記員顯示破折號                   | 03-03-S173（不屬於本單） | `task-members.spec.ts`；`member-list-table.test.tsx`                                                                          | 通過 |
| task-members     | 既有成員的角色改不了                         | 03-03-S175（不屬於本單） | `task-members.spec.ts`                                                                                                        | 通過 |
| task-members     | 邀請中的人只能重寄或移除                     | 03-03-S176、S403         | `task-members.spec.ts`；`member-row-access.test.ts`；瀏覽器實測                                                               | 通過 |
| task-members     | 操作欄的順序固定                             | 03-03-S177（不屬於本單） | `task-members.spec.ts`                                                                                                        | 通過 |
| task-members     | 同一人兩個角色各一列                         | 03-03-S324（不屬於本單） | `task-members.spec.ts`                                                                                                        | 通過 |
| task-members     | 移除一筆剛被接受的邀請                       | 無                       | `member-list-panel.test.tsx`；瀏覽器實測                                                                                      | 通過 |
| task-members     | 成員清單的欄位與排序                         | 無                       | `test_task_member_overview.py`                                                                                                | 通過 |
| task-members     | 建立成功後成為專案負責人                     | 03-02-S199（不屬於本單） | `task-members.spec.ts`                                                                                                        | 通過 |
| task-members     | 已刪除的帳號只回短碼                         | 無                       | `test_task_member_overview.py`                                                                                                | 通過 |
| task-members     | 每頁筆數超出範圍                             | 無                       | `test_task_member_overview.py`                                                                                                | 通過 |
| task-members     | 頁次超出時照實回總數                         | 無                       | `test_task_member_overview.py`                                                                                                | 通過 |
| task-members     | 已過期的邀請仍在清單與總筆數裡               | 03-03-S403               | `test_task_member_overview.py`；`task-members.spec.ts`；HTTP 實測                                                             | 通過 |
| task-members     | 不算成員異動的事不寫稽核事件                 | 03-03-S411               | `test_task_invitation_acceptance_audit.py`；`test_task_member_audit.py`；`member-list-panel.test.tsx`；HTTP 實測              | 通過 |
| task-members     | 其他不成立的異動也沒有事件                   | 無                       | `test_task_member_audit.py`                                                                                                   | 通過 |
| auth-guard       | 已登入的人開登入頁直接進儀表板               | 01-01-S44（不屬於本單）  | `session-guard.spec.ts`（CI）                                                                                                 | 通過 |
| auth-guard       | 已登入的人開註冊頁直接進儀表板               | 無                       | `router.test.tsx`、`register.spec.ts`（CI）                                                                                   | 通過 |
| auth-guard       | 沒有設定寄信服務時已登入者開註冊頁前往儀表板 | 01-02-S39（不屬於本單）  | `router.test.tsx`、`register.spec.ts`（CI）                                                                                   | 通過 |
| auth-guard       | 已登入的人開申請頁直接進儀表板               | 無                       | `router.test.tsx`、`forgot-password.spec.ts`（CI）                                                                            | 通過 |
| auth-guard       | 已登入的人點開重設連結時連結不被使用         | 無                       | `router.test.tsx`、`reset-password.spec.ts`（CI）                                                                             | 通過 |
| auth-guard       | 已登入的受邀者點連結就變啟用                 | 03-03-S171（不屬於本單） | `task-invitation-login.spec.ts`；`task-invitation-gate.test.tsx`；`login-page.task-invitation.test.tsx`                       | 通過 |
| auth-guard       | 接受邀請失敗也照原落點                       | 無                       | `login-page.task-invitation.test.tsx`；瀏覽器實測                                                                             | 通過 |
| auth-guard       | 已登入的人點失效的連結                       | 03-03-S439               | `task-invitation-expiry.spec.ts`；`login-page.task-invitation.test.tsx`；瀏覽器實測                                           | 通過 |
| account-login    | 密碼登入成功後先接受邀請                     | 03-03-S170（不屬於本單） | `login-page.task-invitation.test.tsx`；`task-invitation-gate.test.tsx`；`task-invitation-login.spec.ts`                       | 通過 |
| account-login    | Google 登入回來後先接受邀請                  | 無                       | `task-invitation-gate.test.tsx`；`task-invitation-login.spec.ts`                                                              | 通過 |
| account-login    | 登入失敗不送接受邀請                         | 無                       | `login-page.task-invitation.test.tsx`                                                                                         | 通過 |
| account-login    | 登入頁不顯示邀請說明                         | 03-03-S169（不屬於本單） | `login-page.task-invitation.test.tsx`；`task-invitation-login.spec.ts`；瀏覽器實測                                            | 通過 |
| account-login    | 沒有邀請參數時行為不變                       | 無                       | `login-page.task-invitation.test.tsx`                                                                                         | 通過 |

### 規格頁驗收標準覆蓋

20 列（S411 的兩種分開算）：19 列已驗證、1 列部分驗證。編號以 `tasks.md`「20 條驗收由誰擁有」為準。

| 原規格頁 | 驗收標準                                         | 去處            | 本次驗到哪裡、證據                                                                                                              |
| :------- | :----------------------------------------------- | :-------------- | :------------------------------------------------------------------------------------------------------------------------------ |
| 03-03    | 03-03-S401 重寄邀請寄出新的信                    | 已驗證          | `task-invitations.spec.ts` 中英文；HTTP：同一列、第二封信、代碼不同、中英文期限句各一次                                         |
| 03-03    | 03-03-S402 重寄後先前的連結失效                  | 已驗證          | `task-invitation-expiry.spec.ts` 兩種、中英文；瀏覽器實測                                                                       |
| 03-03    | 03-03-S403 邀請過期後的狀態與操作                | 已驗證          | `task-members.spec.ts` 中英文，含總筆數與標籤樣式；樣式腳本                                                                     |
| 03-03    | 03-03-S404 過期的連結不算接受邀請                | 部分驗證 → #962 | `task-invitation-expiry.spec.ts`：(1) 完整；(2) 驗到停在登入頁。剩下停在同意畫面超過期限的那一半，由 #962（開著）建那個畫面時驗 |
| 03-03    | 03-03-S405 滿 7 天之前仍可接受                   | 已驗證          | `test_task_invitation_expiry.py`；規則破壞 1 到 4                                                                               |
| 03-03    | 03-03-S406 過期後重寄可以加入                    | 已驗證          | `test_task_invitation_resend.py`；HTTP                                                                                          |
| 03-03    | 03-03-S407 重寄沒有寄出時邀請不變                | 已驗證          | `task-invitations.spec.ts` 三種；HTTP：拒收與真的逾時各一次                                                                     |
| 03-03    | 03-03-S408 重寄時對方已經接受                    | 已驗證          | `task-invitations.spec.ts` 中英文；瀏覽器實測                                                                                   |
| 03-03    | 03-03-S409 搜尋加入邀請已過期的人                | 已驗證          | `test_task_invitation_expiry.py`                                                                                                |
| 03-03    | 03-03-S418 點失效的邀請連結會說明                | 已驗證          | `task-invitation-expiry.spec.ts` 六種、中英文；HTTP                                                                             |
| 03-03    | 03-03-S422 移除邀請有自己的確認句子              | 已驗證          | `member-list-panel.test.tsx` 兩種、中英文；瀏覽器實測                                                                           |
| 03-03    | 03-03-S437 有效的連結用別的 Email 打開沒有通知   | 已驗證          | `task-invitation-expiry.spec.ts` 兩種；HTTP；瀏覽器實測                                                                         |
| 03-03    | 03-03-S438 別人打開過的連結仍可接受              | 已驗證          | `test_task_invitation_expiry.py`；HTTP                                                                                          |
| 03-03    | 03-03-S439 封存或已登入時失效連結也是同一句      | 已驗證          | `task-invitation-expiry.spec.ts` 兩種、中英文；HTTP                                                                             |
| 03-03    | 03-03-S167 重複邀請同角色擋下                    | 已驗證          | `task-invitations.spec.ts` 三種；HTTP                                                                                           |
| 03-03    | 03-03-S168 邀請成功顯示邀請中                    | 已驗證          | `task-invitations.spec.ts` 三種，含頁面收到的資料                                                                               |
| 03-03    | 03-03-S176 邀請中的人只能重寄或移除              | 已驗證          | `task-members.spec.ts` 中英文                                                                                                   |
| 03-03    | 03-03-S348 沒有寄信服務時停用電子郵件邀請        | 已驗證          | `task-invitations.spec.ts` 中英文；瀏覽器實測用真的沒有寄信服務的部署                                                           |
| 03-03    | 03-03-S411 不算成員異動的事不寫稽核事件 (2) 重寄 | 已驗證          | `test_task_invitation_acceptance_audit.py`；移交自 #1310。(1)、(4)、(5)、(6) 已由 #1310 驗過                                    |
| 03-03    | 03-03-S411 不算成員異動的事不寫稽核事件 (3) 過期 | 已驗證          | 同上                                                                                                                            |

**案例檔**（`scenario-ledger.json`）：開發者已改好，本次核對沒有要再改的。20 列指向 #1312 的都拿掉了；S404 是 `partial`、`issue` 962、說明寫著只剩同意畫面；S411 只留 `owner`。`pnpm check:scenarios` 的 03-03 沒有任何一條指到這 20 列。

### Decision Table

**誰能重寄**（HTTP 逐一呼叫，拒絕的都沒有寄信、資料表不變）

| 誰                                   | 任務角色     | 結果                                                    |
| :----------------------------------- | :----------- | :------------------------------------------------------ |
| 沒有登入                             | 無           | `401 AUTH_REQUIRED`                                     |
| 專案負責人                           | 專案負責人   | `201`；沒有 CSRF 標頭 `403 CSRF_FAILED`                 |
| 審核員、標記員                       | 同一個任務   | `403 PERMISSION_DENIED`                                 |
| 別的任務的專案負責人                 | 這個任務沒有 | `404 NOT_FOUND`；以自己任務的網址帶別人的邀請也是 `404` |
| 不是成員的人、受邀者本人、系統管理員 | 無           | `404 NOT_FOUND`                                         |
| 寄信期間失去角色的專案負責人         | 變成審核員   | `403`，邀請不變（整合測試）                             |

**邀請在哪一種狀態**

| 邀請                                | 重寄                                     | 移除               | 再邀請一次                  |
| :---------------------------------- | :--------------------------------------- | :----------------- | :-------------------------- |
| 邀請中                              | `201`，同一列、加入時間不變              | `204`              | `409 TASK_MEMBER_DUPLICATE` |
| 邀請已過期                          | `201`，回到邀請中                        | `204`              | `409`                       |
| 已接受                              | `404`，沒有寄信                          | `404`              | `409`（含停用）             |
| 接受後又被移除                      | `404`                                    | `404`              | `201`，是新的一筆           |
| 已移除                              | `404`                                    | `404`              | `201`                       |
| 任務已封存                          | `404`                                    | `404`              | `404`                       |
| 識別碼不是 UUID、是成員資格的識別碼 | `404`                                    | `404`（不是 UUID） | 不適用                      |
| 寄信服務拒收、逾時                  | `503`，只多一筆痕跡，第一封照用          | 不適用             | `503`，不多一列             |
| 沒有寄信服務                        | `409 TASK_MEMBER_INVITATION_UNAVAILABLE` | `204`              | `409`                       |

**誰拿著哪一種連結**（「失效」是 `linkInvalid: true`；「不說」是兩個都是 `false`；除了「加入」都不改資料）

| 連結                             | 受邀者，不在任務裡    | 已在那個角色裡（含停用） | 別人             |
| :------------------------------- | :-------------------- | :----------------------- | :--------------- |
| 有效                             | 加入                  | 加入，不多一列、不寫事件 | 不說，邀請仍有效 |
| 滿 7 天、剛好滿 7 天             | 失效                  | 不說                     | 失效             |
| 重寄之前的                       | 失效                  | 不說                     | 失效             |
| 用過的                           | 失效（之後被移除）    | 不說                     | 失效             |
| 邀請已移除                       | 失效                  | 不適用                   | 失效             |
| 任務已封存                       | 失效                  | 不說                     | 失效             |
| 認不得的代碼                     | 失效                  | 失效                     | 失效             |
| 空的、`null`、129 字、多一個欄位 | `422`，不回送送出的值 | 同左                     | 同左             |
| 沒有登入                         | `401`                 | 不適用                   | `401`            |

**只拿到連結的人知道什麼**：連結還能不能用，這是規格第 5 條定的。各種失效原因的回應除了時間與追蹤碼完全相同。回應、通知與網址都沒有任務名稱、角色、邀請人、Email 或原因。記錄檔與稽核事件沒有代碼、代碼的雜湊、Email 或任務名稱；代碼只在寄給受邀者的信裡。

#### 平台的規則

一次改壞一條，24 條都讓測試變紅。

|   # | 改壞什麼                           | 結果 |
| --: | :--------------------------------- | :--- |
|   1 | 7 天改成 8 天                      | 紅   |
|   2 | 第一次檢查把剛好滿 7 天當有效      | 紅   |
|   3 | 鎖內檢查把剛好滿 7 天當有效        | 紅   |
|   4 | 清單把剛好滿 7 天當「邀請中」      | 紅   |
|   5 | 等到鎖之後不再讀時鐘（兩種資料庫） | 紅   |
|   6 | 期限只從第一次寄出算               | 紅   |
|   7 | 重寄後舊代碼照用                   | 紅   |
|   8 | 重寄不更新期限                     | 紅   |
|   9 | 加入時不比對代碼（兩種資料庫）     | 紅   |
|  10 | 不比對 Email                       | 紅   |
|  11 | 告訴陌生人連結已失效               | 紅   |
|  12 | 不看任務是否封存                   | 紅   |
|  13 | 已在任務裡的人也說失效             | 紅   |
|  14 | 重寄找得到別的任務的邀請           | 紅   |
|  15 | 移除找得到別的任務的邀請           | 紅   |
|  16 | 信沒有寄出也當成寄出               | 紅   |
|  17 | 沒寄出的信不留痕跡                 | 紅   |
|  18 | 寄出後不再確認是專案負責人         | 紅   |
|  19 | 第一次邀請寄出後不再查重複         | 紅   |
|  20 | 換掉的舊連結不留痕跡               | 紅   |
|  21 | 寄信時交易還開著                   | 紅   |
|  22 | 代碼寫進記錄檔                     | 紅   |
|  23 | 邀請那一列帶出姓名                 | 紅   |
|  24 | 加入不寫稽核事件                   | 紅   |

重寄與接受同時、兩人同時重寄：在 PostgreSQL 以兩條真的連線跑，連續 10 次都通過，每次 8 則。

#### 畫面的規則

33 條，31 條變紅，2 條沒有變紅：

- **開發模式的重複執行只送一次**：另一道檢查（同一次載入處理過就不再送）也擋得住，兩道重疊，不是缺口
- **5 秒改成 8 秒**：是缺口，見[缺陷](#缺陷)第 1 項

|   # | 改壞什麼                       | 結果 |
| --: | :----------------------------- | :--- |
|   1 | 同一次載入再送一次             | 紅   |
|   2 | 有答案之後還留著代碼           | 紅   |
|   3 | 沒有答案就丟掉代碼             | 紅   |
|   4 | 不記連結是誰的                 | 紅   |
|   5 | 用掉別人的連結                 | 紅   |
|   6 | 登入結束後才到的答案仍然算     | 紅   |
|   7 | 答案回來之前就畫頁面           | 紅   |
|   8 | 5 秒只算單一次請求             | 紅   |
|   9 | 失效不留記號                   | 紅   |
|  10 | 每一種答案都留記號             | 紅   |
|  11 | 按上一頁又處理一次             | 紅   |
|  12 | `422` 不算用掉                 | 紅   |
|  13 | 登出後留著代碼                 | 紅   |
|  14 | 換帳號後留著代碼               | 紅   |
|  15 | 登出後留著記號                 | 紅   |
|  16 | 登出後留著通知                 | 紅   |
|  17 | 換帳號後留著記號               | 紅   |
|  18 | 還沒登入就清掉記號             | 紅   |
|  19 | 通知重複出現                   | 紅   |
|  20 | 通知擠掉別的通知               | 紅   |
|  21 | 沒有權限的人看得到「重寄邀請」 | 紅   |
|  22 | 啟用中的人有「重寄邀請」       | 紅   |
|  23 | 沒有寄信服務也能按             | 紅   |
|  24 | 連按兩次送兩次                 | 紅   |
|  25 | 一列的答案放開所有列           | 紅   |
|  26 | 搶走使用者的焦點               | 紅   |
|  27 | 登出後才到的結果仍顯示         | 紅   |
|  28 | 寄送中可以按「移除」           | 紅   |
|  29 | `500` 之後不重讀清單           | 紅   |
|  30 | 那一列已變動時焦點不到標題     | 紅   |
|  31 | 用移除成員的句子問             | 紅   |

### 遷移

兩種資料庫各一次，用每一種資料：三種成員狀態、五種邀請（寄出 3 天、將滿 7 天、8 天、20 天前寄出而昨天重寄、已封存任務的）與五種痕跡。

| 檢查                                                                     | SQLite | PostgreSQL 16 |
| :----------------------------------------------------------------------- | :----- | :------------ |
| 降級到 `c6f2a9d41b73` 再升級，只有一個 head                              | 通過   | 通過          |
| 其他資料表的每一列與結構都沒有變                                         | 通過   | 通過          |
| 邀請除了重寄時間，每一個值都沒有變                                       | 通過   | 通過          |
| 重寄時間是空的、沒有痕跡；結構與升級前相同                               | 通過   | 通過          |
| 升級前寄出的邀請從原本那天算：3 天的可以加入，8 天的已過期，加入時間不變 | 通過   | 通過          |

重寄過的那一筆，降級再升級後從第一次寄出算起，顯示「邀請已過期」。這是設計寫明的取捨。

### 瀏覽器實測

| 做了什麼                                               | 看到什麼                                                                                                                                                                                                  |
| :----------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 還沒有帳號：點連結、註冊，**在另一個分頁**打開驗證信   | 驗證的那個分頁直接進儀表板，**沒有加入**；回到原本的分頁重新載入，送出一次並加入。再點一次信裡的連結什麼都不說                                                                                            |
| 用 Email 登入、已經登入、在 Google 取消後改用 Email    | 都只處理一次；處理時只有頁面底色                                                                                                                                                                          |
| 已過期、重寄前的、已移除、已封存的連結                 | 儀表板右下一則通知；換到別頁通知還在；按上一頁回到那個連結，不再出現也沒有再送出。關掉後重新載入不再出現由 `task-invitation-expiry.spec.ts` 驗，再點一次連結會再處理由 `task-invitation-gate.test.tsx` 驗 |
| 用別人的身分打開有效的連結                             | 什麼都不說，邀請仍是「邀請中」                                                                                                                                                                            |
| 通知還在時登出，換人登入                               | 通知跟著消失，下一個人看不到，按上一頁也沒有                                                                                                                                                              |
| 同一個分頁先後打開兩個連結，再按上一頁回到第一個才登入 | 只處理後開的；先開的再點一次仍可加入                                                                                                                                                                      |
| 平台不回答                                             | 約 5.3 秒後打開儀表板，不說話；換頁不重送；重新載入再試。`500` 也一樣                                                                                                                                     |
| 處理時登入狀態被撤銷，另一個人登入                     | 沒有用掉也沒有說；原本的人重新點連結就加入                                                                                                                                                                |
| 「重寄邀請」連按兩次再按 Enter                         | 只寄一封；那一列轉圈、「移除」不能按；另一列照常可寄；換頁再回來仍在寄送中                                                                                                                                |
| 寄信服務拒收、連線中斷、`500`                          | 各自的句子，錯誤樣式，焦點留在按鈕                                                                                                                                                                        |
| 清單過時：對方已接受、邀請已被別人移除                 | 警告樣式「這位成員的狀態已經改變，清單已更新。」，焦點在清單標題                                                                                                                                          |
| 按下時已不是專案負責人                                 | 離開成員管理並說明，沒有寄信。審核員與標記員直接開網址看不到清單或 Email                                                                                                                                  |
| 移除邀請                                               | 焦點在「取消」；`Esc` 等於取消，焦點回到「移除」；連按兩次只送一次                                                                                                                                        |
| 真的沒有寄信服務的部署                                 | 按鈕停用並寫出原因，鍵盤停得到、按了不送；「移除」照常                                                                                                                                                    |
| 375、768、1024、1440，淺色與深色，中文與英文，共 16 種 | 頁面不橫向溢出、兩顆按鈕同一列、視窗與通知都在畫面內；手機的通知在下方導覽之上。190 字的 Email 會換行                                                                                                     |

通知由 `aria-live="polite"` 的區域報讀，不搶焦點。`localStorage` 與 `sessionStorage` 沒有登入代碼；邀請代碼只在 `sessionStorage` 留到處理完。除了未登入時檢查登入狀態的 `401`，沒有主控台錯誤。

### 畫面對照

| 區塊                    | 來源                            | 視窗寬度 | 畫面狀態         | 預期                                 | 實際與證據                                                | 結果                               |
| :---------------------- | :------------------------------ | :------- | :--------------- | :----------------------------------- | :-------------------------------------------------------- | :--------------------------------- |
| 狀態標籤 邀請已過期     | `#tab-member-management`        | 1470     | 已載入           | 和「邀請中」同一種中性樣式           | 樣式腳本無差異；`task-members.spec.ts` 比對兩個標籤的顏色 | 相符                               |
| 重寄邀請、移除邀請      | 同上                            | 1470     | 已載入           | 「移除」在左，同一列、等高、間距 8px | 樣式腳本無差異；16 種畫面都量到間距 8                     | 相符                               |
| 重寄邀請 停用、停用原因 | `#sim-no-mail`                  | 1470     | 沒有寄信服務     | 停用樣式；原因在下方、不超過 176px   | 量到 176px，手機 126px                                    | 已核可例外 E1、E2                  |
| 成員清單                | `#tab-member-management`        | 375      | 已載入           | 只有表格左右捲，兩顆按鈕同一列       | 頁面溢出 0                                                | 相符                               |
| 成員清單                | 同上                            | 1440     | Email 190 字以上 | 換行、不截斷，按鈕完整可見           | `l4-list-1440-light-zh-TW.png`                            | 相符                               |
| 確認視窗 標題、說明     | `#modal-member-action`          | 1470     | 視窗開著         | 最寬 520px、兩顆按鈕靠右             | 量到 520px                                                | 標題相符；說明是已核可例外 E2      |
| 確認視窗 標題、說明     | 同上                            | 375      | 視窗開著         | 兩側留邊、長 Email 換行              | 寬 343px，內容溢出 0                                      | 相符                               |
| 邀請已失效的通知        | `dashboard#param-scenario-user` | 1440     | 剛到儀表板       | 距右緣與下緣各 24px                  | 24、24，寬 384                                            | 已核可例外 W1（維護者 2026-12-24） |
| 邀請已失效的通知        | 同上                            | 375      | 剛到儀表板       | 在下方導覽之上、兩側留邊             | 下緣離導覽 16px，兩側各 24px                              | 已核可例外 W1（維護者 2026-12-24） |

例外的依據：E1 是維護者 2026-11-20 的裁定（`frontend-skeleton` Q17），E2 是 F6 取值通則，都有效，也都和頁面顯示的相同。

樣式腳本跑兩次，因為「沒有寄信服務」是整個部署的設定：第 2 個視圖在沒有寄信服務的部署量，其餘在有的部署量。對照的內容就是 `style-map.json`，拆成兩份。

```text
node scripts/compare-prototype-impl.mjs <有寄信服務的三個視圖> --frontend http://localhost:5312
TOTAL: 6 element(s), 0 difference(s), 0 data colour(s), 12 exception(s), 0 error(s)    結束碼 0

node scripts/compare-prototype-impl.mjs <沒有寄信服務的一個視圖> --frontend http://localhost:5312
TOTAL: 2 element(s), 0 difference(s), 0 data colour(s), 6 exception(s), 0 error(s)     結束碼 0
```

### 待維護者確認

| 出處與編號   | 區塊             | 與原型的差異                                   | 量測值（原型／實作，淺色／深色）                                                                                                                        |
| :----------- | :--------------- | :--------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
| ui-design W1 | 邀請已失效的通知 | 原型是整塊紅底白字；實作是全站共用的淺紅底加框 | 底色 `rgb(185 28 28)`／`rgb(254 242 242)`，深色 `rgb(248 113 113)`／`rgb(42 20 20)`；圓角 12px／8px；字重 500／400；框 0／1px；內距 12px 16px／8px 16px |

待確認單是 #1424；維護者 2026-12-24 接受，見[裁定](https://github.com/label-suite/label-suite/issues/1424#issuecomment-8016196175)。

**已經決定，不用再等**：重寄邀請先不限制次數，有人濫用再另外開單（維護者 2026-12-24，[#1312](https://github.com/label-suite/label-suite/issues/1312) 的留言）。`clarification.md` Q16 與 `tasks.md` 還寫著「交給維護者決定」，以這裡為準。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                   | 結果 |
| :----------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | HTTP：單筆加單選、單筆加實體與關係、項目對加評分與自由文本，三種任務走同一條路（邀請、重寄、舊連結、新連結、再點一次），答案完全相同                                                       | 通過 |
| 6 測試集答案不外露 | 審核員說明放了答案字樣；受邀的標記員收到的兩封信、接受的回應、重寄的 `403`，以及任務列表、角色彙總、任務、概覽、設定、成員清單的回應都沒有。`test_dataset_leak_scan.py` 已登記新端點，通過 | 通過 |

### DoD

| 項目                   | 結果                                                                                                                                 |
| :--------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| 每個 Scenario 都有證據 | 通過                                                                                                                                 |
| 畫面對照               | 通過：沒有未登記的差異                                                                                                               |
| 覆蓋表每一條都有去處   | 通過                                                                                                                                 |
| 後端測試               | 通過：邀請、成員、遷移的整合測試 SQLite 與 PostgreSQL 各一輪（PostgreSQL 156 則，0 skipped）；合併後再跑一次 156 則。完整的由 CI 跑  |
| 前端測試               | 通過：和本單有關的 404 則。完整的由 CI 跑                                                                                            |
| 端對端測試             | 通過：四個檔 29、7、17、34 則；合併後再跑 29 與 17 則。完整的由 CI 跑                                                                |
| 遷移升級、降級、再升級 | 通過，兩種資料庫                                                                                                                     |
| 前後端都能建置並啟動   | 通過                                                                                                                                 |
| Lint 與格式            | 後端 `ruff`、`lint-imports` 通過；型別檢查與前端由 CI 跑                                                                             |
| 重新匯出契約           | 通過：`pnpm api:sync` 之後沒有差異，兩份副本相同，與 `api-contract.md` 一致                                                          |
| 文件                   | 通過：`check:specs`、`check:er`、`openspec validate --strict`；`endpoint-authorization.mdx` 那兩列和實測一致；邀請沒有留下「規劃中」 |

### 移交

- **#962**（開著）：03-03-S404 (2) 停在同意畫面超過期限的那一半；同意畫面要排在處理邀請連結之前
- **`ops` 歸檔時**：
  - 更新 `docs/specs/03-task-management/index.mdx` 03-03 那一列的實作進度。建議寫：「另有任務邀請的期限與重寄（S167、S168、S176、S348、S401～S409、S418、S422、S437～S439）由 #1312 驗收：S404 只剩停在同意畫面那一半待 #962，其餘完整驗證；#1310 移交的 S411 重寄與過期已結清」，並拿掉原本「S411 的重寄與過期待 #1312」
  - W1 開待確認單；重寄的次數不必開

### 已知限制

- 改版前就接受過、之後又點舊連結的人，會看到不正確的「已失效」：那時沒有留下痕跡，分辨不出來
- 信寄出之後資料庫剛好寫不進去時，那封信的連結沒有作用，要再重寄一次
- 在另一個分頁完成驗證的人，要回到原本的分頁或再點一次信裡的連結才會加入；信裡有寫
- 邀請代碼在網址的參數裡，`/account/login?taskInvitation=…` 這一個網址會進到前端 nginx 的存取記錄與瀏覽紀錄（依設定檔判斷，沒有實測）。這是 `task-members-settings` 就接受的殘留風險，不是本單帶來的；只有代碼加入不了，還要受邀的 Email

### 沒有檢查的

- 真的 Google 登入與真的寄信服務：都用替身
- 失效的通知關掉之後按「下一頁」：自己的那一趟因為步驟寫錯而停在「換到別頁」之後；改好的那一次等不到共用的機器鎖，結束掉了，沒有跑
- 螢幕報讀軟體沒有真的聽過，只檢查名稱、說明與報讀區域
- 只用 Chromium，沒有用 Safari 與 Firefox
- PostgreSQL 上沒有用真的 HTTP 走寄信那一段：平台不允許正式資料庫配寄信替身，改由整合測試驗
- 完整的測試、覆蓋率與型別檢查：由 CI 跑

### 人工驗收步驟（留作紀錄）

1. **啟動**（SQLite，不設 `DATABASE_URL`）：
   - 寄信替身：在 `e2e/` 跑 `node shared/mail-stub/server.ts --host 127.0.0.1 --port 4319`
   - 後端：在 `backend/` 設好下面的環境變數，跑 `uv run alembic upgrade head`，再跑 `uv run uvicorn app.main:create_app --factory --host localhost --port 8000`

     ```bash
     export SQLITE_PATH=/tmp/invitation-check.db CORS_ALLOWED_ORIGINS=http://localhost:5173 PUBLIC_BASE_URL=http://localhost:5173
     export CELERY_TASK_ALWAYS_EAGER=true RESEND_API_KEY=x MAIL_FROM="Label Suite <no-reply@example.com>" RESEND_API_BASE_URL=http://127.0.0.1:4319
     ```

   - 前端：`VITE_API_BASE_URL=http://localhost:8000 pnpm --filter frontend dev --host localhost --port 5173`
   - 前端在 `http://localhost:5173`，後端在 `http://localhost:8000`，信在 `http://127.0.0.1:4319/messages?to=<Email>`
2. **用什麼身分登入**：在登入頁按「前往註冊」自己建兩個帳號，驗證信在上面的信箱網址。`leader@example.com` 當專案負責人，`amy@example.com` 當受邀者；密碼自己訂
3. **專案負責人**：
   - 新增一個任務 → 任務詳情 → 成員管理 → 以標記員邀請 `amy@example.com`。清單多一列「邀請中」，右邊兩顆按鈕是「移除」「重寄邀請」
   - 按「重寄邀請」：沒有確認視窗，右下顯示「邀請已重寄，先前的連結已失效」，加入時間不變。信箱有兩封信，都寫「這個連結 7 天內有效。」
4. **受邀者**（另開無痕視窗）：
   - 打開**第一封**信的連結，用 `amy@example.com` 登入：進到儀表板，右下顯示「邀請已失效，請聯絡專案負責人重寄。」，不會自己消失。關掉後重新整理，不再出現
   - 打開**第二封**：沒有通知，任務列表多了那個任務；專案負責人那邊變成「啟用」
   - 再打開第二封一次：什麼都不說
5. **過期**：再邀請一個 Email，然後把寄出時間往前移，重新整理成員管理：

   ```bash
   sqlite3 /tmp/invitation-check.db "update task_member_invitation set created_at = datetime(created_at, '-8 days') || '.000000', resent_at = null;"
   ```

   狀態變成「邀請已過期」，樣式和「邀請中」相同，兩顆按鈕都能按。打開那封信的連結會看到失效的通知；按「重寄邀請」回到「邀請中」

6. **刻意要試的失敗路徑**：
   - 用第三個帳號打開別人還有效的連結：進到儀表板，什麼都不說
   - 邀請 `mail-fail-1@example.com`：欄位下方寫「邀請沒有寄出，請稍後再試。」，清單沒有多一列
   - 清單開著時讓對方先接受，再按「重寄邀請」：黃色的「這位成員的狀態已經改變，清單已更新。」
   - 拿掉三個寄信的環境變數重啟後端：「重寄邀請」不能按，下面寫「這個平台沒有設定寄信服務，無法重寄邀請。」
7. **收尾**：三個程式各按 `Ctrl+C`，刪掉 `/tmp/invitation-check.db`

### 缺陷

1. **[Low][Non-blocking] 「最多等 5 秒」的上限沒有測試守著**
   - 對應 Scenario：平台沒有回答時先開頁面
   - 預期／實際：把 `LIMIT_MS` 改成 8000，應該有測試變紅；`task-invitation-gate.test.tsx` 33 則全部通過。假時鐘開了 `shouldAdvanceTime`，前進 5 秒之後 `onDashboard()` 最多再等 5 秒，時間就跟著走過去了
   - 行為是對的：瀏覽器實測約 5.3 秒打開
   - 重現步驟：改 `frontend/src/app/task-invitation-gate.tsx` 的 `LIMIT_MS`，跑 `pnpm --filter frontend exec vitest run src/app/task-invitation-gate.test.tsx`
   - 建議：前進滿 5 秒後，不等待，直接斷言儀表板的標題已經在
   - 負責角色：`frontend-developer`
   - 重驗：還沒修。驗收後已補：`c586e887c` 照上面的建議改了那一則測試，沒有再驗收一次

### 觀察

都不是本單帶來的：

- 瀏覽器自己離線時按「重寄邀請」，按鈕一直轉圈、不說話，連上之後才寄出一次。既有的「啟用」也一樣：全站的寫入在離線時都會等
- 從儀表板到任務列表後按上一頁，留在任務列表。沒有帶邀請連結的登入也一樣，這是工作頁籤既有的規則

### 待處理

無。
