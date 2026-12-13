# Design

## Context

同一張 PR 的 `ci-backend-path-gate` 寫下了 `coverage` 的略過模式；Codex 審查指出 job 層級條件讓不合法的後端結果被略過而算通過。

## Goals / Non-Goals

**Goals:**

- 規格寫明 `coverage` 由第一步判斷後端結果，不合法時失敗

**Non-Goals:**

- 不改覆蓋率基準與關鍵路徑門檻

## Decisions

- job 層級條件用 `!cancelled()`，不用 `always()`：兩者都不看後端結果，`!cancelled()` 另讓被取代的 PR 執行取消時 `coverage` 不再啟動

## Risks / Trade-offs

- 後端 job 失敗時會多一個紅燈（`coverage`），換來不合法的組合不會被當成通過
