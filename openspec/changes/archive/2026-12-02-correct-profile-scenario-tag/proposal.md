# Proposal

## Why

個人設定的「載入時平台沒有回應」測試驗證讀取失敗後重試，卻也被 Scenario 報告列為 01-04-S59 的送出失敗證據。兩個情境有各自的觸發條件，修正標記可讓覆蓋來源符合實際斷言。

## What Changes

- 移除 `frontend/src/app/profile-page.test.tsx` 中「載入時平台沒有回應」標題的一處 `[01-04-S59]` 前綴。保留技術情境名稱及讀取失敗、重試與恢復的既有斷言。
- 比對前後的 Scenario 來源與 01-04 頁面報告。S59 仍由個人資料一筆、密碼兩筆、通知一筆的送出失敗標記覆蓋，頁面報告結果相同。
- 執行四個相關前端測試檔的 84 個案例，以及完整前端測試和現有檢查。

## Capabilities

### New Capabilities

### Modified Capabilities

本次以 `.openspec.yaml` 的 `skip_specs: true` 省略規格差異。`account-profile` 繼續定義讀取與送出失敗的各自情境，`scenario-coverage` 沿用既有標記規則。調整的是單一測試標題的追溯資料。

## Impact

變更範圍為一個前端測試標題。Scenario 原始來源少一筆誤標，實際覆蓋仍為 `covered`、位置仍為 `frontend/src`。

## 需求來源

- 規格 01-04 §邊界情況、§驗收標準 01-04-S59「送出後平台沒有回應」及已確認決議 Q9，`account-profile` 的「載入時平台沒有回應」技術情境。
- [#892](https://github.com/label-suite/label-suite/issues/892) §問題描述、§工作項目，以及 `testing-agent-rules.mdx` T3。`system-analysis.md` 的待決問題為空。
