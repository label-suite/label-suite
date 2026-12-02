# Design

## Context

Scenario 掃描依測試字串開頭的業務驗收 ID 建立覆蓋來源。個人設定的讀取與送出失敗各有技術情境，背景見 [proposal.md](proposal.md)。

## Goals / Non-Goals

**Goals**

- 讓載入失敗測試的標題對齊同名技術情境，並核對 S59 的送出失敗證據。

**Non-Goals**

- 產品行為與契約沿用 `system-analysis.md` §範圍及 `api-contract.md` 的既有約定。

## Decisions

- 依 `system-design.md` §分層與類別，移除整頁讀取測試標題的 `[01-04-S59] `，其餘文字和測試內容照原樣。T3 以完整驗收行為決定是否使用規格頁 ID，讀取測試可由原技術情境名稱追溯。
- 依 `system-design.md` §關鍵情境，比對完整 `scanTestTags` 的 `hits` 和 `malformed`。保留每筆 ID、位置與檔案行號，唯一命中差異是 `frontend/src/app/profile-page.test.tsx` 的 S59。頁面報告按測試位置彙總，四筆真實來源都在 `frontend/src`，所以 01-04 離線 JSON 報告維持相同。

## Risks / Trade-offs

- 報告仍顯示 `covered` 時，單看頁面報告無法確認誤標已移除。以原始命中差異及四個相關測試檔的 84 個案例共同驗證。
