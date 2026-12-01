# Proposal

## Why

個人設定頁（#867）上線後，Email 列只能看、不能改：使用者換了信箱只能找系統管理員，而系統管理員改 Email 的功能（06-01，#728）也還沒有，且 #728 被本單擋住。規格 01-04 §換 Email 已定案（含 2026-12-01 兩輪裁定 Q41–Q51），本單把「先證明新信箱收得到信、才換掉登入識別」做出來，並一起收掉 #724、#726、#867、#877 移交過來的驗收項目，讓 01-04 的換 Email 與 01-05 的「四種改動讓所有裝置重新登入」完整。

## What Changes

- 個人設定頁 Email 列加「變更」：同一頁切到「變更電子郵件」輸入狀態（新 Email；帳號有本地密碼時加「現有密碼」），送出後寄驗證信到新信箱並切到「驗證信已寄送」狀態；還有沒過期的待驗證變更時，Email 列下方顯示待驗證提示與「重新寄送驗證信」（60 秒冷卻倒數）。
- 送出新 Email 的檢查：現有密碼（與改密碼、連結 Google 三處合計 10 次，Q45）、新 Email 已被使用（含與目前相同，Q32、Q41；別的帳號待驗證中或還沒完成的註冊不算，Q51）、每個帳號每小時送出加重新寄送合計 5 次（Q47）、同時只有一筆待驗證變更且新的蓋掉舊的（Q31）、寄不出時不建立請求可重試（Q23）。
- 沒有設定寄信服務時「變更」不可點並顯示 Q21 那一行說明；繞過畫面的送出與重新寄送一律拒絕，已寄出的連結照常可用（Q22、Q43）。
- 新增換 Email 驗證連結落地頁（標題「變更電子郵件」，不經登入守門）：連結可用時在同一件事裡換掉 Email、作廢這個帳號所有未使用的一次性連結、撤銷這個帳號所有裝置的登入狀態（Q12、Q29、Q33、`01-05-S15`）；連結不能用時顯示不分原因的失效面板，按鈕依登入與否為「回個人設定」／「前往登入」（Q19、Q24、Q30，G-58）；平台沒有回應時可「重試」、重新整理不重送（Q49）；在另一個帳號登入的瀏覽器點開，只撤銷被換 Email 的帳號（Q50）。
- 換 Email 驗證信：只寄到新 Email，中英雙語、繁中在前、附純文字、只有一條連結、不寫帳號狀態，舊 Email 不收信（Q36）。
- 既有行為多一個副作用：改密碼、第一次設密碼、用一次性連結重設或設定密碼、在個人設定連結 Google 成功時，取消這個帳號待驗證的 Email 變更（Q48、規格 01-03 §設定新密碼 第 16 條）。
- 待驗證變更的取消做成 06-01 可呼叫的能力；系統管理員改 Email、停用帳號時的取消由 #728 接上（Q34）。
- 過期的待驗證變更由新的每日清除工作刪除。
- `GET /api/v1/current-profile`（與 `PATCH` 的回應）多 `pendingEmailChange`、`emailChangeAvailable` 兩欄。新增欄位，不是 BREAKING；既有前端不讀也照常運作。
- 個人設定頁三顆主按鈕（「儲存」「修改密碼」或「設定密碼」「儲存設定」）在桌面寬度靠各自卡片右側，手機寬度佔滿整列（#877 指出、Ready gate 核可）。
- `ui-design.md` 記下「修改密碼」在現有密碼欄空白時停用為已核可例外（行為已於 #867 出貨，本次不改行為）。
- `frontend/src/api/mutator.test.ts` 的 `clears its timeout timer once the response has arrived` 在 `vitest run --sequence.shuffle` 下偶發失敗，改成不依賴測試順序；只是測試穩定性，沒有行為改變。

本次沒有 BREAKING 變更：三個新端點、兩個新增的回應欄位、四個既有端點的 request 與 response 都不變。

## Capabilities

### New Capabilities

- `account-email-change`：已登入者在個人設定換自己的登入 Email 的完整行為：輸入狀態與現有密碼確認、已被使用的判定、每小時次數上限、待驗證提示與重新寄送冷卻、沒有寄信服務時的呈現與拒絕、寄不出時的還原、換 Email 驗證信、驗證連結落地頁（成功、失效面板、沒有回應與重試）、驗證成功時一起生效的 Email 更換、一次性連結作廢與全部登入狀態撤銷、待驗證變更被取消後連結失效。與既有的 `account-password-change`、`google-account-link` 同一種切法（規格 01-04 的一個小節一個 capability）。

