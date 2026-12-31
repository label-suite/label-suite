# Spec Delta

## ADDED Requirements

### Requirement: 存著的作答不合形狀時明確失敗

讀已提交的作答時 SHALL 檢查形狀與那一輪設定的維度，不看「理由必填」與「清單至少一筆」。不合時 SHALL 回 `500 INTERNAL_ERROR`，MUST NOT 當成沒有作答或跳過；系統紀錄只有作業的識別碼，沒有作答內容。

來源：security-agent-rules S9；`AGENTS.md` Hard Rule 6；主規格「理由必填與至少一筆由寫入的動作決定」；`system-design.md` §答案、§作答的形狀。

#### Scenario: 資料壞了

- **WHEN** 直接在資料庫分別存一份帶記號、不合形狀的，與一份帶記號、少一個維度的已提交作答，各讀一次成員標記細項
- **THEN** 都回 `500`；回應與系統紀錄都沒有那個記號，系統紀錄有作業的識別碼

#### Scenario: 讀得回空清單與空理由

- **WHEN** 已存的作答裡有空的清單與沒有理由的「無法判定」，讀成員標記細項
- **THEN** 回 `200`，依序是沒有內容與「無法判定 (Bypass)」，沒有當成資料壞掉
