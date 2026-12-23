# account-retention

## REMOVED Requirements

### Requirement: 已結束登入狀態的延續憑證每天清除

**Reason**: 自然到期的延續憑證改留 30 天，平台才說得出登入狀態已過期；原本的 1 天寫在 Scenario 名稱裡，所以換成新的 Requirement。

**Migration**: 見「延續憑證在登入狀態結束後清除」。沒有資料要搬移。

## ADDED Requirements

### Requirement: 延續憑證在登入狀態結束後清除

延續憑證的清除 SHALL 每天執行一次：所屬登入狀態已失效（有失效時間）的延續憑證 SHALL 被刪除；所屬登入狀態自然到期而未失效的延續憑證，SHALL 在結束時刻過了 30 天之後被刪除，與登入 cookie 多留的時間相同；這段期間以它延續 SHALL 回 `401 ACCOUNT_SESSION_EXPIRED`；所屬登入狀態仍可通行的延續憑證 MUST NOT 被刪除。登入狀態紀錄本身不受這支清除影響。

來源：資料表字典 `data-table-dictionary.mdx` §待決 第 1 列；ADR-008 D7、D11；account-retention `clarification.md` §依授權採用的技術決議 第 4 項；規格 01-05 §延續登入狀態與疑似被盜用、§不能通行的登入狀態不說明原因 第 4 條；session-expired clarification Q10。

#### Scenario: 已失效的登入狀態的延續憑證被清除

- **WHEN** 一段登入狀態在 1 小時前因登出而失效，它有 3 張延續憑證，延續憑證的清除執行
- **THEN** 這 3 張延續憑證都不存在，這段登入狀態的紀錄仍在

#### Scenario: 自然到期滿三十天後才清除延續憑證

- **WHEN** 一段沒有失效時間的登入狀態，最後一次使用在 36 天以前（結束時刻在 29 天以前），另一段最後一次使用在 38 天以前（結束時刻在 31 天以前），延續憑證的清除執行
- **THEN** 前一段的延續憑證都還在，後一段的延續憑證都不存在
- **AND** 以前一段的延續憑證送出延續，回覆 `401`、`code` 為 `"ACCOUNT_SESSION_EXPIRED"`

#### Scenario: 進行中的登入狀態的延續憑證不清除

- **WHEN** 一段仍可通行的登入狀態有一張已被換新過的舊延續憑證與一張目前的延續憑證，延續憑證的清除執行
- **THEN** 兩張延續憑證都還在
