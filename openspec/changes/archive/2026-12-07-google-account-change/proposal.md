# Proposal

## Why

帳號一旦連結 Google，就無法改連另一個 Google 帳號，連錯了只能請系統管理員刪除帳號；規格 01-04 §連結 Google 帳號 第 6 條不開放解除，是因為解除後帳號可能沒有任何登入方式。維護者已裁定（規格 01-04 §已確認決議 Q52–Q60、規格 01-05 Q24、規格 01-01 Q18）：限定**已有本地密碼**的帳號可以更換，更換不清本地密碼，所以帳號始終保有一種登入方式；同時補上第一次連結與登入時自動連結都沒有稽核紀錄、自動連結沒有排除已連結另一個 Google 帳號的帳號這兩個缺口。規格 PR #956 與 #965 已合併，本次只實作，不改需求。

## What Changes

- **新增更換 Google 帳號**：已連結 Google 而且有本地密碼的帳號，在個人設定 Google 區塊看得到「更換 Google 帳號」（平台沒有記下 Google Email、只顯示「已連結」時，按鈕在「已連結」旁）；沒有本地密碼時沒有入口，改顯示「設定密碼後才能更換 Google 帳號」（只顯示「已連結」時在它下方），繞過畫面要求更換一律拒絕。更換前輸入現有密碼，輸錯次數與改密碼、連結 Google、換 Email 合計，滿 10 次擋 30 分鐘。
- **更換成功的後果**：同一件事裡改連新的 Google 帳號、**保留本地密碼**、所有裝置的登入狀態失效、待驗證的 Email 變更取消、寫一筆「更換」稽核紀錄（之前與之後的 Google 帳號 Email；平台沒有記下之前的 Email 時「之前」留空）；還沒用過的設定密碼連結照常可用。完成後寄一封通知信到平台登入用的 Email（中英雙語、台北時間到分鐘標「UTC+8」、新 Google Email 遮住一部分）；沒有寄信服務時不寄，寄不出去不影響更換、不補寄。
- **更換失敗與選到同一個**：在 Google 那一側取消、驗證不通過、新的 Google 帳號已連在另一個帳號，一律同一句「沒有更換 Google 帳號，請再試一次」，不透露那個 Google 帳號屬於誰；選到目前連結的那一個時顯示「沒有更換 Google 帳號，你選的是目前連結的帳號」。兩種情況都不改任何資料、不寫稽核紀錄、不寄信。
- **舊的 Google 帳號**：更換後不能再登入原本的帳號，與「沒有對應帳號」同一句；它的 Email 剛好是另一個還沒連結 Google 的帳號 Email、且 Google 回報已驗證時，照一般規則自動連結並登入那個帳號（Q60），原本的帳號仍連結新的 Google 帳號。
- **第一次連結寫稽核紀錄**：個人設定的第一次連結與登入頁的自動連結，成功時各寫一筆「連結」稽核紀錄；只有第一次連結清本地密碼。兩種紀錄都不出現在使用者管理的異動紀錄與任何畫面，Email 屬個資，保留 13 個月、帳號刪除時當下清除。
- **登入時自動連結只限還沒連結的帳號**：Email 相同的帳號已連結另一個 Google 帳號時不自動連結，與「沒有對應帳號」同一句，那個帳號的連結、本地密碼與登入狀態不變。
- 新增兩個端點 `createGoogleLinkChangeAuthorization`、`createGoogleLinkChange` 與兩個錯誤碼 `ACCOUNT_GOOGLE_CHANGE_FAILED`（`400`）、`ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED`（`409`）；`createGoogleLink`、`createGoogleSession` 只改行為（寫稽核紀錄），request、response 與錯誤碼不變。
- **BREAKING**：無（`api-contract.md` §端點總覽）。既有端點的路徑、operationId、request、response 與錯誤碼都不變，`getCurrentProfile` 不加欄位；沒有 schema 異動與 migration。
- 不在範圍：只解除、不換新（01-04 第 6 條、Q52）；在任何畫面顯示連結或更換的紀錄（Q57）；通知信補寄（Q59）；受邀者設好密碼後再被 Google 自動連結而密碼被清掉的提示（Issue #953 現況段明示暫不處理）。

### 本次涵蓋的驗收標準（45 條，Size gate 門檻 75）

