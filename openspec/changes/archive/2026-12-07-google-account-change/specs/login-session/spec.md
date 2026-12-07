## MODIFIED Requirements

### Requirement: 只有真正的登出才記成登出

只有可驗證的明確登出 SHALL 記下登出時間；自然到期、安全撤銷（疑似被盜用、Google 自動連結、用一次性連結設定密碼成功、在個人設定改密碼或補設密碼讓其他裝置失效、在個人設定連結 Google 帳號或更換連結的 Google 帳號、換 Email 驗證成功）與被同一台新註冊的帳號取代，都讓登入狀態失效，但 MUST NOT 記成登出。

來源：規格 01-05 §登出紀錄只記真正的登出 第 1–3 條、§四種改動讓所有裝置重新登入 第 4 條（連結 Google 帳號那一列含更換）；Scenario「登入狀態自然到期不記成登出」「安全撤銷不記成登出」；規格 01-02 §已確認決議 Q15；self-register clarification D11；規格 01-05 §已確認決議 Q9、Q24；reset-password clarification D16；規格 01-05 §帳號被改動時登入狀態失效；profile-settings `system-design.md` §關鍵情境「改密碼成功只踢掉其他裝置」「連結 Google 帳號後所有裝置重新登入」；規格 01-04 §換 Email 第 8 條、§連結 Google 帳號 第 13 條。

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

#### Scenario: 更換 Google 帳號撤銷的登入狀態不記成登出

- **WHEN** 這個帳號的每一段登入狀態因為從個人設定更換連結的 Google 帳號成功而失效
- **THEN** 每一段都被標成已失效，登出時間都為空

#### Scenario: 換 Email 撤銷的登入狀態不記成登出

- **WHEN** 這個帳號的每一段登入狀態因為換 Email 驗證成功而失效
- **THEN** 每一段都被標成已失效，登出時間都為空

### Requirement: 連結 Google 後所有裝置重新登入

已登入者在個人設定連結 Google 帳號成功，或把連結的 Google 帳號更換成另一個成功時，系統 SHALL 讓這個帳號每一台裝置的登入狀態都失效，含送出的這一台；之後每一台都要重新登入。只有第一次連結清掉本地密碼；更換 MUST NOT 清本地密碼，重新登入時仍可用 Email 與原本的密碼。

來源：規格 01-05 §四種改動讓所有裝置重新登入（連結 Google 帳號，含更換）、§沒有本地密碼的帳號 第 4、5 條、§業務流程「安全事件撤銷」A1、§邊界情況「更換連結的 Google 帳號之後想用密碼登入」、§已確認決議 Q7、Q9、Q24；Scenario「連結 Google 後所有裝置重新登入」（01-05-S19）、「更換 Google 帳號後仍能用密碼登入」（01-05-S57）；規格 01-04 §連結 Google 帳號 第 3、13 條、§已確認決議 Q29、Q53。

#### Scenario: 連結 Google 後所有裝置重新登入

- **WHEN** 帳號在 A、B 兩台都登入著，在 A 從個人設定成功連結 Google 帳號（`POST /api/v1/google-links` 回覆 `204`）
- **THEN** A 以連結前的 cookie、B 以自己的 cookie 下一次送出 `GET /api/v1/current-session` 都回覆 `401 AUTH_REQUIRED`，兩台以自己的 refresh token 延續都回覆 `401`
- **AND** A 的畫面前往 `/account/login` 且沒有錯誤橫幅；B 的畫面在下一次操作後回到 `/account/login`

#### Scenario: 更換 Google 帳號後仍能用密碼登入

- **WHEN** 帳號有本地密碼、已連結 Google 帳號，在 A、B 兩台都登入著，在 A 從個人設定把連結更換成另一個 Google 帳號成功（`POST /api/v1/google-link-changes` 回覆 `204`）
- **THEN** A 以更換前的 cookie、B 以自己的 cookie 下一次送出 `GET /api/v1/current-session` 都回覆 `401 AUTH_REQUIRED`，兩台以自己的 refresh token 延續都回覆 `401`
- **AND** 以這個帳號的 Email 與原本的密碼送出 `POST /api/v1/sessions` 回覆 `201`

### Requirement: 改密碼的各項後果全部生效或全部不生效

改密碼或補設密碼時，換密碼、讓還沒用過的一次性連結失效、讓其他裝置的登入狀態失效三件事 SHALL 一起生效；過程中任何一步失敗時 MUST 全部回到原狀：密碼沒換、一次性連結仍可用、沒有任何一台裝置被踢掉，失敗以 `500 INTERNAL_ERROR` 回覆。連結 Google 的連結寫入、清掉本地密碼與所有登入狀態失效同樣一起生效或一起不生效；更換 Google 帳號的連結改寫、取消待驗證的 Email 變更、所有登入狀態失效與稽核紀錄也一樣。更換成功後的通知信不屬於這件事：寄不出去時更換 MUST 照樣生效。

來源：規格 01-05 §帳號被改動時登入狀態失效（這些改動要麼全部生效、要麼全部不生效 第 4 條）、§業務流程「安全事件撤銷」E1、§卡控機制「安全事件的任何一步失敗」；Scenario「改動中途失敗就全部回到原狀」（01-05-S21）；規格 01-04 §已確認決議 Q33、Q59；`system-design.md` §交易邊界與 session 生命週期。

#### Scenario: 改動中途失敗就全部回到原狀

- **WHEN** 使用者在 A、B 兩台都登入著，申請了重設密碼信還沒用，在 A 送出改密碼，讓其他裝置失效的那一步失敗
- **THEN** 改密碼以失敗結束，以舊密碼登入回覆 `201`、以新密碼登入回覆 `401 ACCOUNT_INVALID_CREDENTIALS`
- **AND** A 與 B 下一次送出 `GET /api/v1/current-session` 都回覆 `200`，那封重設密碼信的連結開頁檢查回覆 `200`

#### Scenario: 連結 Google 失敗時兩個帳號都不變

- **WHEN** 帳號在 A、B 兩台都登入著，在 A 連結 Google 時那個 Google 帳號已連到另一個帳號
- **THEN** 這個帳號的本地密碼仍可登入、仍未連結 Google，A 與 B 都仍可通行；另一個帳號的 Google 連結不變

#### Scenario: 更換 Google 帳號中途失敗就全部回到原狀

- **WHEN** 帳號已連結 Google 帳號甲、有本地密碼與一筆待驗證的 Email 變更，在 A、B 兩台都登入著，在 A 完成更換成乙時，讓所有登入狀態失效的那一步失敗
- **THEN** `POST /api/v1/google-link-changes` 回覆 `500 INTERNAL_ERROR`，帳號仍連結甲，以甲登入回覆 `201`、以乙登入回覆 `401 ACCOUNT_GOOGLE_REJECTED`
- **AND** A 與 B 下一次送出 `GET /api/v1/current-session` 都回覆 `200`，`GET /api/v1/current-profile` 的 `data.pendingEmailChange` 仍是那一筆，沒有寫任何更換的稽核紀錄、沒有信排進寄信佇列
