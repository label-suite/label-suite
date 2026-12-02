# Tasks

## 1. 限定 Python 容器更新並同步政策

- [ ] 1.1 依 D1 在 `.github/dependabot.yml` 的 Docker 生態系附加一筆 `python` 的 `version-update:semver-minor` 忽略條件，讓其餘條件沿用原設定。先確認候選配置斷言在基準會因缺這一筆而失敗，再用 `yaml` 解析基準與候選，將預期條件加到基準物件後作深度相等比對。依 D3 核對 Dockerfile、Python 釘版、後端依賴與鎖檔、兩套 Compose 都和基準相同，並以唯讀 manifest 查詢確認目前 3.12-slim 摘要。[@backend-developer]
- [ ] 1.2 依 D2 更新 `docs/development/workflow/dependency-policy.mdx` 的 Python 版本線及由新至舊決策紀錄，在 `docs/development/workflow/commit-and-release.md` 的 Dependabot 段落加短連結。執行 `pnpm check:specs`、`pnpm exec notecraftapp build docs --rebuild` 與適用格式檢查，確認錨點及政策內容相符。[@technical-writer]

## Workflow follow-up

- 獨立審查後，驗收者確認 CI 的 `compose` job 實際通過 Lite 及正式層的建置、啟動與健康檢查，並將兩層步驟結果、適用 CI、預期 YAML 差異及重跑指令寫入 `acceptance.md`。
- 透過 OpenSpec 歸檔，讓政策、驗收與歸檔同一 PR 合併。核對合併提交的適用 CI 結果。
- 政策合併後處理不相容的 #874；將處置與 Dependabot 重跑的實際結果回報 #817。#817 原有的群組 PR 驗收由該單追蹤。
