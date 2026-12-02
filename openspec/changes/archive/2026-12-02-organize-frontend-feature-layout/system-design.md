# System Design

## 分層與類別

依 F1 讓流程專用的元件、hook、測試、專用 helper 和媒體資源一起歸位。功能根目錄保留跨流程的狀態與共用實作。共用層、後端類別、請求順序與既有應用程式狀態轉換沿用現行設計。

### 搬移矩陣

來源與落點皆相對於 `frontend/src/features/<feature>/`。每個檔案保留原檔名，搬移組的來源均為該功能根目錄。五個 feature 根 `index.ts` 持續作為唯一的公開入口。僅調整其中匯出來源的相對路徑，前後保留相同的值與型別匯出。功能內使用相對匯入，不加流程層 barrel，不增加跨 feature 邊線。

| Feature           | 現有檔案 | 搬移 | 維持原落點 |
| :---------------- | -------: | ---: | ---------: |
| `account-profile` |       47 |   27 |         20 |
| `auth`            |       62 |   36 |         26 |
| `app-shell`       |       40 |    4 |         36 |
| `dashboard`       |       16 |    3 |         13 |
| `system-health`   |        5 |    0 |          5 |

#### `account-profile/`

換 Email 的入口列、待驗證提示、輸入與已寄送畫面、重寄及倒數是同一條流程。個人資料區塊透過 feature 內部相對路徑取用 Email 列及提示。連結 Google 與通知偏好的表單各自有完整的操作及測試。根目錄仍提供整頁的 `ProfileSections`、`useProfileData`、初始骨架與共用表單元件。`use-password-form` 的 `CurrentCredentialError` 型別繼續供相關流程取用。`frontend/src/app/profile-page.test.tsx` 驗證整頁組合，`frontend/src/test/profile-fixtures.ts` 提供跨測試共用資料，兩者位置沿用。

移入 `email-change/`（18 檔）

```text
back-to-profile-link.tsx  email-change-form.tsx  email-change-page.test-helper.tsx
email-change-view.test.tsx  email-change-view.tsx  email-change.test-helper.tsx
email-row.test.tsx  email-row.tsx  email-sent-panel.tsx  email-sent-view.test.tsx
email-sent-view.tsx  pending-email-change-notice.test.tsx  pending-email-change-notice.tsx
use-email-change-form.ts  use-email-change-resend.ts  use-email-change.ts
use-resend-countdown.test.ts  use-resend-countdown.ts
```

移入 `google-link/`（5 檔）

```text
google-link-confirmation.tsx  google-link-section.test.tsx  google-link-section.tsx
use-google-link-notice.ts  use-google-link.ts
```

移入 `notification-preferences/`（4 檔）

```text
notification-matrix.tsx  notification-section.test.tsx  notification-section.tsx
use-notification-form.ts
```

留在功能根目錄（20 檔）

```text
appearance-section.test.tsx  appearance-section.tsx  avatar-slot.tsx  field-message.tsx
index.ts  notice.ts  password-rules.ts  password-section.test.tsx  password-section.tsx
profile-header.tsx  profile-info-rules.ts  profile-info-section.test.tsx
profile-info-section.tsx  profile-section-card.tsx  profile-sections.tsx
profile-skeleton.tsx  submit-button.tsx  use-password-form.ts  use-profile-data.ts
use-profile-info-form.ts
```

#### `auth/`

Login 的 Google 按鈕與 SVG 仍是同一個相對匯入，SVG 位元組及圖示引用保留。Google 回調處理登入與連結兩種回程，留在根部。申請重設及用連結設定密碼共用 `back-to-login-link.tsx`，由 `password-recovery/` 承接。驗證等待面板由兩個 Email 驗證畫面共用。跨密碼與 Email 驗證流程的連結解析、重試、失效提示及共用登入狀態留在根部。`set-password-rules.ts` 維持同一個密碼政策來源，按遷移路徑調整與 `registration/register-rules.ts` 的匯入。

移入 `login/`（6 檔）

```text
google-g.svg  google-sign-in-button.tsx  login-form.tsx  login-view.test.tsx
login-view.tsx  use-login-controller.ts
```

移入 `registration/`（9 檔）

