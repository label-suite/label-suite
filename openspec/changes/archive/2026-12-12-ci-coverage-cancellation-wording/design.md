# Design

## Context

`coverage` 以 `!cancelled()` 啟動，第一步再判斷三個後端 job 的結果。

## Goals / Non-Goals

**Goals:**

- 規格分開 workflow 被取消與單一 job 以 cancelled 結束兩種情況

**Non-Goals:**

- 不改 `coverage` 的條件或第一步的判斷

## Decisions

- 單一後端 job 在 workflow 繼續時以 cancelled 結束：GitHub 沒有只取消單一 job 的操作，可能的來源只有 job 層級的逾時；第一步一律把它當不合法的組合

## Risks / Trade-offs

- 無新增風險；只修正描述
