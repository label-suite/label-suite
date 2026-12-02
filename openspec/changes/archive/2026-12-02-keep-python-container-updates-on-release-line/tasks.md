# Tasks

## 1. 限定 Python 容器更新並同步政策

- [x] 1.1 依 D1 在 `.github/dependabot.yml` 的 Docker 生態系附加一筆 `python` 的 `version-update:semver-minor` 忽略條件，讓其餘條件沿用原設定。先確認候選配置斷言在基準會因缺這一筆而失敗，再用 `yaml` 解析基準與候選，將預期條件加到基準物件後作深度相等比對。依 D3 核對 Dockerfile、Python 釘版、後端依賴與鎖檔、兩套 Compose 都和基準相同，並以唯讀 manifest 查詢確認目前 3.12-slim 摘要。[@backend-developer]
- [x] 1.2 依 D2 更新 `docs/development/workflow/dependency-policy.mdx` 的 Python 版本線及由新至舊決策紀錄，在 `docs/development/workflow/commit-and-release.md` 的 Dependabot 段落加短連結。執行 `pnpm check:specs`、`pnpm exec notecraftapp build docs --rebuild` 與適用格式檢查，確認錨點及政策內容相符。[@technical-writer]

## Workflow follow-up

- 獨立審查後，驗收者將 YAML 基準失敗與候選通過、部署基準與 manifest、規格、格式和文件站建置的本機結果寫入 `acceptance.md`，附重跑指令，以及 `.github/workflows/ci.yml` 中 `compose` job 的雙層驗證步驟與查核方式。
- 完成驗收紀錄後透過 OpenSpec 歸檔。核對最終 PR 提交的 `compose` job 實際通過 Lite 及正式層的建置、啟動與健康檢查，並確認其餘適用 CI 通過。將兩層步驟、job 連結與 CI 結果寫進 PR Test Plan 後合併。
- 政策合併後處理不相容的 #874；將處置與 Dependabot 重跑的實際結果回報 #817。#817 原有的群組 PR 驗收由該單追蹤。
