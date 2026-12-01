# Spec Delta

## MODIFIED Requirements

### Requirement: 只有真正的登出才記成登出

只有可驗證的明確登出 SHALL 記下登出時間；自然到期、安全撤銷（疑似被盜用、Google 自動連結、用一次性連結設定密碼成功、在個人設定改密碼或補設密碼讓其他裝置失效、在個人設定連結 Google 帳號、換 Email 驗證成功）與被同一台新註冊的帳號取代，都讓登入狀態失效，但 MUST NOT 記成登出。

來源：規格 01-05 §登出紀錄只記真正的登出 第 1–3 條、§四種改動讓所有裝置重新登入 第 4 條；Scenario「登入狀態自然到期不記成登出」「安全撤銷不記成登出」；規格 01-02 §已確認決議 Q15；self-register clarification D11；規格 01-05 §已確認決議 Q9；reset-password clarification D16；規格 01-05 §帳號被改動時登入狀態失效；profile-settings `system-design.md` §關鍵情境「改密碼成功只踢掉其他裝置」「連結 Google 帳號後所有裝置重新登入」；規格 01-04 §換 Email 第 8 條。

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

#### Scenario: 在個人設定改密碼撤銷的登入狀態不記成登出

- **WHEN** 一段登入狀態因為同一帳號在另一台裝置從個人設定改密碼成功而失效
- **THEN** 這段登入狀態被標成已失效，登出時間為空；改密碼的那一段登入狀態沒有被標成失效

#### Scenario: 連結 Google 撤銷的登入狀態不記成登出

- **WHEN** 這個帳號的每一段登入狀態因為從個人設定連結 Google 帳號成功而失效
- **THEN** 每一段都被標成已失效，登出時間都為空

#### Scenario: 換 Email 撤銷的登入狀態不記成登出

- **WHEN** 這個帳號的每一段登入狀態因為換 Email 驗證成功而失效
- **THEN** 每一段都被標成已失效，登出時間都為空

## ADDED Requirements

### Requirement: 換 Email 驗證成功後所有裝置重新登入

換 Email 驗證成功時，系統 SHALL 讓被換 Email 的帳號在每一台裝置的登入狀態都失效（含點連結的這一台）：每一台的 access token 從下一個請求起不能通行，refresh token 不能延續。點連結的瀏覽器登入的是另一個帳號時，那個帳號的登入狀態 MUST NOT 受影響。

來源：規格 01-05 §帳號被改動時登入狀態失效（四種改動讓所有裝置重新登入）；規格 01-04 §換 Email 第 8 條、Q12、Q29、Q50；Scenario 01-05-S15。

#### Scenario: 換 Email 驗證成功後所有裝置重新登入

- **WHEN** 帳號在裝置 A、B 都登入著，在 A 點開有效的換 Email 驗證連結並成功
- **THEN** A 與 B 下一次送出 `GET /api/v1/current-session` 都回覆 `401 AUTH_REQUIRED`，各自延續都回覆 `401`
- **AND** 兩台都被帶回登入頁，以新 Email 重新登入回覆 `201`

#### Scenario: 另一個帳號的登入狀態不受換 Email 影響

- **WHEN** 瀏覽器 C 登入著帳號乙，在 C 點開帳號甲的有效換 Email 驗證連結並成功
- **THEN** 帳號乙在 C 的登入狀態沒有被標成失效，C 下一次送出 `GET /api/v1/current-session` 回覆 `200`

### Requirement: 換 Email 的各項後果全部生效或全部不生效

換 Email 驗證時，換掉 Email、刪掉待驗證變更、讓這個帳號還沒用過的一次性連結失效、讓所有登入狀態失效 SHALL 一起生效；過程中任何一步失敗時 MUST 全部回到原狀：Email 沒換、待驗證變更與它的連結仍可用、一次性連結仍可用、沒有任何一台裝置被踢掉。

來源：規格 01-05 §帳號被改動時登入狀態失效（這些改動要麼全部生效、要麼全部不生效）；規格 01-04 §換 Email 第 6 條、Q33、Q49；`api-contract.md` §createEmailChangeVerification Response。

#### Scenario: 撤銷登入狀態失敗時換 Email 整件事回到原狀

- **WHEN** 帳號在兩台裝置登入著、有一條還沒用的重設連結與一筆待驗證的 Email 變更，點連結時讓所有登入狀態失效那一步失敗
- **THEN** 換 Email 沒有完成：以原本的 Email 與密碼登入回覆 `201`、以新 Email 登入回覆 `401 ACCOUNT_INVALID_CREDENTIALS`，兩台的 `GET /api/v1/current-session` 都回覆 `200`，那條重設連結的檢查回覆 `200`，`GET /api/v1/current-profile` 的 `data.pendingEmailChange` 仍是那一筆
- **AND** 之後用同一個驗證連結再送一次，回覆 `204`，Email 換成新的
