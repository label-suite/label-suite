# Spec Delta

<!-- 兩條都以主規格為底，2026-12-24 比過。第二條與它第一個 Scenario 的名稱照主規格保留，名稱裡的「唯一」已不成立；#1280 會把這一條換成通用的寫法。 -->

## MODIFIED Requirements

### Requirement: 只有通用錯誤說明附上追蹤碼

是否附上追蹤碼那一行 SHALL 只看兩件事：畫面顯示的是原規格的通用錯誤說明，且那次失敗帶有追蹤碼；MUST NOT 以 HTTP 狀態碼判斷，所以非 `5xx` 的失敗只要原規格讓畫面顯示通用說明，也照樣附上。原規格自己定義的其他說明（欄位錯誤、帳號或密碼錯誤、太頻繁、Email 已存在、寫入衝突、找不到帳號、Google 帳號沒有通過等）MUST NOT 附上這一行；無權限與找不到的整頁畫面也 MUST NOT 附上。例外只有兩處，見 Requirement「設定密碼信寄送失敗的提示是例外」。

來源：規格 07-01 §卡控機制「畫面顯示『平台暫時沒有回應』這類通用錯誤，而這次失敗帶有追蹤碼」；§已確認決議 Q26；規格 01-04 §已確認決議 Q9、Scenario 01-04-S104「同時送出造成的寫入失敗」；proposal §What Changes「觸發條件不限 5xx」（T1）。

#### Scenario: 帳號或密碼錯誤不附追蹤碼

- **WHEN** `POST /api/v1/sessions` 回覆 `401`，`code` 為 `ACCOUNT_INVALID_CREDENTIALS`、`traceId` 為 `9c1d7e2a`
- **THEN** 畫面顯示「帳號或密碼錯誤，請再試一次」，畫面上沒有「追蹤碼」字樣、`9c1d7e2a` 與「複製」按鈕

#### Scenario: 非 5xx 的失敗顯示通用說明時也附上追蹤碼

- **WHEN** 已登入的使用者在 `/account/profile` 的密碼設定區塊送出，`PUT /api/v1/current-password` 回覆 `409`，`code` 為 `ACCOUNT_UPDATE_CONFLICT`、`traceId` 為 `9c1d7e2a`
- **THEN** 密碼設定區塊顯示「平台暫時沒有回應，請稍後再試。」，下方一行為「追蹤碼：9c1d7e2a」與「複製」按鈕

#### Scenario: 欄位錯誤不附追蹤碼

- **WHEN** 已登入的使用者在 `/account/profile` 儲存個人資料，`PATCH /api/v1/current-profile` 回覆 `422`，`errors` 指出姓名欄有誤、`traceId` 為 `9c1d7e2a`
- **THEN** 姓名欄下方顯示該欄的錯誤，區塊內與欄位下方都沒有「追蹤碼」字樣與「複製」按鈕

#### Scenario: 使用者管理頁原規格自己的提示不附追蹤碼

- **WHEN** 系統管理員在 `/admin/user-management` 停用一個帳號，`PUT /api/v1/users/{userId}/account-status` 回覆 `409`，`code` 為 `ACCOUNT_UPDATE_CONFLICT`、`traceId` 為 `9c1d7e2a`
- **THEN** 跳出的提示顯示「這次的變更沒有儲存」與「同一時間有其他變更正在進行。列表已重新整理，請確認後再試一次。」，提示內沒有「追蹤碼」字樣與「複製」按鈕

#### Scenario: 無權限與找不到的畫面不附追蹤碼

- **WHEN** 頁面讀取一筆資料回覆 `404`，body 為 `{"success": false, "code": "NOT_FOUND", "message": "找不到指定的資源", "data": null, "timestamp": "2026-12-06T08:00:00.000Z", "traceId": "9c1d7e2a", "errors": null}`，頁面畫出找不到的畫面；另一次回覆 `403` 畫出無權限的畫面
- **THEN** 兩種畫面上都沒有「追蹤碼」字樣、`9c1d7e2a` 與「複製」按鈕

### Requirement: 設定密碼信寄送失敗的提示是例外

使用者管理頁「設定密碼信寄送失敗」的錯誤提示（`ACCOUNT_SETUP_MAIL_FAILED`）不是通用說明，但屬於維護者核可的 23 處，那次失敗帶有追蹤碼時 SHALL 照樣附上追蹤碼那一行。標記工作區存草稿或送出而不確定有沒有存入時的那一句（規格 04-02 §儲存草稿與提交 第 13 條）也一樣：那次失敗帶有追蹤碼時 SHALL 附上，沒有追蹤碼時 MUST NOT 有那一行。「只有通用錯誤說明附上追蹤碼」的例外只有這兩處，其他非通用說明 MUST NOT 依此比照。

來源：Issue #941 2026-12-06 檢查點（維護者核可的 23 處範圍含設定密碼信寄送失敗）；error-trace-id `ui-design.md` 待決 2、`clarification.md` §交給後續產出「T1 的寫法」；規格 06-01 驗收 06-01-S27、S47；規格 07-01 §已確認決議 Q26「全站各種錯誤呈現都用同一行」；規格 04-02 §儲存草稿與提交 第 13 條；#1317（主 session 2026-12-24 依維護者的授權裁定）。

#### Scenario: 設定密碼信寄送失敗是唯一不看通用說明的例外

- **WHEN** 系統管理員在 `/admin/user-management` 重發設定密碼信，`POST /api/v1/users/{userId}/password-setup-mails` 回覆 `503`，`code` 為 `ACCOUNT_SETUP_MAIL_FAILED`、`message` 為「設定密碼信寄送失敗」、`traceId` 為 `9c1d7e2a`
- **THEN** 錯誤提示的標題是「設定密碼信寄送失敗」（不是通用說明），提示內最後一列仍是「追蹤碼：9c1d7e2a」與「複製」按鈕

#### Scenario: 不確定有沒有存入時附上追蹤碼

- **WHEN** 標記員在標記工作區按「儲存草稿」，中文與英文介面各做一次：(1) `PUT …/annotation-draft` 回覆 `500`、`traceId` 為 `9c1d7e2a`；(2) 沒有收到任何回應。按「送出標記」時也各做一次
- **THEN** 每一次的通知都是「沒有收到回應，不確定有沒有存入。你填的內容還在，請再按一次。」（英文 `No response, so it may not have been saved. Your input is still here. Please try again.`），不自動消失，內容還在
- **AND** (1) 那一句下方是「追蹤碼：9c1d7e2a」（英文 `Trace ID: 9c1d7e2a`）與「複製」（英文 `Copy`），句子裡沒有追蹤碼；(2) 沒有那一行，也沒有「複製」
