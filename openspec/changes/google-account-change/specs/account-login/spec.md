## MODIFIED Requirements

### Requirement: Google 登入只登入或連結既有帳號

完成 Google 登入時，系統 SHALL 先找已連結這個 Google 帳號的帳號，不看 Email 是否相同；沒有時，若 Google 回報 Email 已驗證且有 Email 相同、啟用中、未匿名化、**還沒連結任何 Google 帳號**的既有帳號，SHALL 自動連結並登入（停用、已匿名化或已連結另一個 Google 帳號的不連結），不另外通知。被別的帳號換掉的舊 Google 帳號 SHALL 照同一條規則處理，系統 MUST NOT 另外記得它曾連結過哪個帳號。成功回 `201`，`data` 欄位同 Email 與密碼登入，`user.avatarUrl` 只屬於登入者。Google 登入 MUST NOT 建立帳號。

來源：規格 01-01 §用 Google 帳號登入 第 2、5 條；§業務流程「用 Google 帳號登入」A1；§卡控機制；§邊界情況「剛在個人設定把連結更換掉的舊 Google 帳號，它的 Email 與平台上另一個還沒連結 Google 帳號的帳號相同」；§已確認決議 Q11、Q18；規格 01-04 §連結 Google 帳號 第 13 條、§已確認決議 Q60；規格 01-05 §沒有本地密碼的帳號 第 1、4 條、§四種改動讓所有裝置重新登入、§已確認決議 Q18；ADR-004 D5；Scenario「已連結 Google 的帳號 Email 不同仍能登入」「Google 登入自動連結既有帳號」（01-01-S26）、「換掉的舊 Google 帳號自動連結到另一個帳號」（01-01-S56）、「舊的 Google 帳號自動連結到 Email 相同的另一個帳號」（01-04-S170）。

#### Scenario: 已連結 Google 的帳號 Email 不同仍能登入

- **WHEN** 某個帳號已連結這個 Google 帳號，平台上的 Email 與 Google 回報的 Email 不同，使用者以這個 Google 帳號完成登入
- **THEN** 系統回覆 `201`，`data.user.email` 是平台上的 Email，畫面前往落點

#### Scenario: Google 登入自動連結既有帳號

- **WHEN** 平台上有 Email 相同、還沒連結過 Google 的啟用帳號，Google 回報這個 Email 已驗證，使用者以這個 Google 帳號完成登入
- **THEN** 系統回覆 `201`，畫面前往落點，沒有顯示任何連結的通知
- **AND** 之後以這個帳號原本的 Email 與密碼送出登入，回覆 `401 ACCOUNT_INVALID_CREDENTIALS`

#### Scenario: 自動連結讓這個帳號其他裝置的登入狀態失效

- **WHEN** 上一個 Scenario 的帳號在另一台裝置 B 已登入著，這一台以 Google 自動連結並登入
- **THEN** B 下一次送出 `GET /api/v1/current-session` 回覆 `401 AUTH_REQUIRED`，B 延續登入狀態回覆 `401 ACCOUNT_SESSION_INVALID`
- **AND** 這一台剛開始的登入狀態可以通行

#### Scenario: 停用的同 Email 帳號不會被自動連結

- **WHEN** 平台上有 Email 相同、還沒連結過 Google、但已停用的帳號，Google 回報這個 Email 已驗證，使用者以這個 Google 帳號完成登入
- **THEN** 系統回覆 `401 ACCOUNT_GOOGLE_REJECTED`
- **AND** 該帳號的 Google 連結仍為空，本地密碼沒有被清掉

#### Scenario: Google 登入不建立帳號

- **WHEN** 任一次 Google 登入完成（成功或被拒）
- **THEN** 帳號總數與完成前相同

#### Scenario: 兩種登入取得同一張已儲存的頭像

- **WHEN** 有自訂頭像、可用本地密碼或已連結 Google 登入的同一帳號，分別由兩條路徑成功登入
- **THEN** 兩者的 `data.user` 恰好為 id、name、email、role、avatarUrl 五欄，最後一欄為此人的同一個目前版本網址；沒有檔名、檔案儲存鍵或任務資料。

