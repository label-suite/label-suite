# Spec Delta

## MODIFIED Requirements

### Requirement: Google 登入被拒一律同一句

沒有帳號連結這個 Google 帳號且（沒有 Email 相同的既有帳號，或 Google 回報 Email 未驗證，含原本連結的帳號已被刪除、連結隨刪除解除），或對應的帳號已停用、已匿名化時，系統 SHALL 一律回 `401 ACCOUNT_GOOGLE_REJECTED`、同一句 `message`，不建立帳號、不設登入憑證；畫面 SHALL 回到登入頁，以錯誤橫幅顯示同一句，不導向註冊，也不因有沒有設定寄信服務而換句子。

來源：規格 01-01 §用 Google 帳號登入 第 4 條、§卡控機制、§邊界情況、§已確認決議 Q12；規格 01-05 §已確認決議 Q18；Scenario「Google 帳號沒有對應的平台帳號」「Google 回報 Email 未驗證」「沒有設定寄信服務時 Google 沒有對應帳號仍是同一句」「停用的帳號用 Google 登入」「匿名化的帳號用 Google 登入」（01-01-S28）；規格 06-01 §刪除帳號 條下註、Q19；Scenario 06-01-S89。

#### Scenario: Google 帳號沒有對應的平台帳號

- **WHEN** 沒有任何帳號連結這個 Google 帳號，平台上也沒有 Email 相同的既有帳號，使用者以這個 Google 帳號完成登入
- **THEN** 系統回覆 `401`、`code` 為 `"ACCOUNT_GOOGLE_REJECTED"`，沒有建立任何帳號
- **AND** 畫面回到 `/account/login`，錯誤橫幅顯示「無法用這個 Google 帳號登入。需要帳號的話，請聯絡系統管理員邀請你。」，沒有導向註冊頁

#### Scenario: Google 回報 Email 未驗證

- **WHEN** 沒有任何帳號連結這個 Google 帳號，平台上有 Email 相同的帳號，但 Google 回報這個 Email 沒有驗證
- **THEN** 回覆與「Google 帳號沒有對應的平台帳號」相同的碼與同一句，畫面沒有任何文字說明是未驗證，該帳號沒有被連結

#### Scenario: 沒有設定寄信服務時 Google 沒有對應帳號仍是同一句

- **WHEN** 這個部署沒有設定寄信服務，沒有任何帳號連結這個 Google 帳號，平台上也沒有 Email 相同的既有帳號，使用者以這個 Google 帳號完成登入
- **THEN** 畫面顯示同一句「無法用這個 Google 帳號登入。需要帳號的話，請聯絡系統管理員邀請你。」，沒有提到註冊

#### Scenario: 停用的帳號用 Google 登入

- **WHEN** 已連結這個 Google 帳號的帳號是停用中的，使用者以這個 Google 帳號完成登入
- **THEN** 回覆與「Google 帳號沒有對應的平台帳號」相同的碼與同一句，沒有進入平台

#### Scenario: 匿名化的帳號用 Google 登入

- **WHEN** 原本連結這個 Google 帳號的帳號 B 已被系統管理員刪除、連結隨刪除解除，平台上沒有其他帳號連結它、也沒有 Email 與它相同的帳號，使用者以這個 Google 帳號完成登入
- **THEN** 回覆與「Google 帳號沒有對應的平台帳號」相同的碼與同一句，沒有進入平台，也沒有登入成 B
- **AND** 沒有建立任何帳號，B 仍沒有連結任何 Google 帳號

#### Scenario: 被拒的回應不帶原因

- **WHEN** 分別以上述五種情況完成 Google 登入，取得五個回應 body
- **THEN** 五個回應的 `code` 與 `message` 都相同，`data` 與 `errors` 為 `null`，都不含任何 Email 或帳號識別碼
