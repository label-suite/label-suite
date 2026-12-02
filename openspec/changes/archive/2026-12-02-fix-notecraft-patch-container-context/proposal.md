# Proposal

## Why

PR #873 引入 NoteCraft 的共用放大檢視修補後，Compose 前端映像在凍結安裝時因建置目錄缺少工作區補丁而失敗。PR 分支也與最新 `main` 在工作區設定產生衝突，兩邊的設定都仍有效。

## What Changes

- 合併最新 `main` 至 PR #873 的分支，保留既有依賴稽核設定與 NoteCraft 修補版本。
- 將已納入版控的 pnpm 補丁提供給前端映像的依賴安裝階段，恢復開發與正式 Compose 的共用建置。
- 用合併後的修補版文件站重新驗證 390 px 與 1440 px 的放大檢視。

## Capabilities

### New Capabilities

### Modified Capabilities

## Impact

變更涉及前端映像的建置目錄、工作區設定的合併及此 OpenSpec 交付紀錄。沿用 `container-runtime` 的「前端映像建置不依賴 corepack」與「前端映像的執行期階段不含 Node」，以及 PR #873 已歸檔的 `developer-note-guides` 共用放大檢視要求。來源為 [Issue #870](https://github.com/label-suite/label-suite/issues/870) 的續作清單、ADR-008 D1 及 [Compose 失敗日誌](https://github.com/label-suite/label-suite/actions/runs/46588043883/job/142438728142)。
