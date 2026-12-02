# Tasks

## 1. 文件歷史紀錄排序規範

- [x] 1.1 更新 `.claude/skills/doc-writing/SKILL.md` 與 `.agents/skills/doc-writing/SKILL.md` 的寫法、範例及自檢清單，確認各類有日期的歷史紀錄使用日期降序，同日既有列保留相對順序。 [@technical-writer]
- [x] 1.2 在 `openspec/config.yaml` 的常駐文件第 3 條明列排序，同步核對 `.claude/agents/` 的 `sd.md`、`backend-developer.md`、`frontend-developer.md`、`dba.md` 與 `technical-writer.md` 的同一條約束及後者的模組變更紀錄。驗證 `ui-ux.md` 由必讀的 OpenSpec context 取得此規則。 [@technical-writer]
- [x] 1.3 核對兩套 `spec-writing`、其編寫指南與範本的頂部新增和 `updatedAt` 指引，確認 #897 的改寫套用現行寫法。核對 `.claude/skills/issue-dispatch/SKILL.md` 仍以 `doc-writing` 自檢清單審查文件。 [@technical-writer]
- [x] 1.4 重排 `.claude/skills/issue-dispatch/SKILL.md` 的七筆決策列，驗證日期降序、原列多重集合及同日相對順序，核對下一節仍是對照附錄。 [@technical-writer]
- [x] 1.5 用日期在首欄的決策表及日期在第二欄的規格變更表驗證寫入規則、範例與審查一致。執行 `pnpm exec openspec validate standardize-document-history-order --strict`、`pnpm check:specs` 與變更檔案的格式、連結檢查。 [@technical-writer]

## Workflow follow-up

- 獨立審查與驗收通過後用 OpenSpec 歸檔。#896 合併後，#897 與 #898 可並行。
