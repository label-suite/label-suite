# Proposal

## Why

Dependabot PR #874 把後端映像的 Python 從 3.12 換到 3.15，凍結安裝仍指定 3.12 的執行檔。兩套 Compose 共用這個後端映像，Lite CI 已在安裝階段失敗，Docker 自動更新需要跟隨已採用的 Python 版本線。

## What Changes

- 在 Docker 生態系對 `python` 映像限制自動 minor 換線，保留同系列修補與摘要更新，以及現有的 major 忽略規則。
- 在相依套件政策記載後端目前的 3.12 版本線及協調升級條件，從 Dependabot PR 工作流程連到該節。
- 用解析後的設定差異及 Lite／正式 Compose CI 證明政策調整的作用域。

## Capabilities

### New Capabilities

### Modified Capabilities

`container-runtime` 的部署行為沿用。這次調整 Dependabot 開 PR 的設定與技術文件，採用 `skip_specs: true`。

## Impact

工作檔案為 `.github/dependabot.yml`、`docs/development/workflow/dependency-policy.mdx` 與 `docs/development/workflow/commit-and-release.md`。後端執行環境和已釘映像沿用現有基準。#817 獨立保存 Dependabot 實際重跑的群組 PR 及 CI 證據。

依據為 [#903 工作項目](https://github.com/label-suite/label-suite/issues/903)、[#874 的 Compose 失敗](https://github.com/label-suite/label-suite/actions/runs/46588285703/job/142440082685)、ADR-008 D2、D11，以及已歸檔的 `infra-compose-e2e-ci` 系統設計中後端映像基準。
