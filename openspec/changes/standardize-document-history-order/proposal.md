# Proposal

## Why

決策與其他日期紀錄的排序指引不一致。一般文件的 `doc-writing` 要求新列放底部，規格的 `spec-writing` 則要求放在頂部，常駐文件寫法也未指定排序。

## What Changes

- 讓 Claude 與 Codex 的 `doc-writing` 用日期降序維護決策、歷史、變更、修訂、版本紀錄及 Changelog，同日保留既有紀錄的相對順序。
- 把相同規則接到 OpenSpec 常駐文件寫法及直接維護文件的角色指引。
- 核對規格文件與文件審查入口的既有寫法，並重排 `issue-dispatch` 的七筆決策紀錄。

## Capabilities

### New Capabilities

### Modified Capabilities

## Impact

改動範圍是寫作與審查指引，以及 `issue-dispatch` 的決策紀錄。NoteCraft 既有紀錄和設計系統版本紀錄分別由 #897、#898 交付。

需求依據為 [#896](https://github.com/label-suite/label-suite/issues/896) 和 [#895](https://github.com/label-suite/label-suite/issues/895)。採用 `spec-driven` 的純文件流程。
