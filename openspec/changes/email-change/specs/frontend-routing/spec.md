# Spec Delta

## ADDED Requirements

### Requirement: 換 Email 驗證連結落地頁的瀏覽器標題

換 Email 驗證連結落地頁 SHALL 設定瀏覽器標題「Label Suite — 變更電子郵件」，英文介面為「Label Suite — Change Email」，切換語言時跟著換；檢查中、連結不能用與沒有回應時標題都相同。

來源：frontend-agent-rules F9；規格 01-04 §換 Email 第 9 條條下註（落地頁卡片標題）、Q44；Scenario 01-04-S110。

#### Scenario: 換 Email 驗證連結落地頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，開啟 `/account/verify-email-change#token=<已過期的權杖>`
- **THEN** 瀏覽器標題為「Label Suite — 變更電子郵件」；切換為英文後為「Label Suite — Change Email」

### Requirement: 正式建置含換 Email 驗證連結落地頁

正式建置 SHALL 含 `/account/verify-email-change` 這條路由與它的頁面程式碼。

來源：規格 01-04 §換 Email 第 6–9 條；email-change `ui-design.md` §頁面與路由；testing-agent-rules T6。

#### Scenario: 正式建置含換 Email 驗證連結落地頁

- **WHEN** 以正式建置的輸出、沒有登入 cookie，開啟 `/account/verify-email-change`（沒有 fragment）
- **THEN** 網址停在 `/account/verify-email-change`，顯示卡片標題「變更電子郵件」與「連結無法使用，請重新申請」
