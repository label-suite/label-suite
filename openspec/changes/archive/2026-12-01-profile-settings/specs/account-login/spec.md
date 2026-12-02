# Spec Delta

## MODIFIED Requirements

### Requirement: Google 驗證沒通過時安靜回到登入頁

登入用途的回程（`state` 不以 `link.` 開頭）時，使用者在 Google 那一側取消或驗證沒通過、流程 cookie 不在或過期、`state` 不符，或授權碼換不到有效身分時，畫面 SHALL 回到登入頁、不顯示錯誤，使用者可以改用 Email 與密碼登入；流程中的後端回應為 `400 ACCOUNT_GOOGLE_FLOW_INVALID`，並清掉流程 cookie。

來源：規格 01-01 §業務流程「用 Google 帳號登入」E1；Scenario「Google 驗證沒通過回到登入頁」；ADR-004 D4；issue #809；agent-rules R4、R1（本次只新增三個以時間控制的 Scenario，要求本身不變）；profile-settings `api-contract.md` §createGoogleSession（修改行為）、§createGoogleLinkAuthorization 回程頁的分流；`system-design.md` D3。

#### Scenario: Google 驗證沒通過回到登入頁

- **WHEN** 使用者在 Google 那一側取消，Google 帶著 `error` 與不以 `link.` 開頭的 `state` 回到 `/account/google/callback`
- **THEN** 畫面以取代歷史紀錄的方式回到 `/account/login`，沒有錯誤橫幅，沒有送出完成 Google 登入的請求

#### Scenario: state 不符時回 400

- **WHEN** 呼叫端送出 `POST /api/v1/google-sessions`，body 的 `state` 與流程 cookie 內的不同
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_FLOW_INVALID"`，回應清掉 `__Host-ls_oidc`，沒有設定任何登入憑證的 cookie

#### Scenario: 同一組回調只送出一次

- **WHEN** Google 帶著 `code` 與 `state` 回到 `/account/google/callback`，頁面被掛載兩次
- **THEN** 完成 Google 登入的請求只送出 1 次

#### Scenario: Google 登入流程在到期前完成

- **WHEN** 登入流程自簽發時起經過 599 秒（流程有效 600 秒），呼叫端送出 `POST /api/v1/google-sessions`，簽章、`state` 與其餘條件都正確
- **THEN** 系統不以流程過期拒絕這次請求

#### Scenario: Google 登入流程剛好到期即視為過期

- **WHEN** 登入流程自簽發時起剛好經過 600 秒（整數秒相同，不論當秒的小數部分），呼叫端送出 `POST /api/v1/google-sessions`，簽章與 `state` 都正確。簽發時刻與檢查時刻各自捨去小數、以整數秒比較，不是以實際經過的時間比較：簽發於 T.9 秒、檢查於 (T+600).1 秒，也算剛好到期
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_FLOW_INVALID"`，回應清掉 `__Host-ls_oidc`，沒有設定任何登入憑證的 cookie

#### Scenario: Google 登入流程過期

- **WHEN** 登入流程自簽發時起已超過 600 秒（例如 601 秒），呼叫端送出 `POST /api/v1/google-sessions`，簽章與 `state` 都正確
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_FLOW_INVALID"`，回應與簽章不符、`state` 不符的回應相同（不洩漏原因），回應清掉 `__Host-ls_oidc`

## ADDED Requirements

### Requirement: Google 登入時記下連結的 Google 帳號 Email

Google 登入成功時，系統 SHALL 把這次 Google 回報的 Email 記為該帳號連結的 Google 帳號 Email：已連結的帳號更新成這次的值，自動連結的帳號一併寫入；之後個人設定讀到的是最新那一個。登入的回應內容 MUST 不變。

來源：規格 01-04 §連結 Google 帳號 第 5 條、§資料欄位「連結的 Google 帳號」、§已確認決議 Q28；Scenario「用 Google 登入後顯示的 Email 跟著更新」（01-04-S71）；`api-contract.md` §createGoogleSession（修改行為）第 2 條。

#### Scenario: 用 Google 登入後顯示的 Email 跟著更新

- **WHEN** 帳號已連結某個 Google 帳號，個人設定原本顯示 `old.name@gmail.com`，那個 Google 帳號在 Google 那一側把 Email 換成 `new.name@gmail.com`，使用者以它完成 Google 登入後開啟個人設定頁
- **THEN** `POST /api/v1/google-sessions` 回覆 `201`，回應 `data` 的欄位與換 Email 前相同
- **AND** `GET /api/v1/current-profile` 的 `data.googleEmail` 為 `"new.name@gmail.com"`，Google 區塊顯示 `new.name@gmail.com`

#### Scenario: 自動連結時記下 Google 帳號的 Email

- **WHEN** 平台 Email 為 `amy@example.com`、還沒連結 Google 的帳號以 Google 回報已驗證的 `amy@example.com` 完成登入並自動連結
- **THEN** 之後 `GET /api/v1/current-profile` 的 `data.googleLinked` 為 `true`、`data.googleEmail` 為 `"amy@example.com"`

### Requirement: 連結用途的 Google 流程不能拿來登入

從個人設定開始的連結流程 SHALL 只能用來完成連結：拿它的流程 cookie 與 `state` 完成 Google 登入時，系統 SHALL 回 `400 ACCOUNT_GOOGLE_FLOW_INVALID`、清掉流程 cookie、不登入也不連結。登入流程發出的 `state` MUST NOT 以 `link.` 開頭。

來源：規格 01-04 §連結 Google 帳號 第 2、7 條；`api-contract.md` §createGoogleSession（修改行為）第 1 條、§createGoogleLinkAuthorization `state` 的形狀；`system-design.md` D3、T1。

#### Scenario: 連結用途的流程不能拿來登入

- **WHEN** 已登入的使用者從個人設定開始連結取得流程 cookie 與以 `link.` 開頭的 `state`，呼叫端以同一組 cookie、`state` 與 Google 回傳的 `code` 送出 `POST /api/v1/google-sessions`
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_FLOW_INVALID"`，回應清掉 `__Host-ls_oidc`，沒有設定任何新的登入憑證 cookie，帳號沒有連結 Google

#### Scenario: 登入流程的 state 不帶連結前綴

- **WHEN** 部署有設定 Google，未登入的訪客送出 `GET /api/v1/google-authorization`
- **THEN** `data.authorizationUrl` 的 `state` 不以 `link.` 開頭
