# Spec Delta

## MODIFIED Requirements

### Requirement: 發布當下的人數不夠就擋下

兩種發布 SHALL 以當下的狀態檢查三件事：啟用中的標記員不少於最少標記者數（`annotators_short`，只看任務裡的成員狀態）、被勾選、成員狀態與平台帳號都啟用中的審核員至少 1 位（`reviewers_short`）、其中至少 1 位不是仲裁者（`non_arbiter_reviewers_short`）。不足時回 `400 TASK_PUBLICATION_INVALID`，MUST NOT 寫入。沒有仲裁者 MUST NOT 擋發布。因為平台帳號而不夠時，代碼與句子 SHALL 和其他原因相同，MUST NOT 說是帳號的關係。

來源：規格 03-03 §試標回合與修訂紀錄 第 22–27 條；Scenario 03-03-S263、S311、S312、S313。本次修改來源：規格 03-03 §試標回合與修訂紀錄 第 24 條、§已確認決議 Q114、Scenario 03-03-S423；`annotation-review-assignment` clarification Q4。

#### Scenario: 標記員人數不足擋下發布

- **WHEN** 最少標記者數是 3、任務只有 2 位啟用中的標記員，專案負責人發布試標回合
- **THEN** 回 `400`、`code` 為 `annotators_short`，沒有建立回合；畫面寫「標記員還差 1 位」

#### Scenario: 審核員不足一位擋下發布

- **WHEN** 任務沒有任何被勾選且啟用中的審核員，專案負責人發布
- **THEN** 回 `400`，`errors` 含 `reviewers_short` 與 `non_arbiter_reviewers_short`；畫面只寫「審核員還差 1 位」

#### Scenario: 人數檢查看的是現在還在不在

- **WHEN** 最少標記者數是 3、原本有 3 位標記員，其中一位在任務裡被停用後，專案負責人發布
- **THEN** 回 `400`、`code` 為 `annotators_short`

#### Scenario: 發布時非仲裁者的審核員歸零

- **WHEN** 名冊存檔時有兩位審核員、其中一位是仲裁者，之後不是仲裁者的那位被停用，專案負責人發布
- **THEN** 回 `400`、`errors` 只有 `non_arbiter_reviewers_short`，沒有建立回合，任務狀態不變；畫面寫「至少需 1 位未被指定為仲裁者的啟用中審核員」

#### Scenario: 帳號已停用的審核員不算在發布檢查裡

- **WHEN** 任務是草稿，審核員名冊有甲與乙，兩人在任務裡都是啟用、乙是仲裁者；甲的平台帳號分三種：(1) 啟用；(2) 已停用；(3) 已刪除；專案負責人按「新增試標回合 R1」
- **THEN** (1) 照常發布；(2)、(3) 擋下，顯示「至少需 1 位未被指定為仲裁者的啟用中審核員」，沒有提到帳號，沒有建立回合，任務仍是草稿

#### Scenario: 帳號停用的審核員不算人數

- **WHEN** 名冊只有兩位審核員、都不是仲裁者，任務裡都是啟用；分三種：(1) 其中一位的平台帳號被停用；(2) 兩位都被停用；(3) 沒被停用的那一位是仲裁者；專案負責人發布並讀概覽
- **THEN** (1) 發布成功；(2) 回 `400`，`errors` 含 `reviewers_short` 與 `non_arbiter_reviewers_short`；(3) 只有 `non_arbiter_reviewers_short`；概覽的審核員那一列和發布的結果一致，沒有提到帳號

#### Scenario: 帳號停用的標記員照舊算人數

- **WHEN** 最少標記者數是 3，三位標記員在任務裡都是啟用、其中一位的平台帳號被停用，專案負責人發布
- **THEN** 發布成功
