# Spec Delta

## ADDED Requirements

### Requirement: 用驗證連結建立帳號時開始的登入狀態與登入相同

`POST /api/v1/registration-verifications` 成功時開始的登入狀態 SHALL 與登入開始的登入狀態相同：三個 cookie 的名稱與屬性相同、記下開始時間、適用同樣的 90 天絕對上限與 7 天閒置限制，之後可照常延續與從這一台登出。回應 body MUST NOT 含任何 token。

來源：規格 01-02 §註冊成功 第 2 條、§已確認決議 Q2；規格 01-05 §一次登入是一段登入狀態；ADR-004 D1、D3；security-agent-rules S1、S2；`api-contract.md` §createRegistrationVerification Response。

#### Scenario: 驗證成功回應的 cookie 屬性

- **WHEN** 以可用的驗證連結權杖送出 `POST /api/v1/registration-verifications`
- **THEN** 回應的 `Set-Cookie` 有 `__Host-ls_at`、`__Host-ls_rt`、`__Host-ls_csrf` 三個，屬性與 `POST /api/v1/sessions` 成功時相同
- **AND** 回應 body 序列化後不含三個 cookie 的任何一個值

#### Scenario: 驗證開始的登入狀態可以延續與登出

- **WHEN** 以驗證成功拿到的 cookie 依序送出 `POST /api/v1/session-refreshes`（body `{}`）與 `DELETE /api/v1/current-session`
- **THEN** 延續回覆 `201`，登出回覆 `204`，這段登入狀態記有登出時間

### Requirement: 新註冊的帳號取代這一台原本的登入狀態

已登入的人在同一台以可用的驗證連結建立帳號時，系統 SHALL 讓這一台原本那段登入狀態失效，回應的三個 cookie 蓋掉舊的；同一帳號在其他裝置的登入狀態 MUST 不受影響。驗證失敗時這一台原本的登入狀態與 cookie MUST 不變。

來源：規格 01-02 §註冊成功 第 6 條、§已確認決議 Q15；規格 01-05 §登出紀錄只記真正的登出；clarification D11；`system-design.md` §點連結：步驟與交易 第 6 步。

#### Scenario: 原本的登入狀態被取代

- **WHEN** 帳號 A 在裝置 X 與裝置 Y 都登入著，裝置 X 帶著 A 的 cookie 以可用的驗證連結建立帳號 B
- **THEN** 驗證回覆 `201`，以 A 在裝置 X 原本的 cookie 送出 `GET /api/v1/current-session` 回覆 `401 AUTH_REQUIRED`
- **AND** 裝置 Y 送出 `GET /api/v1/current-session` 仍回覆 `200`，`data.user` 是 A

#### Scenario: 驗證失敗時原本的登入狀態不變

- **WHEN** 帳號 A 在裝置 X 登入著，裝置 X 以已作廢的權杖送出驗證
- **THEN** 驗證回覆 `400 ACCOUNT_LINK_UNUSABLE`、沒有 `Set-Cookie`，以 A 原本的 cookie 送出 `GET /api/v1/current-session` 仍回覆 `200`

## MODIFIED Requirements

### Requirement: 只有真正的登出才記成登出

只有可驗證的明確登出 SHALL 記下登出時間；自然到期、安全撤銷（疑似被盜用、Google 自動連結）與被同一台新註冊的帳號取代，都讓登入狀態失效，但 MUST NOT 記成登出。

來源：規格 01-05 §登出紀錄只記真正的登出 第 1–3 條；Scenario「登入狀態自然到期不記成登出」「安全撤銷不記成登出」；規格 01-02 §已確認決議 Q15；clarification D11。

#### Scenario: 登入狀態自然到期不記成登出

- **WHEN** 一段登入狀態因為超過閒置限制，在延續時被判定失效
- **THEN** 這段登入狀態被標成已失效，登出時間為空

#### Scenario: 安全撤銷不記成登出

- **WHEN** 一段登入狀態因為疑似被盜用而失效
- **THEN** 這段登入狀態被標成已失效，登出時間為空

#### Scenario: 被新註冊的帳號取代不記成登出

- **WHEN** 一段登入狀態因為同一台以驗證連結建立了新帳號而失效
- **THEN** 這段登入狀態被標成已失效，登出時間為空