### Modified Capabilities

- `account-profile`：`GET`／`PATCH /api/v1/current-profile` 的 `data` 從恰好六欄改成八欄（加 `pendingEmailChange`、`emailChangeAvailable`）；Email 列從唯讀改成有「變更」入口與待驗證提示。
- `account-password-change`：改密碼與第一次設密碼成功時取消待驗證的 Email 變更；現有密碼輸錯的合計從「改密碼與連結 Google」兩處擴大為連同換 Email 三處（Q45，Q38 已被擴大）。
- `google-account-link`：在個人設定連結 Google 成功時取消待驗證的 Email 變更（`S125`）；開始連結時的現有密碼輸錯合計同上擴大為三處。
- `login-session`：讓所有裝置（含這一台）登入狀態失效、不記成登出的安全撤銷，多一種「換 Email 驗證成功」（`01-05-S15`）；另一個帳號登入著的瀏覽器不受影響（Q50）。
- `password-reset`：一次性連結作廢的觸發多「Email 換過」（規格 01-03 §連結無法使用 第 5 條、01-04 Q33、`S87`）；用一次性連結設定密碼成功時取消待驗證的 Email 變更（`01-03-S54`）。
- `account-retention`：每日清除從四支變五支，加「過期的待驗證 Email 變更」的清除，同樣冪等、分批、不經 API。
- `csrf-protection`：CSRF 放行清單多 `POST /api/v1/email-change-verifications`（共八條）。
- `auth-guard`：`/account/verify-email-change` 不屬於需要登入、也不屬於只給未登入的人的路由，兩種人開啟都停在這一頁處理連結。
- `frontend-routing`：新頁面的瀏覽器標題（「變更電子郵件」／`Change Email`），正式建置含換 Email 驗證連結落地頁。
- `account-login`：Google 登入的**自動連結**那一支（Email 相同、還沒連結的帳號第一次用 Google 登入並被連上）成功時，同一件事裡取消那個帳號待驗證的 Email 變更；已連結帳號的一般登入不動它。追溯規格 01-04 §換 Email 第 16 條（Q48：連結 Google 成功取消待驗證的變更），不新增 01-01 的 Scenario，以後端整合測試覆蓋（system-design T3、api-contract §給 01-01 的移交）。

不修改：

- `mail-delivery`：只是多一個消費者，共用寄信規則不變；驗證信的寫法屬 `account-email-change`（同 `password-reset` 自己定重設密碼信的寫法）。
- `frontend-api-client`：`mutator.test.ts` 只修測試順序依賴，契約不變。
- `self-registration`：`NormalizedEmail` 抽成共用型別，註冊的行為與錯誤代碼不變。
- `user-management`：系統管理員改 Email、停用時的取消屬 #728。

## 驗收範圍與移交

驗收 64 列：規格 01-04 `01-04-S17`～`S36`、`S73`、`S76`、`S78`～`S84`、`S87`、`S89`、`S91`、`S105`～`S135`，與規格 01-03 `01-03-S54`。另含 Issue #868 的移交項目：`01-05-S15`、換 Email 驗證成功時作廢一次性連結（#724）、G-58 失效面板、三顆主按鈕靠右、「修改密碼」停用的已核可例外、`mutator.test.ts` 偶發失敗。

- **`01-04-S89` 是部分驗證，移交 #728**：前提「系統管理員改 Email」屬 06-01，尚未實作。本次只驗使用者那一半：待驗證的變更被取消後點連結得到失效面板（測試直接改帳號 Email 並呼叫取消）；端到端由 #728 驗，`ops` 歸檔時在 #728 本文加移交項目（system-design T8）。
- **`01-04-S79`**：以測試直接把帳號設成停用、已匿名化後點連結驗證，標已驗證；匿名化時刪除待驗證變更屬之後做匿名化的 change（system-design T9）。
- **Google 登入自動連結的取消**：寫進 `account-login` 的 delta、以後端整合測試覆蓋，不新增 01-01 的 Scenario；規格 01-01 §用 Google 帳號登入 補一句「同時取消待驗證的 Email 變更」仍是 01-01 的移交，由 `ops` 歸檔時記下、`spec-writing` 處理。
- **三顆主按鈕靠右與「修改密碼」停用例外**：屬對齊原型，不寫進 spec delta，只寫在 `ui-design.md` 的版面與控制項對照與 tasks 的前端任務，由驗收的畫面對照（桌面 1470、手機 390）把關。

## 引用的需求來源

