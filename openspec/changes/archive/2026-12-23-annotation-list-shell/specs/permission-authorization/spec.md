# Spec Delta

## ADDED Requirements

### Requirement: 看不到的資源先於無權限

操作宣告了「看不看得到」的條件時，權限那一格沒有通過，系統 SHALL 先確認呼叫者看得到那個資源，再回 `403`；看不到時 MUST 回和不存在相同的 `404`。沒有宣告的操作行為不變。

來源：security-agent-rules S3；規格 04-01 §路由上下文與回退 第 14 條；規格 07-03 §兩種畫面的分工 第 3 條。

#### Scenario: 權限關掉而且看不到

- **WHEN** 操作宣告任務要發布過才看得到，標記員那一格關掉；他分別對從沒發布過與發布過的任務呼叫
- **THEN** 前者是 `404`，後者是 `403`

#### Scenario: 權限開著但看不到

- **WHEN** 標記員那一格開著，對從沒發布過的任務呼叫
- **THEN** 是和前一個 Scenario 相同的 `404`

## MODIFIED Requirements

### Requirement: 指定作用角色時只依那一個角色判斷

操作指定了作用角色時，系統 SHALL 只依那一個角色的格判斷，不因呼叫者的其他任務角色而放寬；作用角色不是呼叫者在該任務生效中的角色時，回 `404 NOT_FOUND`。同一個操作可以讓每種作用角色各有自己的權限鍵；不在對照裡的角色也回 `404 NOT_FOUND`。請求帶來的角色或人員參數 MUST NOT 建立任何身分。

來源：規格 06-02 §一人多任務角色 第 4–7 條、§已確認決議 Q8；規格 04-02；clarification P6、Q3；規格 04-01 Q1；annotation-list-shell clarification Q5。

#### Scenario: 工作區只依作用角色

- **WHEN** 某人在任務 T 同時是專案負責人與審核員，以作用角色 `reviewer` 呼叫需要 `task.detail.edit` 的任務 T 範圍操作（專案負責人那一格開、審核員那一格關），以及以作用角色 `reviewer` 呼叫需要 `annotation.review` 的操作（審核員那一格開）
- **THEN** 前者回 `403`、`code` 為 `"PERMISSION_DENIED"`，沒有因為專案負責人那一格為開而放寬；後者成功

#### Scenario: 作用角色比聯集嚴格

- **WHEN** 同一人不指定作用角色呼叫需要 `task.detail.edit` 的任務 T 範圍操作，再以作用角色 `reviewer` 呼叫同一個操作
- **THEN** 不指定時取聯集而成功；指定 `reviewer` 時回 `403`、`code` 為 `"PERMISSION_DENIED"`

#### Scenario: 網址參數不能建立身分

- **WHEN** 只是任務 T 審核員的人，以作用角色 `annotator` 呼叫需要 `annotation.annotate` 的任務 T 範圍操作
- **THEN** 系統回覆 `404`、`code` 為 `"NOT_FOUND"`

#### Scenario: 每種作用角色用自己的權限鍵

- **WHEN** 操作把 `annotator` 對到 `annotation.annotate`、`reviewer` 對到 `annotation.review`；同時是兩種角色的人在前一格關、後一格開時各呼叫一次
- **THEN** 以 `annotator` 呼叫回 `403`，以 `reviewer` 呼叫成功

#### Scenario: 不在對照裡的角色

- **WHEN** 承上，任務 T 的專案負責人以作用角色 `project_leader` 呼叫
- **THEN** 回 `404`、`code` 為 `"NOT_FOUND"`，不讀權限矩陣
