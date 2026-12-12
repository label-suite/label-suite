# Design

## Context

雜湊範圍、紀錄的寫入條件與防偽造的理由寫在 agent-hook-contract §H7，覆蓋率的處理寫在 testing-agent-rules T10。這個 change 只把行為寫進主規格，CI 本身的改動已在同一張 PR 完成。

## Goals / Non-Goals

**Goals:**

- 主規格寫明命中與未命中各做什麼，可以直接對照 `scripts/tests/ci-workflow.test.mjs` 與 `scripts/tests/ci-backend-inputs.test.mjs`

**Non-Goals:**

- 不在規格裡重抄雜湊的完整輸入清單；清單以 `scripts/ci-changed-paths.mjs` 的 `BACKEND_RECORD_INPUTS` 為準
- e2e 不套用通過紀錄

## Decisions

- 以新增需求表達，不改寫既有的「後端測試在兩種資料庫各跑一輪」：那條說的是每輪跑什麼，通過紀錄只決定已通過的同一份輸入要不要再跑
- 需求本文控制在 500 字內，細節放 Scenario，避免新增驗證警告

## Risks / Trade-offs

- 後端測試日後讀到雜湊範圍外的新檔案時，只改那個檔案的 PR 可能命中舊紀錄；以路徑測試與審查補足，與 `backend` 群組的風險相同
