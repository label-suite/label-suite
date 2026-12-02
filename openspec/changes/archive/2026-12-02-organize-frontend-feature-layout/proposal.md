# Proposal

## Why

前端部分功能的元件、hooks 和測試混放在功能根目錄，開發者需要跨多個檔名才能追完一條流程。依已定案的 F1 與 T1 將明確的流程歸位，同步讓現行文件指向實際檔案。

## What Changes

| 功能              | 流程分類                                                               | 搬移 | 保留 |
| :---------------- | :--------------------------------------------------------------------- | ---: | ---: |
| `account-profile` | `email-change/`、`google-link/`、`notification-preferences/`           |   27 |   20 |
| `auth`            | `login/`、`registration/`、`password-recovery/`、`email-verification/` |   36 |   26 |
| `app-shell`       | `sidebar/`，沿用既有 `workspace-tabs/`                                 |    4 |   36 |
| `dashboard`       | `action-entry/`，共用狀態留在功能根目錄                                |    3 |   13 |
| `system-health`   | 單一流程，實作和測試已同放於功能根目錄                                 |    0 |    5 |

- 跨流程共用檔留在原位置。沿用五個功能的根 `index.ts` 及其既有匯出，調整搬移涉及的內部引用、測試 helper、mock 路徑和靜態資產取用。
- 更新 `docs/diagrams/architecture/frontend-routes.mdx` 的現行路徑與流程落點，並校正 `.notecraft/components/frontend-route-to-api.tsx` 的四筆登入及註冊 controller 與 view 測試路徑。按實際映射核對其他現行技術文件與設計系統「程式實作」欄位。
- 保留 #886 的首次整頁等待、區塊內重試及草稿保留，沿用整頁測試和搬移後的通知區塊測試驗證。以完整 Vitest、Scenario 掃描、前端檢查和受影響的 Playwright 測試比對遷移結果。

## Capabilities

### New Capabilities

### Modified Capabilities

本次以 `.openspec.yaml` 的 `skip_specs: true` 省略規格差異。現行 `frontend-code-boundaries` 要求依 F1 匯入並經功能公開入口使用，`scenario-coverage` 繼續在 `frontend/src` 收集標記。對照 70 個搬移檔名，現行主規格沒有指名這批檔案的舊位置。既有路由、畫面和可測契約沿用原條件，包含 `account-profile` 與 `notification-preferences` 的驗收情境。

## Impact

盤點共 170 個 feature 檔案，遷移 70 個。以 `3ae704d1` 的 123 個 Vitest 測試檔、1,786 個展開案例和 188 筆前端 Scenario 標記為基準，依搬移映射逐案比對，格式錯誤維持 0 筆。

## 需求來源

- [#888](https://github.com/label-suite/label-suite/issues/888) §目的、§工作項目。流程位置與測試分層依 [#885](https://github.com/label-suite/label-suite/issues/885) 落地的 F1、T1 及 ADR-007 D3。
- PRD §範圍內、§模組地圖，以及規格 01-01、01-02、01-03、01-04、02-01、07-01、07-02、07-03 的 §業務流程。個人設定依 01-04 §換 Email、§通知設定、§連結 Google 帳號與 01-04-S03、S50、S53、S59；局部重試依 [#886](https://github.com/label-suite/label-suite/issues/886) 已同步的通知偏好規格。
- `system-design.md` 列出逐檔搬移矩陣、基準及常駐文件。`system-analysis.md` §待決問題無未決項。
