## MODIFIED Requirements

### Requirement: 操作識別名撞名時拒絕啟動與匯出

系統 SHALL 在組裝完所有路由後檢查操作識別名是否全專案唯一；有重複時服務 MUST 拒絕啟動、匯出指令 MUST 以非零狀態結束且不寫出檔案，錯誤訊息 MUST 指出撞名的識別名與相關路由。路由集合在組裝後又變動時（例如之後才掛上的路由），第一次產生 API 文件前 MUST 對變動後的完整路由集合重新檢查；任何省略重複工作的做法 MUST NOT 讓路由集合不同的 app 繼承先前的通過結論，撞名的失敗結果 MUST NOT 被保留成之後的通過。這個保證 MUST NOT 有任何可由環境變數、設定或啟動參數關閉的途徑。

來源：api-agent-rules A1、clarification §不需維護者決定的結論（N1）；issue #1039 第 4 項方案 C 風險欄（「要保留『重複 operationId 讓啟動失敗』的保證」）。

#### Scenario: 操作識別名撞名時啟動失敗

- **WHEN** 兩個模組各宣告一條會產生相同識別名（例 `getItem`）的路由，然後啟動服務或執行匯出指令
- **THEN** 啟動失敗、匯出指令以非零狀態結束且沒有寫出檔案
- **AND** 錯誤訊息含 `getItem` 與兩條路由的路徑

#### Scenario: 同一行程先建過沒有撞名的 app，之後撞名的 app 仍啟動失敗

- **WHEN** 同一個行程內先成功建立一個沒有撞名的 app，再以多一條會與既有路由撞名的路由（例 `getItem`）組裝另一個 app
- **THEN** 第二個 app 的組裝失敗，錯誤訊息含 `getItem` 與兩條路由的路徑

#### Scenario: 組裝後才掛上的撞名路由在產生 API 文件時被擋下

- **WHEN** app 已成功組裝，之後再掛上一個會與既有路由撞名的路由器，然後產生 API 文件
- **THEN** 產生失敗，錯誤訊息含 `getItem` 與兩條路由的路徑

#### Scenario: 組裝後才掛上無撞名的路由不被舊結論誤擋

- **WHEN** 同一個行程內先建立一個 app，另一個 app 在組裝後掛上無撞名的測試路由器（例如 `/api/v1/probe`），然後產生 API 文件
- **THEN** 產生成功，且文件含該測試路由的操作識別名

#### Scenario: 撞名的失敗不會變成之後的通過

- **WHEN** 同一行程內，以相同的撞名路由集合連續組裝 app 兩次
- **THEN** 兩次都失敗，且兩次的錯誤訊息都含 `getItem` 與兩條路由的路徑

#### Scenario: 沒有關閉檢查的途徑

- **WHEN** 行程環境設定了名稱含 `OPERATION_ID`、`OPENAPI` 或 `SKIP` 的環境變數（例 `SKIP_OPERATION_ID_CHECK=1`），然後以撞名的路由集合組裝 app
- **THEN** 組裝仍失敗，錯誤訊息含 `getItem`
