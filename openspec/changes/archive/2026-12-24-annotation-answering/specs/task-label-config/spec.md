# Spec Delta

## ADDED Requirements

### Requirement: 預覽裡很長的標籤會折行

新增任務與任務詳情的標記預覽裡，很長而沒有空格的標籤、實體類型與關係類型 SHALL 在卡片內折行，MUST NOT 超出卡片。本來沒有超出的標籤，大小與位置 MUST NOT 改變。

來源：annotation-answering clarification Q18；`ui-design.md` §同一個控制項，兩邊哪裡不同；frontend-agent-rules F6。

#### Scenario: 四十個字母的標籤

- **WHEN** 在 1470 與 390 寬，單一標籤、階層標籤、實體類型與語意類型各有一個 40 個字母、沒有空格的名稱
- **THEN** 標籤鈕、已選標籤、清單徽章與類型選單都在卡片內，名稱完整，頁面沒有左右捲動

#### Scenario: 一般長度的標籤不變

- **WHEN** 標籤是 positive、negative、neutral，量每一顆的寬、高與位置
- **THEN** 和改之前相同
