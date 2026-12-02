## 驗收：correct-profile-scenario-tag

結論：通過。基準 `c5c84c6915fa257547cd2f594ecd6c8feaf5cc7c`，驗收提交 `20010c0a4324dadfa5decbfcdbdbade6e6e31704`。合併前檢查 [PR #894 的 GitHub CI](https://github.com/label-suite/label-suite/pull/894/checks)。

### Scenario 結果

| 技術驗收情境               | 實測                                                                                                                                       | 結果 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---- |
| 保留個人資料讀取失敗的測試 | 逐位元組對照基準。測試唯一變動是標題移除 `[01-04-S59] `，原 GET 失敗橫幅、重試及恢復畫面斷言維持。驗收在提交上重跑四檔 84/84               | 通過 |
| 校正 S59 的來源標記        | `scanTestTags` 的完整命中 580 → 579，唯一差異是 `src/app/profile-page.test.tsx:291` 的誤標。格式錯誤 0 → 0，S59 保留四筆對應送出失敗的來源 | 通過 |
| 確認彙總覆蓋報告保留       | 重新產生 01-04 的離線 JSON，與基準逐位元組相同。S59 狀態仍為 `covered`，位置為 `frontend/src`                                              | 通過 |

### 規格頁驗收標準覆蓋

| 規格頁 | 驗收標準               | 去處   | 本次驗到哪裡                                                                                                                                                                                                                               |
| ------ | ---------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 01-04  | S59 送出後平台沒有回應 | 已驗證 | `profile-info-section.test.tsx:362` 一筆、`password-section.test.tsx:460,463` 兩筆、`notification-preferences/notification-section.test.tsx:229` 一筆。四處來源的測試核對送出失敗後的說明與內容保留。讀取情境沿用 `account-profile` 主規格 |

### Decision Table

| 條件                         | 預期                           | 實際                               |
| ---------------------------- | ------------------------------ | ---------------------------------- |
| 個人設定的 GET 失敗後重試    | 原整頁橫幅與重試驗證仍存在     | 測試執行通過，覆蓋來源移除該筆 S59 |
| 個人資料、密碼或通知送出失敗 | 提示可重試並保留先前填寫的內容 | 對應測試皆通過，仍有四筆 S59 命中  |

### 畫面與契約

本次校正測試標題。對照既有產品提交，正式建置逐位元組相同，API 產生檔無追蹤或未追蹤差異。畫面比對與新端點驗收不適用。Hard Rule 5、6 依唯一測試標題差異核對，產品程式與資料路徑沿用既有版本。

### DoD

工具為 Node 26.13.1、pnpm 10.18.3、Vitest 5.1.2。以下證據對應驗收提交。

| 驗證                                                                                         | 結果                                               |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `node scripts/check-scenario-coverage.mjs --check-input`、`scanTestTags`、離線頁面報告 `cmp` | 退出 0，只有指定誤標消失，S59 為 `covered`         |
| 四支個人設定測試，下列指令可重跑                                                             | 驗收獨立重跑 84/84，無略過，退出 0                 |
| `pnpm --filter frontend test --maxWorkers=2`                                                 | 123 支測試檔，1,786/1,786 案例通過，無略過，退出 0 |
| `pnpm --filter frontend lint`、`typecheck`、`build`、`api:generate`、`pnpm check:specs`      | 退出 0，正式建置與前次相同，API 產物無差異         |

### 人工驗收步驟（留作紀錄）

1. 在基準及驗收提交各執行下列指令，輸出到各自的暫存檔。對照 `hits`、`malformed` 應只有一筆 S59 誤標消失。用 `cmp` 比較兩份頁面報告，應一致。
   ```sh
   node --input-type=module -e 'import { scanTestTags } from "./scripts/check-scenario-coverage.mjs"; console.log(JSON.stringify(scanTestTags(process.cwd())))'
   node scripts/check-scenario-coverage.mjs --offline --page 01-04 --json
   ```
2. 在驗收提交以專案鎖定依賴執行下列指令。核對四支檔案均通過，以及 GET 失敗和重試還原測試仍在。
   ```sh
   pnpm --filter frontend exec vitest run --maxWorkers=2 \
     src/app/profile-page.test.tsx \
     src/features/account-profile/profile-info-section.test.tsx \
     src/features/account-profile/password-section.test.tsx \
     src/features/account-profile/notification-preferences/notification-section.test.tsx
   ```
3. 依 DoD 重跑完整測試與建置。兩個 checkout 以相同環境建置後，用 `diff -rq` 比較 `frontend/dist`。本次驗收使用既有 MSW 測試，無須另外啟動服務或準備登入帳號。

### 缺陷

無。

### 待處理

無。本次沒有驗收項目移交。