```text
register-card-skeleton.tsx  register-form.tsx  register-rules.test.ts  register-rules.ts
register-sent-notice.tsx  register-view.test.tsx  register-view.tsx
registration-closed-notice.tsx  use-register-controller.ts
```

移入 `password-recovery/`（14 檔）

```text
back-to-login-link.tsx  forgot-password-form.tsx  forgot-password-view.test.tsx
forgot-password-view.tsx  reset-password-view.test.tsx  reset-password-view.tsx
set-password-form.tsx  set-password-pending-panel.tsx  set-password-rules.test.ts
set-password-rules.ts  set-password-variant.test.ts  set-password-variant.ts
use-forgot-password-controller.ts  use-reset-password-controller.ts
```

移入 `email-verification/`（7 檔）

```text
use-verify-email-change-controller.ts  use-verify-email-controller.ts
verify-email-change-view.test.tsx  verify-email-change-view.tsx
verify-email-view.test.tsx  verify-email-view.tsx  verify-pending-panel.tsx
```

留在功能根目錄（26 檔）

```text
auth-card.test.tsx  auth-card.tsx  auth-layout.tsx  field-error.test.tsx  field-error.tsx
form-error-banner.test.tsx  form-error-banner.tsx  google-callback-handler.test.tsx
google-callback-handler.tsx  guard-link.ts  index.ts  notice.test.ts  notice.ts
one-time-link-retry-panel.test.tsx  one-time-link-retry-panel.tsx
one-time-link-token.test.ts  one-time-link-token.ts  one-time-link-unusable-panel.test.tsx
one-time-link-unusable-panel.tsx  paths.ts  route-guards.tsx  session-query.ts
state-panel.test.tsx  state-panel.tsx  use-sign-out.test.tsx  use-sign-out.ts
```

#### `app-shell/`

`sidebar/` 接收導覽模型、收合狀態及其測試。`route-declaration.ts` 與其測試留在根部，因為其中 `NAV_KEYS` 同時為側欄及 `workspace-tabs/declaration.ts`、`workspace-tabs/serialization.ts` 使用。攔阻提示、任務角色來源、視窗與快捷鍵由殼層的多個流程共用。既有 `workspace-tabs/` 直接沿用，包含原來的 fixture。畫面元件仍由 `frontend/src/components/app-shell/` 提供，應用程式接線仍在 `frontend/src/app/`。

移入 `sidebar/`（4 檔）

```text
sidebar-nav-model.test.ts  sidebar-nav-model.ts  use-sidebar-collapsed.test.ts
use-sidebar-collapsed.ts
```

留在功能根目錄（13 檔）

```text
blocked-notice-state.ts  blocked-notice.test.tsx  blocked-notice.tsx  index.ts
route-declaration.test.ts  route-declaration.ts  shortcut-registry.test.tsx
shortcut-registry.ts  task-role-source.test.tsx  task-role-source.ts  toast-store.test.ts
toast-store.ts  use-shell-viewport.ts
```

沿用 `workspace-tabs/`（23 檔）

```text
close-all-reopen.test.ts  close-all.ts  close-tab.test.ts  close-tab.ts
declaration.test.ts  declaration.ts  identity.test.ts  identity.ts  open-tab.test.ts
open-tab.ts  reconcile-location.test.ts  reconcile-location.ts  reopen-tab.ts
serialization.ts  store.test.ts  store.ts  tab-fixtures.test-helper.ts  tab-flags.ts
tab-model.ts  tab-shortcuts.test.ts  tab-shortcuts.ts  tab-title.test.ts  tab-title.ts
```

#### `dashboard/`

行動入口卡、區塊及其測試共用流程目錄。`focus-ring` 同時供入口卡與載入錯誤使用，留在根部。平台統計、頁首與頁面載入狀態延續既有同放測試。

移入 `action-entry/`（3 檔）

```text
action-entry-card.tsx  action-entry-section.test.tsx  action-entry-section.tsx
```

留在功能根目錄（13 檔）

```text
dashboard-header.test.tsx  dashboard-header.tsx  dashboard-load-error.test.tsx
dashboard-load-error.tsx  dashboard-skeleton.test.tsx  dashboard-skeleton.tsx
dashboard-view.test.ts  dashboard-view.ts  focus-ring.test.ts  focus-ring.ts  index.ts
platform-user-stats.test.tsx  platform-user-stats.tsx
```