| 規格頁                    | Scenario                                                            | 條數 |
| :------------------------ | :------------------------------------------------------------------ | :--- |
| 01-04 個人設定            | `01-04-S64`（改寫）、`01-04-S136`～`01-04-S169`                     | 35   |
| 01-04 個人設定（PR #965） | `01-04-S170`、`01-04-S171`、`01-04-S172`、`01-04-S173`              | 4    |
| 01-05 登入狀態            | `01-05-S20`（Given 改寫）、`01-05-S57`                              | 2    |
| 01-01 登入                | `01-01-S26`（自動連結限定還沒連結的帳號）、`01-01-S54`、`01-01-S55` | 3    |
| 01-01 登入（PR #965）     | `01-01-S56`                                                         | 1    |

PR #965 另改寫了 `01-04-S145` 的 Given（平台上沒有另一個 Email 與舊 Google 帳號相同、還沒連結的帳號）與 `01-04-S151` 的 Then（時間標「UTC+8」），兩條都已在上表範圍內。新增的五條對應的行為已由上游定案：`01-04-S170`、`01-01-S56` 是 system-analysis 待決問題 1 與 system-design D10，`01-04-S171` 是待決問題 2 與 D4，`01-04-S172`、`01-04-S173` 是待決問題 7 與 ui-design 的元件樹與 wireframe。

## Capabilities

### New Capabilities

（無。更換是 Google 連結這項持續行為的一部分，歸既有的 `google-account-link`。）

### Modified Capabilities

- `google-account-link`：「連結 Google 區塊顯示目前的連結狀態」改為已連結且有本地密碼時有「更換 Google 帳號」、沒有本地密碼時有提示（`01-04-S64`、S136～S139、S141、S161、S162、S167、S172、S173）；「完成連結」限定第一次連結清本地密碼並加寫「連結」稽核紀錄（`01-05-S20`、`01-04-S164`）；新增更換的開始（現有密碼確認、合計嘗試次數、沒有本地密碼時拒絕）、完成（保留密碼、所有裝置失效、取消待驗證的 Email 變更、不動設定密碼連結、「更換」稽核紀錄）、失敗與選到同一個、回程頁分流、通知信、稽核紀錄不顯示於任何畫面（`01-04-S140`、S142～S160、S163、S165、S166、S168～S171）。
- `account-login`：自動連結的條件加上「那個帳號還沒連結任何 Google 帳號」，已連結另一個時回 `401 ACCOUNT_GOOGLE_REJECTED`（`01-01-S26`、`01-01-S54`、`01-04-S145`）；自動連結成功時寫「連結」稽核紀錄（`01-01-S55`）；被換掉的舊 Google 帳號自動連結到 Email 相同、還沒連結的另一個帳號（`01-01-S56`、`01-04-S170`）。
- `login-session`：「連結 Google 後所有裝置重新登入」、「要麼全部生效」與「安全撤銷不記成登出」三條涵蓋更換；更換保留本地密碼，之後仍能用密碼登入（`01-05-S57`、`01-04-S147`）。

沿用、requirement 不變的 capability：`audit-log`（新增動作只在動作登錄加兩筆，符合它「新增一種動作只需在登錄加一筆」的條文）、`mail-delivery`（新的寄信者）、`user-management`（異動紀錄只讀七種動作，`01-04-S168` 以負向測試驗證）、`account-email-change`（取消待驗證變更的行為寫在 `google-account-link` 的更換條文）、`password-reset`（`01-04-S150` 由更換條文保證不動設定密碼連結）。

## 引用的需求來源

- `docs/specs/00-prd.mdx` §權限矩陣「01 帳號」（平台成員、系統管理員 `E (o)`）、§使用者角色、§範圍內「帳號」
- 規格 01-04 §目標 第 5 條；§業務流程「連結 Google 帳號」主流程 4、「更換 Google 帳號」整段；§規格 › 連結 Google 帳號 第 4、6、10–17 條；§規格 › 密碼設定 第 11 條；§規格 › 換 Email 第 16 條；§資料欄位「連結的 Google 帳號」「Google 帳號的連結紀錄」；§卡控機制與§邊界情況標 #953 的列；§驗收標準（上表）；§已確認決議 Q52–Q60（沿用 Q20、Q25、Q27、Q28、Q29、Q33、Q37、Q38、Q48）
- 規格 01-05 §四種改動讓所有裝置重新登入（連結 Google 帳號那一列）；§這些改動要麼全部生效、要麼全部不生效 第 4 條；§沒有本地密碼的帳號 第 4、5 條；§業務流程「安全事件撤銷」A1、E1；§已確認決議 Q24
- 規格 01-01 §業務流程「用 Google 帳號登入」A1、E2；§規格 › 用 Google 帳號登入 第 4、5 條；§卡控機制 2 列；§邊界情況 2 列；§已確認決議 Q18
- 規格 06-02 §稽核事件與保存期限 第 4、6 條；規格 06-01 §異動紀錄
- `docs/specs/01-account/index.mdx` §Logic Flow 分段四（PR #965 已補更換路徑）
- Issue #953 本文「實作」段、維護者裁定留言（Q1–Q6）、Ready gate 留言（差異 artifact 已核可）
- `docs/development/adr/004-auth-and-security.mdx` D5
- 上游待決問題：system-analysis 待決問題 1–7（全部已決；4、6 為主 session 技術決定 T1、T2）；system-design §技術決定 D1–D10（sd 提案，待 clarification 覆核）

