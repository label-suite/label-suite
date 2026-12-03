## MODIFIED Requirements

### Requirement: 用驗證連結建立帳號並開始登入狀態

持有可用權杖的呼叫端 SHALL 能以 `POST /api/v1/registration-verifications`、body `{"token": <權杖>}` 完成註冊：這一刻才建立帳號（系統角色一律平台成員、啟用、有本地密碼，姓名、Email 與密碼取自送出時的值），並開始一段登入狀態，回 `201`、`Location: /api/v1/current-session`、設定三個登入 cookie，`data.user` 恰好含 `id`、`name`、`email`、`role`、`avatarUrl`；新帳號的 `avatarUrl` 為 null。端點不檢查部署現在有沒有設定寄信服務。

來源：01-02 §註冊成功 第 1、2 條、§業務流程「用驗證連結完成註冊」、§已確認決議 Q2、Q9、Q10 第 4 條；Scenario「點驗證連結後帳號才建立」「寄信服務後來被拿掉時已寄出的連結仍可用」；`api-contract.md` §createRegistrationVerification。

#### Scenario: 點驗證連結後帳號才建立

- **WHEN** 以姓名「王小明」、Email `User@Example.com`、密碼 `Secret123` 送出註冊後，以驗證信裡的權杖送出 `POST /api/v1/registration-verifications`
- **THEN** 系統回覆 `201`，`Location` 為 `/api/v1/current-session`，`data` 恰好是 `{"user": {"id": <字串>, "name": "王小明", "email": "user@example.com", "role": "user", "avatarUrl": null}}`
- **AND** `users` 多了這個帳號，系統角色為平台成員、啟用；以 `user@example.com` 與 `Secret123` 登入成功
- **AND** 回應中沒有 `hashedPassword`、`googleSubject`、`credentialVersion`、`isSeeder`、登入狀態識別碼、請求識別碼或權杖雜湊

#### Scenario: 驗證成功時設定三個登入 cookie

- **WHEN** 以可用的權杖送出驗證
- **THEN** 回應的 `Set-Cookie` 有 `__Host-ls_at`、`__Host-ls_rt`、`__Host-ls_csrf`，之後以這組 cookie 送出 `GET /api/v1/current-session` 回覆 `200`

#### Scenario: 寄信服務後來被拿掉時已寄出的連結仍可用

- **WHEN** 使用者收到驗證信後，部署改成不設定寄信服務並重新啟動，使用者點信裡還可用的連結
- **THEN** 驗證回覆 `201`，帳號建立完成，畫面進入儀表板

### Requirement: 註冊不碰任務資料

兩個註冊端點與兩種信 SHALL 只處理本人的註冊、驗證及啟用登入所需的帳號資料；驗證成功時另回新帳號的空頭像；回應與信件 MUST NOT 含任何任務、資料集、標記、標準答案或測試集辨識資訊，也 MUST NOT 讀取這些資料。

來源：01-02「點驗證連結後帳號才建立」、01-04 §頭像，AGENTS.md Hard Rule 5、6；security-agent-rules S6；`api-contract.md` §測試集答案隔離；clarification 第 9、10 面向。

#### Scenario: 註冊的回應與信件只有帳號資料

- **WHEN** 走完一次送出註冊與點驗證連結，收集兩個回應的 `data` 與交出的信的所有欄位
- **THEN** 回應 `data` 的鍵只有 `email`（送出）與 `user.id`、`user.name`、`user.email`、`user.role`、`user.avatarUrl`（驗證，頭像為 null），信件只含收件者、主旨、內文與種類 `registration`，沒有任何任務、資料集或答案相關的鍵或值