來源：01-04「上傳頭像後側欄立刻更新」、01-01 §用 Google 帳號登入。

#### Scenario: 換掉的舊 Google 帳號自動連結到另一個帳號

- **WHEN** 帳號 A 在個人設定把 Google 帳號甲換成乙；帳號 B 的 Email 與甲回報的 Email 相同、啟用中、還沒連結 Google 帳號，Google 回報甲的 Email 已驗證，使用者用 Google 帳號甲完成登入
- **THEN** `POST /api/v1/google-sessions` 回覆 `201`，`data.user.id` 是帳號 B，畫面前往儀表板
- **AND** 之後以甲登入進入的是 B；帳號 A 仍連結乙，以乙登入進入的是 A

#### Scenario: 舊的 Google 帳號自動連結到 Email 相同的另一個帳號

- **WHEN** 帳號 A 已從 Google 帳號甲更換成 Google 帳號乙；平台上另一個帳號 B 的 Email 與甲相同、還沒連結 Google 帳號，Google 回報甲的 Email 已驗證，使用者用 Google 帳號甲登入
- **THEN** 甲自動連結到帳號 B，回應 `data.user.id` 是 B
- **AND** 帳號 A 的 Google 連結仍是乙、本地密碼與登入狀態沒有因這次登入而改變

### Requirement: Google 登入被拒一律同一句

沒有帳號連結這個 Google 帳號且（沒有 Email 相同的既有帳號，或 Google 回報 Email 未驗證，或 Email 相同的帳號已連結另一個 Google 帳號，含原本連結的帳號已被刪除、連結隨刪除解除，以及剛在個人設定被換掉的舊 Google 帳號），或對應的帳號已停用、已匿名化時，系統 SHALL 一律回 `401 ACCOUNT_GOOGLE_REJECTED`、同一句 `message`，不建立帳號、不設登入憑證，Email 相同的那個帳號 MUST 不變；畫面 SHALL 回到登入頁，以錯誤橫幅顯示同一句，不導向註冊，也不因有沒有設定寄信服務而換句子。

來源：規格 01-01 §用 Google 帳號登入 第 4 條、§業務流程「用 Google 帳號登入」E2、§卡控機制、§邊界情況、§已確認決議 Q12、Q18；規格 01-04 §連結 Google 帳號 第 13 條、§邊界情況「更換 Google 帳號成功後用舊的 Google 帳號登入」；規格 01-05 §已確認決議 Q18；Scenario「Google 帳號沒有對應的平台帳號」「Google 回報 Email 未驗證」「沒有設定寄信服務時 Google 沒有對應帳號仍是同一句」「停用的帳號用 Google 登入」「匿名化的帳號用 Google 登入」（01-01-S28）、「已連結另一個 Google 帳號時不自動連結」（01-01-S54）、「更換 Google 帳號後舊的不能登入」（01-04-S145）；規格 06-01 §刪除帳號 條下註、Q19；Scenario 06-01-S89。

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

#### Scenario: 已連結另一個 Google 帳號時不自動連結

- **WHEN** 帳號已連結 Google 帳號乙、有本地密碼，在裝置 A 登入著；Google 帳號甲回報的 Email 與這個帳號的 Email 相同、Google 回報已驗證，甲沒有連結任何帳號，使用者用 Google 帳號甲完成登入
- **THEN** 回覆與「Google 帳號沒有對應的平台帳號」相同的碼與同一句，沒有設定任何登入 cookie，畫面回到 `/account/login` 並顯示「無法用這個 Google 帳號登入。需要帳號的話，請聯絡系統管理員邀請你。」
- **AND** 這個帳號仍連結乙、本地密碼仍可登入，A 下一次送出 `GET /api/v1/current-session` 回覆 `200`，沒有寫任何連結的稽核紀錄

#### Scenario: 更換 Google 帳號後舊的不能登入