#### `system-health/`

開發健康狀態只有一組流程，現有兩組測試已緊鄰各自實作。沿用根目錄和 `index.ts` 註冊 `systemHealth` 語系的行為，保留開發環境的載入邊界。

留在功能根目錄（5 檔）

```text
health-status-panel.test.tsx  health-status-panel.tsx  index.ts
to-health-view-state.test.ts  to-health-view-state.ts
```

### 路徑及行為邊界

- 依逐檔映射處理相對匯入、重匯出、測試內匯入與 mock 的模組指定。在 `frontend/src/` 依實際使用者檢查路由和組裝層仍由 feature 根入口取用相同的名稱，既有路由註冊、守門、路徑常數、登入狀態組合與導頁語意都沿用。
- 靜態資產同樣納入移動清單。比對 `auth/login/google-g.svg` 與基準檔的內容及 `google-sign-in-button.tsx` 的相對匯入，正式建置驗證資產解析成功。
- `useProfileData` 繼續聚合整頁讀取並保留 #886 的第一次等待與稍後區塊內重試判斷。保留 `profile-page.test.tsx` 的頁面組合入口和現有測試身分。驗證 S03、S50、S53 與既有重試案例，S59 的送出失敗案例與現有標記維持基準。

## 關鍵情境

| 情境                     | 驗證方式                                                                                                                                                                                                                                                                                  |
| :----------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 測試案例保留             | 在基準及搬移後執行 `pnpm --filter frontend exec vitest list --no-static-parse --maxWorkers=2 --json <暫存輸出>`。將 JSON 的 `file` 轉為相對 repo 路徑，按逐檔映射將新路徑還原成來源，保留完整 `name`，比較 `(file, name)` 多重集合。基準 `3ae704d1` 為 123 個測試檔、1,786 個已展開案例。 |
| Scenario 追溯保留        | 執行 `node scripts/check-scenario-coverage.mjs --check-input`，用 `scanTestTags` 取前端命中，依同一映射比較 Scenario key、層級與檔案。基準為 188 筆前端標記、0 筆格式錯誤。                                                                                                               |
| 公開入口及路由行為保留   | 比較五個根 `index.ts` 在變更前後匯出的值與型別名稱。前端 lint、typecheck、完整 Vitest 及 production build 依現有 package 指令驗證。以現有 router、guard、個人設定、工作頁籤、登入狀態和開發健康頁測試確認路由、載入邊界與相依資產。                                                       |
| 通知重試保留 #886 的驗收 | 執行原 `frontend/src/app/profile-page.test.tsx` 及搬移至 `notification-preferences/` 的通知測試。首次通知仍待回應時維持五個整頁骨架，首次通知讀取失敗後只讓該區塊讀取，暫扣重試回應時其他欄位可編輯。重試成功與再次失敗均保留原草稿。                                                     |
| 受影響的全端驗證         | 以既有 Playwright 設定跑 `e2e/account/`、`e2e/app-shell/` 與 `e2e/dashboard/`，核對登入、個人設定、信件驗證、側欄、工作頁籤及儀表板行為。分開記錄首次結果與有需要的個案重跑，保留命令、案例數與退出碼。                                                                                   |

## 常駐文件異動

| 文件                                              | 異動                                                                                                                                                                                          |
| :------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/diagrams/architecture/frontend-routes.mdx`  | 更新 §頁面與功能元件、§目錄等現行路徑，補上已存在的流程落點。決策紀錄追加此次變更，既有紀錄保留當時內容。                                                                                     |
| `.notecraft/components/frontend-route-to-api.tsx` | 更新登入與註冊各自的 controller 與 view 測試路徑。四筆分別落到 `auth/login/` 與 `auth/registration/`。                                                                                        |
| 設計系統與其他現行引用                            | 以逐檔映射定位實際受影響的「程式實作」欄位與其他引用。已盤點的 `AuthCard`、`AuthLayout`、`StatePanel` 留在原落點，對應元件頁及 `screen-inventory.md` 引用仍有效。歸檔的驗收證據保留當時路徑。 |

## 資料模型異動

本次無資料模型異動

## 權限檢查點

本次無權限變更。登入狀態、守門、角色導覽判斷、後端授權及資料遮蔽均沿用現有契約。測試集答案隔離由既有後端與測試保護。
