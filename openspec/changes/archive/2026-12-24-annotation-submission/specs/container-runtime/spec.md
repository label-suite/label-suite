# Spec Delta

## ADDED Requirements

### Requirement: 儲存與送出作答的入口收得下上限內的內容

前端服務對存草稿與送出兩個路徑 SHALL 收下至多 6 MB 的請求內容，讓 5 MiB 的上限由平台回答；更大的由入口回 `413`。其他路徑的上限 MUST NOT 因此放寬。

來源：`system-design.md` §大小；ADR-008 D1；`AGENTS.md` Hard Rule 9。

#### Scenario: 接近上限的作答通過入口

- **WHEN** 從公開入口對兩個路徑各送 4.9 MiB 與 5.5 MB 的內容
- **THEN** 前者由平台照一般的檢查回答；後者是平台的 `413 ANNOTATION_REQUEST_TOO_LARGE`，不是入口的網頁

#### Scenario: 讀題目與其他路徑沒有放寬

- **WHEN** 對兩個路徑送 7 MB，對同一筆的讀取路徑與任意一個只收 JSON 的端點各送出比它原本的入口上限大 1 MB 的內容
- **THEN** 都由入口回 `413`
