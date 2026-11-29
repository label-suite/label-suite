## MODIFIED Requirements

### Requirement: Google 驗證沒通過時安靜回到登入頁

使用者在 Google 那一側取消或驗證沒通過、流程 cookie 不在或過期、`state` 不符，或授權碼換不到有效身分時，畫面 SHALL 回到登入頁、不顯示錯誤，使用者可以改用 Email 與密碼登入；流程中的後端回應為 `400 ACCOUNT_GOOGLE_FLOW_INVALID`，並清掉流程 cookie。

來源：規格 01-01 §業務流程「用 Google 帳號登入」E1；Scenario「Google 驗證沒通過回到登入頁」；ADR-004 D4；issue #809；agent-rules R4、R1；clarification Q4（本次只新增三個以時間控制的 Scenario，要求本身不變）。

#### Scenario: Google 驗證沒通過回到登入頁

- **WHEN** 使用者在 Google 那一側取消，Google 帶著 `error` 回到 `/account/google/callback`
- **THEN** 畫面以取代歷史紀錄的方式回到 `/account/login`，沒有錯誤橫幅，沒有送出完成 Google 登入的請求

#### Scenario: state 不符時回 400

- **WHEN** 呼叫端送出 `POST /api/v1/google-sessions`，body 的 `state` 與流程 cookie 內的不同
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_FLOW_INVALID"`，回應清掉 `__Host-ls_oidc`，沒有設定任何登入憑證的 cookie

#### Scenario: 同一組回調只送出一次

- **WHEN** Google 帶著 `code` 與 `state` 回到 `/account/google/callback`，頁面被掛載兩次
- **THEN** 完成 Google 登入的請求只送出 1 次

#### Scenario: Google 登入流程在到期前完成

- **WHEN** 登入流程自簽發時起經過 599 秒（流程有效 600 秒），呼叫端送出 `POST /api/v1/google-sessions`，簽章、`state` 與其餘條件都正確
- **THEN** 系統不以流程過期拒絕，繼續向 Google 兌換授權碼並完成登入

#### Scenario: Google 登入流程剛好到期即視為過期

- **WHEN** 登入流程自簽發時起剛好經過 600 秒（整數秒相同，不論當秒的小數部分），呼叫端送出 `POST /api/v1/google-sessions`，簽章與 `state` 都正確
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_FLOW_INVALID"`，回應清掉 `__Host-ls_oidc`，沒有向 Google 兌換授權碼，沒有設定任何登入憑證的 cookie

#### Scenario: Google 登入流程過期

- **WHEN** 登入流程自簽發時起已超過 600 秒（例如 601 秒），呼叫端送出 `POST /api/v1/google-sessions`，簽章與 `state` 都正確
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_FLOW_INVALID"`，回應與簽章不符、`state` 不符的回應相同（不洩漏原因），回應清掉 `__Host-ls_oidc`，沒有向 Google 兌換授權碼
