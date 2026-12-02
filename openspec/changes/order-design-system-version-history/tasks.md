# Tasks

## 1. 設計系統版本紀錄

- [x] 1.1 在 `design/system/MASTER.md` 依第二欄日期降序重排 10 筆變更紀錄，與基準逐列比較內容多重集合、同日相對順序、表頭和表外文字，確認版本順序為 10、9、8、6、7、2、3、4、5、1。 [@technical-writer]
- [x] 1.2 同步 `.claude/skills/design-system-setup/SKILL.md` 與 `.agents/skills/design-system-setup/SKILL.md` 步驟 8 的版本維護說明，確認兩處皆依日期插入新列並保留既有同日列序。 [@technical-writer]
- [x] 1.3 校正 `design/system/handoff/coverage.md` 的第七次重跑引用，確認連結解析至 `MASTER.md` 的「變更紀錄」，版本 5 仍指向 #420 色值複查，且交付包 manifest 維持既有內容。 [@technical-writer]
- [x] 1.4 核對實作差異僅涵蓋上述四份設計系統和技能文件。執行 `node scripts/check-citations.mjs --strict`、`node scripts/check-component-reuse.mjs`、`pnpm check:specs`、`pnpm check:flows`、`pnpm check:er`、`node scripts/build-design-artifact-tokens.mjs --check` 與 `git diff --check`。 [@technical-writer]

## Workflow follow-up

- 交由獨立審查者核對，驗收後以 OpenSpec 歸檔。
- 在設計系統 PR 說明中逐列點名兩份技能的步驟 8，以及總覽和交付包引用的改動用途。