- `docs/specs/00-prd.mdx` §角色清單、§權限矩陣「01 帳號」（平台成員與系統管理員皆 `R/E (o)`）、§範圍內「帳號」、§系統情境（Resend 列）、§模組依賴（06 → 01）
- 規格 01-04 個人設定：§業務流程「送出新的 Email」「用驗證連結換掉 Email」；§規格 › 換 Email 第 1–17 條與條下的註；§個人資料 第 1 條；§密碼設定 第 11 條；§不同螢幕寬度的呈現 第 3 條；§資料欄位「Email」「待驗證的 Email」；§卡控機制、§邊界情況 中換 Email 的列；§驗收標準（本次範圍 64 列中屬 01-04 的 63 列，另一列是 01-03-S54）；§已確認決議 Q9、Q11、Q12、Q19、Q21–Q24、Q29–Q34、Q36、Q38、Q41–Q51
- 規格 01-05 登入狀態與安全：§四種改動讓所有裝置重新登入、§這些改動要麼全部生效、§不能通行的登入狀態不說明原因（Q4、Q19）、§Email 的識別規則（Q14）；`01-05-S15`
- 規格 01-03 用一次性連結設定密碼：§連結無法使用 第 2–5 條、§設定新密碼 第 16 條、§已確認決議 Q2、Q7、Q18；`01-03-S54`
- 規格 01-02 註冊：§註冊成功 第 3、7–9 條；§已確認決議 Q15、Q16、Q21
- 規格 06-01 使用者管理：§編輯帳號、§停用與啟用（只到交界，屬 #728）
- Issue #868 本文「從 #727 移交的驗收」「從 #867 移交」與檢查點留言（Ready gate 對照紀錄、system-analysis 完成後的維護者裁定，2026-12-01）；`design/system/design-gaps.md` G-58
- 上游產出：`system-analysis.md`、`system-design.md`（D1–D14、技術待決 T1–T9）、`ui-design.md`、`api-contract.md`（定案 T6、T7）

待決問題：system-analysis 的待決問題 1–9 已由規格 01-04 Q45–Q51 與 system-design 的處理表定案；10–13 屬規格文字、PRD 與 Issue 本文，不影響本次行為，交 `clarification` 確認收尾方式（01-05 §Email 的識別規則 那一列字面改引 01-04 Q41、PRD 的 Resend 列與模組依賴、06-01 異動紀錄要不要加使用者自己換 Email、Issue 本文的列數）。

## Impact

- **後端**（`backend/app/modules/account/`）：三個新端點 `createEmailChange`（`POST /api/v1/email-changes`，`201`）、`createEmailChangeResend`（`POST /api/v1/email-change-resends`，`201`）、`createEmailChangeVerification`（`POST /api/v1/email-change-verifications`，`204`）；`ProfileData` 多兩欄；`updateCurrentPassword`、`createPasswordLinkRedemption`、`createGoogleLink`、`createGoogleSession`（自動連結那一支）多一步取消；六個新錯誤碼；`core` 的衍生金鑰多一把、CSRF 放行清單多一條；換 Email 次數沿用既有 Redis store（database 2），不新增環境變數。
- **資料庫**：新表 `account_email_change_request`（以帳號為主鍵、只留目前那一列），一支可逆的 Alembic migration，SQLite 與 PostgreSQL 都要 up → down → up；`users` 不改。
- **背景工作**：新增每日工作 `purge_email_change_requests`。
- **測試設施**：`backend/tests/conftest.py` 的測試預設 `redis_url` 改成關閉的埠，`e2e/playwright.config.ts` 自起的後端帶關閉埠的 `REDIS_URL`；兩者原本都會退回這台機器正式用途的 `localhost:6379`，本次的換 Email 計數會走到那條路，依 ADR-001 D2 在本次一併修正。
- **前端**：`/account/profile` 的 Email 列、兩個同路由內的畫面狀態與待驗證提示（`features/account-profile/`）；新路由 `/account/verify-email-change`（`features/auth/`、`pages/account-verify-email-change/`）；`profile`、`auth` 兩個語言檔；`frontend/src/api/` 重新產生；三顆主按鈕靠右；`mutator.test.ts`。
- **契約與常駐文件**：`backend/openapi.json` 重新匯出；`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`data-table-dictionary.mdx`、`database-schema.er.json` 、`frontend-routes.mdx` 已在規劃階段改好，實作時依實作校正。
- **後續依賴**：#728 要在改 Email 與停用的交易內呼叫取消；之後做匿名化的 change 要刪這張表的列；規格 01-01 要補自動連結取消的條文。
