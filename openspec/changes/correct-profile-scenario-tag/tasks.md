# Tasks

## 1. 校正個人設定讀取案例的驗收標記

- [ ] 1.1 依 `design.md`，從 `frontend/src/app/profile-page.test.tsx` 的「載入時平台沒有回應」標題移除一處 `[01-04-S59] ` 前綴。保留原測試名稱其餘文字、設定及讀取失敗、重試、恢復的斷言，完成下列驗證。[@frontend-developer]

  - 修改前後各從 repo 根目錄執行 `node --input-type=module -e 'import { scanTestTags } from "./scripts/check-scenario-coverage.mjs"; console.log(JSON.stringify(scanTestTags(process.cwd())))'` 並保存結果。逐筆比對 `hits` 和 `malformed`，唯一差異須為上述路徑的一筆 S59 命中。其餘四筆命中仍是個人資料一筆、密碼兩筆、通知一筆。
  - 跑 `node scripts/check-scenario-coverage.mjs --check-input`。保存修改前後的 `node scripts/check-scenario-coverage.mjs --offline --page 01-04 --json`，比對輸出一致，且 S59 為 `covered`、位置為 `frontend/src`。
  - 執行 `pnpm --filter frontend exec vitest run src/app/profile-page.test.tsx src/features/account-profile/profile-info-section.test.tsx src/features/account-profile/password-section.test.tsx src/features/account-profile/notification-preferences/notification-section.test.tsx`，確認 84 個案例通過。另通過 `pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build` 和 `pnpm check:specs`。重新執行 `pnpm --filter frontend api:generate`，核對 `frontend/src/api/generated/` 的 Git 差異與狀態皆空。

## Workflow follow-up

- 程式審查通過後，將唯一命中差異、S59 的四筆來源、報告比對和測試證據寫入 `acceptance.md`，附可重跑的驗收指令。
- 驗收通過後依 OpenSpec 歸檔，PR Test Plan 記錄相關驗證結果。
