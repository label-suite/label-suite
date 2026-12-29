# Spec Delta

## MODIFIED Requirements

### Requirement: 讀回自己的作答

讀一筆題目 SHALL 另給自己那一份作答的狀態、最近寫入的時間、整筆內容、下次寫入要帶的記號、送出後能不能再改，以及現在為什麼不能改（`lock`）。`lock` 是 `finalized`、`round_closed`、`in_review` 或 `null`，每次讀都重算，見 `annotation-answer-lock`。還沒有紀錄時內容是空的，仍有記號。別人的與已作廢的 MUST NOT 給，接手的人看到的和從沒作答過相同。存著的內容不合現在的檢查時照原樣給；鎖住時內容、記號與時間都不變。

來源：規格 04-02 §自動儲存狀態 第 6 條、§跨回合、凍結與併發 第 10 條、§儲存草稿與提交 第 14 條、§作答被鎖住的兩種情況 第 1、14 條；`api-contract.md` §getAnnotationWorkspaceItem。

#### Scenario: 草稿與送出後都讀得回

- **WHEN** 存草稿、讀回、送出、再讀回
- **THEN** 內容與時間每次都是最近寫入的那一份，狀態依序是已儲存與已送出，重讀不改變時間

#### Scenario: 接手的人看不到前一位的草稿

- **WHEN** 甲存了草稿，那一筆改派給乙，乙讀題目
- **THEN** 乙的 `answer` 除了記號，和從沒有人作答過的一筆相同；沒有任何前一位的內容或痕跡

#### Scenario: 讀題目時說得出為什麼不能改

- **WHEN** 各讀一筆：待審、爭議中、試標已定稿、正式標記已定稿、回合已結束而已送出、回合已結束而沒做過、沒有做過
- **THEN** `lock` 依序是 `null`、`in_review`、`in_review`、`finalized`、`round_closed`、`round_closed`、`null`；`answer` 的其他欄位和鎖住之前相同