- **WHEN** 帳號已從 Google 帳號甲更換成 Google 帳號乙；甲回報的 Email 與這個帳號的 Email 相同、已驗證，平台上沒有另一個 Email 與甲相同、還沒連結 Google 帳號的帳號，使用者用 Google 帳號甲完成登入
- **THEN** 回覆與「Google 帳號沒有對應的平台帳號」相同的碼與同一句，畫面顯示「無法用這個 Google 帳號登入。需要帳號的話，請聯絡系統管理員邀請你。」
- **AND** 這個帳號仍連結乙

#### Scenario: 被拒的回應不帶原因

- **WHEN** 分別以上述五種情況與「已連結另一個 Google 帳號時不自動連結」完成 Google 登入，取得六個回應 body
- **THEN** 六個回應的 `code` 與 `message` 都相同，`data` 與 `errors` 為 `null`，都不含任何 Email 或帳號識別碼

## ADDED Requirements

### Requirement: Google 登入自動連結寫稽核紀錄

Google 登入走自動連結成功時，系統 SHALL 在同一件事裡寫一筆動作為 `user.google_linked` 的稽核紀錄：操作者與對象都是被連結的帳號、操作者角色是那個帳號當下的系統角色、之前的 Google 帳號 Email 為空、之後是這次 Google 回報的 Email（標為個資）。已連結帳號的一般 Google 登入與被拒的登入 MUST NOT 寫這種紀錄；登入回應 MUST 不提示連結發生過。

來源：規格 01-01 §用 Google 帳號登入 第 5 條、§業務流程「用 Google 帳號登入」A1、§卡控機制；規格 01-04 §連結 Google 帳號 第 17 條、§已確認決議 Q57；規格 06-02 §稽核事件與保存期限 第 4、6 條；Scenario「Google 登入自動連結寫稽核紀錄」（01-01-S55）；`api-contract.md` §createGoogleSession（修改行為）。

#### Scenario: Google 登入自動連結寫稽核紀錄

- **WHEN** 平台上有 Email 為 `amy@example.com`、還沒連結過 Google 的啟用帳號，Google 回報 `amy@example.com` 已驗證，使用者用這個 Google 帳號完成登入
- **THEN** `POST /api/v1/google-sessions` 回覆 `201`，回應 `data` 的欄位與一般登入相同、不含任何連結資訊
- **AND** 稽核紀錄恰好多一筆：動作 `user.google_linked`、操作者與對象都是這個帳號、時間等於這次登入的時刻、之前的 Google 帳號 Email 為空、之後為 `amy@example.com`

#### Scenario: 已連結帳號的一般 Google 登入不寫連結紀錄

- **WHEN** 已連結這個 Google 帳號的帳號以它完成登入
- **THEN** `POST /api/v1/google-sessions` 回覆 `201`，動作為 `user.google_linked` 或 `user.google_changed` 的稽核紀錄筆數與登入前相同

### Requirement: 更換用途的 Google 流程不能拿來登入

從個人設定開始的更換流程 SHALL 只能用來完成更換：拿它的流程 cookie 與 `state` 完成 Google 登入時，系統 SHALL 回 `400 ACCOUNT_GOOGLE_FLOW_INVALID`、清掉流程 cookie、不登入也不連結。登入流程發出的 `state` MUST NOT 以 `change.` 開頭。

來源：規格 01-04 §連結 Google 帳號 第 11、16 條；`api-contract.md` §createGoogleSession（修改行為）Request、§共用約定 `state` 的形狀；`system-design.md` §技術決定 D1。

#### Scenario: 更換用途的流程不能拿來登入

- **WHEN** 已連結 Google、有本地密碼的使用者從個人設定開始更換，取得流程 cookie 與以 `change.` 開頭的 `state`，呼叫端以同一組 cookie、`state` 與 Google 回傳的 `code` 送出 `POST /api/v1/google-sessions`
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_FLOW_INVALID"`，回應清掉 `__Host-ls_oidc`，沒有設定任何新的登入憑證 cookie，帳號連結的 Google 帳號沒有變

#### Scenario: 登入流程的 state 不帶更換前綴

- **WHEN** 部署有設定 Google，未登入的訪客送出 `GET /api/v1/google-authorization`
- **THEN** `data.authorizationUrl` 的 `state` 不以 `change.` 開頭
