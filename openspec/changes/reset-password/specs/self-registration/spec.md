# Spec Delta

## MODIFIED Requirements

### Requirement: 兩條 Email 路徑的回應與工作量相同

Email 已有帳號（含停用中、只用 Google 登入）與沒有帳號時，`POST /api/v1/registrations` SHALL 回相同的狀態碼與相同的 body，並做相同的工作：都記一筆待驗證的請求、都交出一封種類為 `registration` 的信；差別只在信的內容。已有帳號的那一筆的權杖 MUST NOT 寄出。

來源：01-02 §驗證信已寄出 第 2 條、§卡控機制「Email 已經有人使用」、§已確認決議 Q1、Q12；01-05 §Email 的識別規則；Scenario「已有帳號的 Email 看不出差別」「停用中的帳號也收到已有帳號的信」「只用 Google 登入的帳號也收到已有帳號的信」；clarification Q13、D9；reset-password clarification D18。

#### Scenario: 兩條路徑的回應位元組相同

- **WHEN** 以已有帳號的 `taken@example.com` 與沒有帳號的 `fresh@example.com` 各送出一次註冊（`name`、`password` 相同）
- **THEN** 兩次都回覆 `202`，`data` 分別只差在 `email` 的值，其餘回應 body 除 `timestamp` 與 `traceId` 外位元組相同
- **AND** 兩次都各新增一筆待驗證的請求、各交出恰好一封種類為 `registration` 的信

#### Scenario: 停用中的帳號也收到已有帳號的信

- **WHEN** 以一個停用中帳號的 Email 送出註冊
- **THEN** 系統回覆 `202`；交出的信是說明已有帳號的信，唯一的連結是 `{PUBLIC_BASE_URL}/account/forgot-password`（沒有查詢字串與 fragment），也不提帳號停用

#### Scenario: 只用 Google 登入的帳號也收到已有帳號的信

- **WHEN** 以一個只連結 Google、沒有本地密碼的帳號的 Email 送出註冊
- **THEN** 系統回覆 `202`；交出的信是說明已有帳號的信，內容與停用中帳號收到的那封相同

### Requirement: 兩種信的內容

驗證信與說明已有帳號的信 SHALL 同一封裡先寫繁體中文、後寫英文，不看送出時的介面語言；兩者都有純文字內文。驗證信含姓名與一條 `{PUBLIC_BASE_URL}/account/verify-email#token=<權杖>` 形式的連結；說明已有帳號的信只含一條 `{PUBLIC_BASE_URL}/account/forgot-password` 形式、不帶權杖的連結，MUST NOT 含其他連結、送出者填的姓名或密碼。兩種信 MUST NOT 寫連結有效期、帳號狀態或任何內部識別碼；HTML 內文中使用者輸入的值 MUST 經跳脫。

來源：01-02 §驗證信已寄出 附註、§已確認決議 Q16；Scenario「驗證信同時有中文與英文」「已有帳號的信同時有中文與英文」；`system-design.md` §兩種信；clarification Q6、D9；AGENTS.md Hard Rule 9；reset-password clarification D18（01-02 Q16 寫明信件內容不在規格頁定義）。

#### Scenario: 驗證信同時有中文與英文

- **WHEN** 以 `Accept-Language: en` 用沒有帳號的 Email 送出註冊，讀取交出的信
- **THEN** 主旨與純文字內文都同時含繁體中文與英文，繁體中文在前
- **AND** 內文含一條以 `PUBLIC_BASE_URL` 開頭、路徑為 `/account/verify-email`、fragment 為 `token=<非空字串>` 的連結，沒有查詢字串

#### Scenario: 已有帳號的信同時有中文與英文

- **WHEN** 以 `Accept-Language: zh-TW` 用已有帳號的 Email 送出註冊，讀取交出的信
- **THEN** 主旨與純文字內文都同時含繁體中文與英文，也不含送出時填的姓名
- **AND** 純文字與 HTML 內文各恰好有一條連結，以 `PUBLIC_BASE_URL` 開頭、路徑為 `/account/forgot-password`，沒有查詢字串與 fragment；內文沒有 `/account/verify-email`

#### Scenario: 信裡不寫有效期與帳號狀態

- **WHEN** 讀取兩種信的主旨、純文字與 HTML 內文
- **THEN** 都不含「30 分鐘」「30 minutes」「分鐘」「minutes」「停用」「disabled」「Google」，也不含帳號或請求的識別碼（只比對連結以外的文字，連結中的權杖不列入比對）

#### Scenario: 姓名在 HTML 內文中被跳脫

- **WHEN** 以姓名 `<script>alert(1)</script>` 用沒有帳號的 Email 送出註冊
- **THEN** 驗證信的 HTML 內文含 `&lt;script&gt;`，不含字面 `<script>`