## Impact

- **後端（`backend/app/modules/account/`）**：新增 `router/google_link.py`（兩個新 handler，既有兩個連結 handler 從 `router/profile.py` 原封搬入，D7）、`service/google_change.py`、`service/google_change_mail.py`、`service/google_audit.py`；修改 `service/google_flow.py`（用途 `change`、`change.` 前綴、`recorded_email`）、`service/google_link.py`、`service/google.py`（寫稽核紀錄）、`service/errors.py`（兩個錯誤）、`schemas/profile.py`（兩個 request）、`router/__init__.py`。`backend/app/core/audit_registry.py` 加 `user.google_linked`、`user.google_changed` 兩筆登錄；`backend/app/i18n/{zh-TW,en}/messages.json` 加兩個訊息鍵。`account/repository/account_changes.py` 的 `ACCOUNT_CHANGE_ACTIONS` 不得加入新動作。沒有跨業務模組取用，不需新增 `ignore_imports`。
- **API 契約**：`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 與 `frontend/src/api/generated/` 重新產生（多兩個端點）。
- **前端（`frontend/src/features/account-profile/google-link/`）**：`google-link-section.tsx`（`LinkedState` 加更換按鈕與無密碼提示、兩種一次性橫幅）、`google-link-confirmation.tsx`（`purpose` prop）、`use-google-link.ts`、`use-google-link-notice.ts`；Google 回程頁的分流邏輯 `frontend/src/features/auth/google-callback-handler.tsx`（`pages/google-callback/google-callback-page.tsx` 只掛上它）依 `state` 前綴 `change.` 分流；`frontend/src/lib/i18n/locales/{zh-TW,en}/profile.json` 加五個鍵。路由不新增，不新增共用元件，不動 `frontend/src/components/`。
- **資料**：沒有表、欄位、索引或限制異動，沒有 Alembic migration，ER 不變；`audit_events` 多兩種 `action` 值。
- **寄信**：沿用 `app.mail` 的 `MailService.enqueue` 與既有 `send_mail` 工作（T1），新增一種通知信。
- **常駐文件**（規劃階段已由 sd、ui-ux 先改，標「規劃，待實作後校正」，由實作角色在自己的 task 內依實作校正）：`docs/diagrams/architecture/backend-modules.mdx`（account 端點、分層、service 檔案表、Class 圖、主要情境、core 稽核動作）、`error-codes.mdx`（兩個新碼、既有碼的端點欄與流程用途、個人設定端點數）、`endpoint-authorization.mdx`（兩個新端點、端點數三十三 → 三十五、既有兩個端點的出處改 `router/google_link.py`）、`frontend-routes.mdx`（`ProfilePage` 與 `/account/google/callback` 列）、`data-table-dictionary.mdx`（`users` 寫入者敘述）。
- **ADR**：`docs/development/adr/004-auth-and-security.mdx` D5 整段改寫，含背景理由與「什麼情況要重新討論」：自動綁定只限還沒連結 Google 的帳號、第一次連結清本地密碼而更換不清（主 session 技術決定 T2，system-analysis 待決問題 6）。
- **驗收追蹤**：`scenario-ledger.json` 中 `01-04-S64`、`01-01-S26` 既有紀錄的說明文字隨 Then 改寫由驗收角色確認；`docs/specs/01-account/index.mdx` 的規格一覽實作進度由 ops 依驗收結果回寫。
- **測試**：後端 SQLite 與 PostgreSQL 雙資料庫、前端單元與元件測試、E2E；`01-04-S168` 需負向測試證明兩種新動作不出現在使用者管理的異動紀錄。
- **測試集答案**：這些路徑只讀寫 `users`、`account_session`、`account_email_change_request`、`audit_events`，回應、稽核紀錄與通知信都不含任務、標記或答案資料（Hard Rule 6）；行為不涉及任務類型（Hard Rule 5）。
