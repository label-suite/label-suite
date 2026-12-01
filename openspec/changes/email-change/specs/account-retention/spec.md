# Spec Delta

## MODIFIED Requirements

### Requirement: 清除工作登記為每日工作且不經 API

登入狀態紀錄、延續憑證、註冊申請、重設密碼申請、待驗證的 Email 變更五支清除 SHALL 各自登記為每日工作，由每日觸發或部署者的立即觸發指令執行；任何角色 MUST NOT 經由 API 觸發、查詢或看到它們的結果。每支清除的執行紀錄 SHALL 只含工作名稱、結果、數量與是否做完，MUST NOT 含任何識別碼、Email 或來源網路位址。

來源：ADR-008 D11；既有 capability `daily-scheduler`「功能登記每日工作不必改排程核心」「每日排程不經 API，任何角色都無法觸發或查看」；backend-agent-rules B9；`api-contract.md` 開頭「每日清除沒有 HTTP 介面」；email-change `system-design.md` D14。

#### Scenario: 四支清除都登記為每日工作

- **WHEN** 列出已登記的每日工作
- **THEN** 清單包含 `purge_login_sessions`、`purge_refresh_tokens`、`purge_registration_requests`、`purge_password_reset_requests`、`purge_email_change_requests` 五支

#### Scenario: 沒有觸發或查看清除的端點

- **WHEN** 讀取匯出的 OpenAPI 文件
- **THEN** 沒有任何操作的路徑、參數或回應欄位能觸發、查詢或回報這五支清除

#### Scenario: 清除的執行紀錄不含個資

- **WHEN** 有 2 筆結束滿 13 個月且沒被引用、帶有登入來源資訊的登入狀態，以每日工作執行登入狀態紀錄的清除並正常跑完
- **THEN** 這支清除寫出一行紀錄，含工作名稱、刪除筆數 2、清除個資筆數 0 與已做完
- **AND** 紀錄不含任何登入狀態或帳號的識別碼、Email 或來源網路位址

#### Scenario: 清除個資的筆數寫進執行紀錄

- **WHEN** 一次登入狀態紀錄的清除結果為刪除 2 筆、只清登入來源資訊 1 筆、已做完，依這個結果產生執行紀錄的那一行
- **THEN** 那一行含工作名稱、刪除筆數 2、清除個資筆數 1 與已做完，且只有這幾個欄位與批次數

## ADDED Requirements

### Requirement: 過期的待驗證 Email 變更每天清除

待驗證 Email 變更的清除 SHALL 每天執行一次，刪除到期時間不晚於執行當下的待驗證變更；還沒到期的 MUST NOT 被刪除。清除分批確認、可重跑，執行紀錄不含新 Email 或帳號識別碼。

來源：資料表字典 `data-table-dictionary.mdx`「Email 變更申請」保留欄；規格 01-04 §換 Email 條下註「驗證連結在 30 分鐘內有效」；email-change `system-design.md` D14。

#### Scenario: 只刪已過期的待驗證變更

- **WHEN** 有 3 筆待驗證 Email 變更，到期時間分別是 1 小時前、恰好現在、10 分鐘後，執行 `purge_email_change_requests`
- **THEN** 前兩筆被刪除，第三筆還在，執行紀錄的刪除筆數為 2，紀錄不含任何 Email 或帳號識別碼

#### Scenario: 待驗證變更的清除重跑結果相同

- **WHEN** 同一天再執行一次 `purge_email_change_requests`
- **THEN** 不報錯，刪除筆數為 0，還沒到期的那一筆仍在
