# Spec Delta

## MODIFIED Requirements

### Requirement: 每頁設定瀏覽器標題

每個有畫面的頁面 SHALL 設定瀏覽器標題，格式為「Label Suite — <頁名>」，頁名取自目前介面語言的翻譯，切換語言時跟著換：健康檢查頁、元件展示頁、登入頁（「登入」／`Sign In`）、儀表板（「儀表板」／`Dashboard`）、註冊頁（「建立帳號」／`Create Account`）、驗證連結落地頁（「完成註冊」／`Finish Signing Up`）、申請頁（「忘記密碼」／`Forgot Password`）設定密碼頁（「重設密碼」／`Reset Password`；只有開頁檢查確認是可用的受邀者設定密碼連結後為「設定密碼」／`Set Password`，檢查中、檢查沒有回應與連結不能用時一律為「重設密碼」）與個人設定頁（「個人設定」／`Profile Settings`）。

來源：frontend-agent-rules F9；規格 01-01 §語言切換 第 1 條；規格 02-01 §這一頁顯示哪一種版面 第 6 條；`ui-design.md` §無障礙；畫面 artifact 第 4 版 Main.dc.html、Gallery.dc.html；dashboard-shell `ui-design.md` §元件樹、§文案；規格 01-02 §語言切換 第 1 條；self-register `ui-design.md` §i18n 字串（`register.pageName`、`verifyEmail.pageName`）；規格 01-03 §語言切換 第 1 條、§設定新密碼 第 13 條、§資料欄位「連結的種類」、§已確認決議 Q14；reset-password clarification D24；reset-password `ui-design.md` §i18n 字串（`forgotPassword.pageName`、`resetPassword.pageName`、`setPassword.pageName`）；規格 01-04 §頁面的內容 第 1 條；`design/prototype/pages/account/profile.html` 的 `<title>` 與 `pageTitle`；profile-settings clarification P2。

#### Scenario: 健康檢查頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，開啟 `/dev/health`
- **THEN** 瀏覽器標題為「Label Suite — 系統健康檢查」

#### Scenario: 元件展示頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，開啟 `/dev/gallery`
- **THEN** 瀏覽器標題為「Label Suite — 元件展示」

#### Scenario: 登入頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，未登入的訪客開啟 `/account/login`
- **THEN** 瀏覽器標題為「Label Suite — 登入」；切換為英文後為「Label Suite — Sign In」

#### Scenario: 儀表板的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，已登入的使用者到達 `/dashboard/dashboard`
- **THEN** 瀏覽器標題為「Label Suite — 儀表板」；切換為英文後為「Label Suite — Dashboard」
- **AND** 任務角色來源讀取中與讀取失敗時，瀏覽器標題同樣是「Label Suite — 儀表板」

#### Scenario: 註冊頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，未登入的訪客開啟 `/account/register`
- **THEN** 瀏覽器標題為「Label Suite — 建立帳號」；切換為英文後為「Label Suite — Create Account」
- **AND** 這個部署沒有設定寄信服務、畫面顯示說明卡時，瀏覽器標題同樣是「Label Suite — 建立帳號」

#### Scenario: 驗證連結落地頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，開啟 `/account/verify-email`
- **THEN** 瀏覽器標題為「Label Suite — 完成註冊」；切換為英文後為「Label Suite — Finish Signing Up」

#### Scenario: 申請頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，未登入的訪客開啟 `/account/forgot-password`
- **THEN** 瀏覽器標題為「Label Suite — 忘記密碼」；切換為英文後為「Label Suite — Forgot Password」

#### Scenario: 設定密碼頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，未登入的訪客開啟一條可用的重設連結
- **THEN** 瀏覽器標題為「Label Suite — 重設密碼」；切換為英文後為「Label Suite — Reset Password」
- **AND** 開啟一條可用的受邀者設定密碼連結，檢查回應前瀏覽器標題為「Label Suite — 重設密碼」，檢查回覆 `200`、`data.purpose` 為 `"invite"` 後為「Label Suite — 設定密碼」
- **AND** 開啟一條過期的受邀者設定密碼連結，或受邀者連結的檢查回覆 `503` 時，瀏覽器標題為「Label Suite — 重設密碼」

#### Scenario: 個人設定頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，已登入的使用者開啟 `/account/profile`
- **THEN** 瀏覽器標題為「Label Suite — 個人設定」；切換為英文後為「Label Suite — Profile Settings」
- **AND** 個人資料讀取中與讀取失敗時，瀏覽器標題同樣是「Label Suite — 個人設定」
