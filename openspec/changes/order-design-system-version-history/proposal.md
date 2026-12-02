# Proposal

## Why

設計系統總覽的變更紀錄目前按日期從舊到新，讀者須到表末查看近期更新。依 #896 已合併的文件排序規範，版本紀錄應以日期由新到舊。

## What Changes

- 依第二欄「日期」重排 `design/system/MASTER.md` 的 10 筆既有紀錄，保留原列、版本號及同日相對順序。
- 同步 Claude 和 Codex 的 `design-system-setup` 維護步驟，讓後續新增紀錄使用同一日期順序。
- 將交付包覆蓋文件對 #420 色值複查的引用改為變更紀錄區段和版本 5，確保重排後仍指到同一筆。

## Capabilities

### New Capabilities

### Modified Capabilities

## Impact

設計系統 PR 的實作範圍為 `design/system/MASTER.md`、`design/system/handoff/coverage.md` 與 Claude、Codex 各一份 `design-system-setup/SKILL.md`。交付包版本、原型、生成產物與產品規格維持既有版本。

依據為 [#898](https://github.com/label-suite/label-suite/issues/898)、[Epic #895](https://github.com/label-suite/label-suite/issues/895) 與 [#896](https://github.com/label-suite/label-suite/issues/896) 的日期排序規範。此文件變更使用 `spec-driven`。
