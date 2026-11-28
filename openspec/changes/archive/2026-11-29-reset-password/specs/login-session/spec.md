# Spec Delta

## ADDED Requirements

### Requirement: 用一次性連結設定密碼成功後所有裝置重新登入

重設的人或受邀者用一次性連結設定密碼成功時，系統 SHALL 讓這個帳號在每一台裝置的登入狀態都失效（含送出設定的這一台）：每一台的 access token 從下一個請求起不能通行，refresh token 不能延續。這次失效與密碼寫入在同一件事裡完成，MUST NOT 記成登出；設定的回應 MUST NOT 發出或清除任何 cookie。

來源：規格 01-05 §四種改動讓所有裝置重新登入（「密碼重設成功」與「受邀者用設定密碼連結設定密碼成功」兩列）、§業務流程「安全事件撤銷」A1、E1、§已確認決議 Q9；Scenario「密碼重設成功後所有裝置重新登入」「受邀者設定密碼成功後所有裝置重新登入」；規格 01-03 §已確認決議 Q4、Q15；reset-password clarification D8、D16。

#### Scenario: 密碼重設成功後所有裝置重新登入

- **WHEN** 帳號在裝置 A、B 兩台都登入著，使用者以重設連結設定密碼成功
- **THEN** A 與 B 下一次送出 `GET /api/v1/current-session` 都回覆 `401 AUTH_REQUIRED`，各自以 refresh token 送出延續也都被拒，兩台都被帶回 `/account/login`

#### Scenario: 受邀者設定密碼成功後所有裝置重新登入

- **WHEN** 受邀者的帳號已在另一台裝置用 Google 登入著，受邀者用設定密碼連結設定密碼成功
- **THEN** 那一台下一次送出 `GET /api/v1/current-session` 回覆 `401 AUTH_REQUIRED`，延續被拒，畫面被帶回 `/account/login`

#### Scenario: 設定成功的回應不碰 cookie

- **WHEN** 帶著同一個帳號有效登入 cookie 的呼叫端繞過畫面，以這個帳號的可用連結送出 `POST /api/v1/password-link-redemptions`
- **THEN** 回覆 `200`，回應沒有 `Set-Cookie`；同一組 cookie 下一次送出 `GET /api/v1/current-session` 回覆 `401 AUTH_REQUIRED`

#### Scenario: 連結不能用時登入狀態不變

- **WHEN** 帳號在裝置 A 登入著，有人以這個帳號已作廢的連結送出設定
- **THEN** 回覆 `400 ACCOUNT_LINK_UNUSABLE`，A 送出 `GET /api/v1/current-session` 仍回覆 `200`

## MODIFIED Requirements

### Requirement: 只有真正的登出才記成登出

只有可驗證的明確登出 SHALL 記下登出時間；自然到期、安全撤銷（疑似被盜用、Google 自動連結、用一次性連結設定密碼成功）與被同一台新註冊的帳號取代，都讓登入狀態失效，但 MUST NOT 記成登出。

來源：規格 01-05 §登出紀錄只記真正的登出 第 1–3 條、§四種改動讓所有裝置重新登入 第 4 條；Scenario「登入狀態自然到期不記成登出」「安全撤銷不記成登出」；規格 01-02 §已確認決議 Q15；self-register clarification D11；規格 01-05 §已確認決議 Q9；reset-password clarification D16。

#### Scenario: 登入狀態自然到期不記成登出

- **WHEN** 一段登入狀態因為超過閒置限制，在延續時被判定失效
- **THEN** 這段登入狀態被標成已失效，登出時間為空

#### Scenario: 安全撤銷不記成登出

- **WHEN** 一段登入狀態因為疑似被盜用而失效
- **THEN** 這段登入狀態被標成已失效，登出時間為空

#### Scenario: 被新註冊的帳號取代不記成登出

- **WHEN** 一段登入狀態因為同一台以驗證連結建立了新帳號而失效
- **THEN** 這段登入狀態被標成已失效，登出時間為空

#### Scenario: 用連結設定密碼撤銷的登入狀態不記成登出

- **WHEN** 一段登入狀態因為這個帳號用重設連結或設定密碼連結設定密碼成功而失效
- **THEN** 這段登入狀態被標成已失效，登出時間為空
