# Proposal

## Why

NoteCraft 的 28 份既有日期紀錄有升序或混排，讀者得逐列尋找最近的決策與修訂。#896 已統一日期降序與同日列序規則，本次將它套用到 #897 盤點的現行文件。

## What Changes

- 將 25 份一般文件的決策紀錄與 3 份規格的變更紀錄依表內日期欄由新到舊排列，保留 564 筆既有列的文字、連結及同日相對順序。
- 依 `spec-writing` 在規格 04-02、06-02、07-01 的 §變更紀錄各登記一筆 #897，並用同一日期更新各頁的 `updatedAt`。三頁業務條文及現有標示維持原樣。
- 比對所有原列與引用。以獨立工作樹建置 NoteCraft，並在瀏覽器驗證技術架構頁仍完整顯示 51 筆決策。

## Capabilities

### New Capabilities

### Modified Capabilities

## Impact

交付範圍為 #897 點列的 28 份 `docs/` 文件與本 OpenSpec change。各頁章節、錨點、表頭與欄位維持既有結構。開發筆記的互動圖、產品規格條文與技術契約皆維持現行內容。

依據為 [#897](https://github.com/label-suite/label-suite/issues/897) 的工作項與文件清單、[#896](https://github.com/label-suite/label-suite/issues/896) 的日期排序及規格修訂決策，以及兩份 `spec-writing` 編寫指南的 §變更紀錄。涉及規格 04-02、06-02、07-01 的 §變更紀錄。
