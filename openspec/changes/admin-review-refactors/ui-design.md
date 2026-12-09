# UI Design

本次是不改畫面的前端重構（#998 的重構二與重構三），沒有新增或變更任何畫面、路由、文案、控制項。重構一是後端稽核時鐘，與本檔無關。本檔只寫兩件事：結構怎麼改，以及怎麼證明「畫面與行為不變」。沒有 prototype 對照，因為沒有畫面變更；行為不變的依據是規格 06-01 §異動紀錄、06-02 §操作紀錄抽屜第 11 條、Q32、S63（兩個抽屜讀取失敗顯示同一套文字、追蹤碼與重試）。

## 頁面與路由

本次無路由異動。受影響的兩個既有頁面如下。

| 路由       | 頁面                                 | 對應的規格                              | 需要的角色 |
| :--------- | :----------------------------------- | :-------------------------------------- | :--------- |
| 既有，不變 | `UserManagementPage`（異動紀錄抽屜） | 06-01 §異動紀錄、S55、S58               | 系統管理員 |
| 既有，不變 | `RoleSettingsPage`（操作紀錄抽屜）   | 06-02 §操作紀錄抽屜、Q29、Q32、S62、S63 | 系統管理員 |

進入方式、離開與返回都不變：兩個抽屜仍由列上按鈕或「操作紀錄」開啟，關閉後焦點回到開啟它的按鈕。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

| 節                                                      | 異動                 | 摘要                                                                                                                                                   |
| :------------------------------------------------------ | :------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 路由表                                                  | 無                   | 路徑、頁面元件、規格編號、Logic Flow 節點都不變                                                                                                        |
| `UserManagementPage` 與 `RoleSettingsPage` 兩列的元件欄 | 待改（實作 PR 內改） | `audit-log/` 補上 `AuditLogReadFailed`、`AuditLogLoading`；兩個抽屜改用它們；`RoleAuditLogSheet` 欄位裡的 `skeleton`、`alert` 說明改為經這兩個元件使用 |
| 前端骨架                                                | 無                   | 沒有動到 HTTP 邊界、生成的 hooks、MSW mock、元件展示頁                                                                                                 |

這一步依指示只寫 `ui-design.md`，沒有先改 `frontend-routes.mdx`；上表兩列的元件欄待實作 PR 一併更新。

## 元件樹

### 重構二：稽核抽屜的狀態元件

兩個抽屜的外框（`Sheet`）、標題、副標、關閉鈕與焦點處理維持各自的寫法，只有「載入中」與「讀取失敗」兩塊抽成共用元件。

```text
AuditLogSheet（使用者管理）              features/admin/audit-log/audit-log-sheet.tsx，沿用
├─ Sheet / SheetContent / SheetHeader…   sheet.md：沿用 frontend/src/components/ui/sheet.tsx
└─ AuditLogContent（檔內元件，不變）
   ├─ AuditLogReadFailed                 alert-banner.md：新建，放 frontend/src/features/admin/audit-log/audit-log-read-failed.tsx
   │    └─ TraceIdLine                   設計系統無對應規格：沿用 frontend/src/components/trace-id-line.tsx
   ├─ AuditLogLoading                    skeleton.md：新建，放 frontend/src/features/admin/audit-log/audit-log-loading.tsx
   ├─ EmptyCompact                       empty-state.md：沿用 frontend/src/components/ui/empty.tsx
   └─ AuditLogEntryList                  設計系統無：沿用 frontend/src/features/admin/audit-log/audit-log-entry-list.tsx

RoleAuditLogSheet（角色設定）            features/admin/role-settings/role-audit-log-sheet.tsx，沿用
├─ Sheet / SheetContent / SheetHeader…   sheet.md：沿用 frontend/src/components/ui/sheet.tsx
└─ RoleAuditLogContent（檔內元件，不變）
   ├─ AuditLogReadFailed                 同上，從 ../audit-log/ 的兩個檔匯入（同一個 feature 內，F1 允許）
   ├─ AuditLogLoading                    同上，count 為 3（首次）或 1（下一頁）
   ├─ NextPageSentinel                   檔內元件，不變
   └─ RoleAuditLogEntryList              沿用
```

放置理由：兩個抽屜都屬 `features/admin`，只有一個 feature 用到，依 F5 留在 feature、不進 `components/`；放 `audit-log/` 而非 `role-settings/` 是 issue 指定，且 `role-settings` 的檔案匯入同一 feature 的 `../audit-log/` 不違反 F1（「feature 內的檔案可以互相匯入」）。依 F5「一個檔案一個主要元件」，兩個元件各一檔。

props：

| 元件                 | props                                   | 說明                                                                                                                                                             |
| :------------------- | :-------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AuditLogReadFailed` | `error: unknown`、`onRetry: () => void` | 內部用 `traceIdOf(error)` 取追蹤碼，文案取 `admin:state.unavailable`、`admin:state.retry`；其餘版面是現況那段 `Alert variant="error"`，圖示 Lucide `CircleAlert` |
| `AuditLogLoading`    | `count: number`                         | 內部畫 `count` 條 `h-28 w-full rounded-lg` 的骨架條，外層 `aria-busy="true"`，內含 `role="status"` 的 `sr-only` 文字 `admin:state.loading`                       |

不收 className、不收文案 props，因為兩邊現況文案完全相同，不需要參數。

### 重構三：中性通知型別

```text
ToastNotice（中性型別，新建）            toast.md：沿用文案與變體規則，型別新建，放 frontend/src/components/ui/toast-notice.ts（暫採，見待決 3）
├─ AdminNotice   features/admin/notice.ts           改為 `type AdminNotice = ToastNotice`；`Notify` 不動
├─ ToastRequest  features/app-shell/toast-store.ts  改為 `type ToastRequest = ToastNotice`；`ToastEntry` 仍是它加 `key`
└─ ShellNotice   components/app-shell/types.ts      改為 `ToastNotice & { key: number }`（或沿用中性檔提供的帶 key 型別）
```

中性型別的欄位就是現況三份共有的五個：`variant: ToastVariant`、`message`、`description?`、`traceId?: string | null`、`placement?: ToastPlacement`。三份的 JSDoc 差異（`traceId` 註記引用 design D4 或 D4、D7）合併成一份，保留較完整的 D4、D7。`key` 不進中性型別：`AdminNotice` 沒有 key，只有 `ToastEntry` 與 `ShellNotice` 有；也不改 `Toast` 元件 props（`components/ui/toast.tsx` 第 100 行附近的 `variant: ToastVariant`）。

三處使用端（`notice.ts` 的 `Notify`、`use-matrix-save.ts`、`user-action-notices.ts`、`user-error-notice.ts`、兩個 test helper、`toast-store.ts`、`app-shell.tsx`、`shell-main.tsx`）的匯入名稱與簽章都不變，因為三個既有名稱保留為別名；只有型別宣告處改。

## 資料來源

| 區塊                   | operationId                                                                   | 快取鍵／失效時機 |
| :--------------------- | :---------------------------------------------------------------------------- | :--------------- |
| 使用者管理異動紀錄抽屜 | `listAccountChanges`（`useListAccountChanges`，固定 `limit=100`、`offset=0`） | 不變             |
| 角色設定操作紀錄抽屜   | `listRoleMatrixChanges`（`useInfiniteQuery`，一次 20 筆，依 `id` 去重）       | 不變             |
| 通知                   | 無（純 UI 型別）                                                              | 不適用           |

查詢與分頁邏輯維持各自的寫法，不合併成共用 hook。

## 畫面狀態

沿用現況，不改任何一種。

| 狀態                          | 呈現                                                                                                                         |
| :---------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| loading                       | 三條卡片高的骨架條；下一頁載入時角色抽屜在清單尾端一條。外層 `aria-busy="true"`，`role="status"` 的 `sr-only`「載入中」      |
| error                         | 錯誤橫幅「平台暫時沒有回應」、追蹤碼行、「重試」按鈕；抽屜保持開啟。角色抽屜的下一頁失敗時橫幅畫在清單尾端並保留已讀到的紀錄 |
| empty                         | `EmptyCompact`：使用者管理「尚無異動紀錄」（S58，不是錯誤）、角色設定「尚無操作紀錄」（S62）                                 |
| 無權限（403／延續不了的 401） | 抽屜內容回 `null`，呼叫 `onAccessLost` 交給外層處理，不變                                                                    |
| 欄位被遮蔽                    | 本次不涉及                                                                                                                   |
| 表單驗證與送出中              | 不適用，這兩個抽屜沒有表單                                                                                                   |
| 測試集答案不外露              | 不變；本次沒有新增任何顯示資料，通知型別只有文案與追蹤碼                                                                     |

### 兩個抽屜現況逐項對照

逐字讀過兩份原始碼。載入中與讀取失敗的區塊逐項相同，沒有需要變成 props 的文案或樣式差異。

| 項目                   | `audit-log-sheet.tsx`                                                                                                                                                                                                 | `role-audit-log-sheet.tsx`                                                            | 抽成共用？                                           |
| :--------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------ | :--------------------------------------------------- |
| 錯誤橫幅結構           | `Alert variant="error" className="items-center"`、`CircleAlert`（`aria-hidden`）、`AlertDescription` 為 `flex flex-wrap items-center justify-between gap-(--space-sm)`、左欄 `flex min-w-0 flex-col gap-(--space-xs)` | 完全相同                                                                              | 是                                                   |
| 錯誤文案               | `admin:state.unavailable`、`admin:state.retry`                                                                                                                                                                        | 相同                                                                                  | 是，不用 props                                       |
| 追蹤碼                 | `TraceIdLine traceId={traceIdOf(query.error)}`                                                                                                                                                                        | `traceIdOf(error)`，error 由呼叫端傳入                                                | 是，props 是 `error`                                 |
| 重試按鈕               | `Button type="button" variant="outline" size="sm"`                                                                                                                                                                    | 相同                                                                                  | 是                                                   |
| 重試動作               | `query.refetch()`                                                                                                                                                                                                     | 首頁失敗 `query.refetch()`；下一頁失敗 `query.fetchNextPage()`                        | 否，以 `onRetry` 傳入，各自決定                      |
| 何時顯示錯誤           | `query.error !== null && !query.isFetching`                                                                                                                                                                           | 首頁：`pages === undefined && isError && !isFetching`；下一頁：`isFetchNextPageError` | 否，判斷留在各抽屜                                   |
| 載入骨架               | 3 條，`h-28 w-full rounded-lg`，`gap-3`，`aria-busy`、`role="status"` `sr-only`「載入中」                                                                                                                             | 相同；另有下一頁載入 1 條                                                             | 是，props 是 `count`                                 |
| 焦點回到開啟鈕         | `onCloseAutoFocus` 呼叫 `returnFocus.focus()`                                                                                                                                                                         | 相同                                                                                  | 否，留在抽屜外框                                     |
| Esc                    | `SheetContent` 另掛 `onKeyDown`，按 Esc 呼叫 `onClose`（註解：錯誤 toast 在上層時 Esc 歸 toast，面板內 Esc 仍關面板）                                                                                                 | 沒有這個 handler，只靠 Radix 預設的 `onOpenChange`                                    | 否，**這是兩者既有的差異**，抽屜外框保持原狀，不合併 |
| 標題、副標、關閉鈕文案 | `audit.title`、`audit.subtitle`（帶姓名）、`audit.close`                                                                                                                                                              | `roleSettings.history.*`                                                              | 否，各自                                             |
| 分頁                   | 一次讀 100 筆，無分頁                                                                                                                                                                                                 | 20 筆一批，捲到底再讀                                                                 | 否，維持各自                                         |

唯一的既有差異是 Esc 的 `onKeyDown`，它在抽屜外框，不在要抽出的兩塊裡，所以不影響共用元件的 props。是否該對齊（角色抽屜是否也該有這個 handler）是現況缺口，本單不處理，不列入重構。

## 版面與控制項對照

本次沒有畫面變更。驗收只需確認兩個抽屜的載入中與讀取失敗畫面和改動前一致，所以不逐斷點寫版面預期，改寫下列可比對的不變項。比對基準是改動前 `main`（`177a1bb6`）的同一畫面，不是 prototype；沒有原型視圖異動，也沒有已核可例外。

| 區塊                   | 視窗寬度                                    | 原型視圖          | 畫面狀態                 | 可驗證的預期                                                                                                               | 已核可例外 |
| :--------------------- | :------------------------------------------ | :---------------- | :----------------------- | :------------------------------------------------------------------------------------------------------------------------- | :--------- |
| 使用者管理異動紀錄抽屜 | 桌面 1470（從右側滑出）、手機 390（從底部） | 沿用改動前 `main` | 載入中                   | 三條同高、寬度填滿的骨架條，間距相同；讀屏讀出「載入中」                                                                   | 無         |
| 使用者管理異動紀錄抽屜 | 桌面 1470、手機 390                         | 同上              | 讀取失敗                 | 橫幅內左側為「平台暫時沒有回應」與追蹤碼，右側為「重試」；窄時「重試」可換行；按「重試」重讀且抽屜保持開啟；Esc 仍關閉抽屜 | 無         |
| 角色設定操作紀錄抽屜   | 桌面 1470、手機 390                         | 同上              | 載入中、下一頁載入       | 首次三條骨架；捲到底時清單尾端出現一條                                                                                     | 無         |
| 角色設定操作紀錄抽屜   | 桌面 1470、手機 390                         | 同上              | 讀取失敗（首頁、下一頁） | 與上一個抽屜的橫幅外觀完全相同；下一頁失敗時橫幅在清單尾端、已讀到的紀錄仍在；「重試」只重讀失敗的那一頁                   | 無         |
| 通知（三處）           | 桌面 1470、手機 390                         | 沿用改動前 `main` | 顯示中                   | 各種通知的變體、文案、追蹤碼列、位置（預設置中、角色設定右下）與停留時間不變                                               | 無         |

寫成「對照改動前」而非 prototype 的原因：本單不改畫面，改動前 `main` 才是比對基準；現有 `audit-log-sheet.test.tsx`、`role-audit-log-sheet.test.tsx` 與各 `render-*.test-helper.tsx` 的測試要全部不改而通過。

## 元件與 design token

沒有新增或變更任何 token。共用元件原樣搬動現有 class，沿用 `--space-sm`、`--space-xs` 與 `Alert` 的 error 變體、`Skeleton` 的既有語意 token，不寫色碼。圖示維持 Lucide `CircleAlert`。

## 通知型別：待查證與放置

### 待決 4 查證結果：集合完全一致

| 來源                                                            | 值                                                                           |
| :-------------------------------------------------------------- | :--------------------------------------------------------------------------- |
| `components/ui/toast.tsx` 的 `toastVariantValues`               | `success`、`info`、`warning`、`error`（`as const`，`ToastVariant` 由它推出） |
| `components/app-shell/types.ts` 的 `ShellNotice.variant`        | `"success" \| "info" \| "warning" \| "error"`                                |
| `features/admin/notice.ts`、`features/app-shell/toast-store.ts` | 都直接用 `ToastVariant`                                                      |

四個字面值與 `ToastVariant` 的集合與順序都一致，因此 `ShellNotice.variant` 改成取自 `ToastVariant` 為純型別收斂，沒有行為變更。另外三份的 `placement` 已經都用 `ToastPlacement`。三份真正的差異只有：`ShellNotice` 與 `ToastEntry` 有必填 `key`、`AdminNotice` 沒有；`traceId` 的 JSDoc 引用不同。

### 待決 3：放 `components/` 或 `lib/`

F1 的層表：`components` 只能 import `lib`、`lib` 不 import 任何一層（eslint boundaries：`components` 僅允許到 `lib`，`lib` 沒有任何允許項）；`features` 可 import `components`、`api`、`lib`；`features` 之間不得互相 import。

| 放法                                                  | 符合                                                                                                                                                                                                                                                                                                                                                                                                                                           | 違反或風險                                                                                                                                                                                                                                                                                                                                                                                                 |
| :---------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `components/ui/toast-notice.ts`（或併進 `toast.tsx`） | F1：`features/admin`、`features/app-shell` 都可往下匯入；`components/app-shell` 匯入同層的 `components/ui/toast` 已有先例。F1「`components/ui/` 不認識業務」：通知型別只有文案、變體、位置、追蹤碼，不含業務。F5「共用元件只能放 `components/`」：本型別被 `features/admin`、`features/app-shell`、`components/app-shell` 三處用到，分屬一個以上 feature 與共用層。型別可直接 `import type { ToastVariant, ToastPlacement }`，不重複定義字面值 | 多一個共用層檔案，要列進 `tasks.md` 的共用層異動清單；平行派工的限制（共用層改動不並行）適用                                                                                                                                                                                                                                                                                                               |
| `lib/`                                                | F1：`features` 可 import `lib`                                                                                                                                                                                                                                                                                                                                                                                                                 | **違反 F1**：`lib` 不得 import 任何層，所以 `lib` 的型別不能 `import type` 自 `components/ui/toast`；只好在 `lib/` 重寫 `"success" \| "info" \| "warning" \| "error"` 與 `"bottom-center" \| "bottom-end"` 兩組字面值，等於又造出第四份平行定義，與 #998 要消除的問題相反。若硬要 import 則是下層 import 上層。另外 `lib/` 規定「不含業務」，通知型別雖不含業務，但依附於 toast 元件的變體，語意上屬元件層 |

暫採：放 `frontend/src/components/ui/toast-notice.ts`。依賴 clarification：`sd` 提建議、clarification 拍板；若改選 `lib/`，則 `ToastVariant` 與 `ToastPlacement` 也得一併往下搬，影響面更大，不建議。

## sa 待決 1、2（視窗回焦重讀）

不在這份定案。若併進本單，畫面上可觀察到的差異如下，這會讓「畫面與行為不變」改為「除回焦重讀修正外不變」。

| 情境                                           | 現況                                                                                      | 若併進本單                                                                                                                                                 |
| :--------------------------------------------- | :---------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 系統管理員在使用者管理頁被降級後切回瀏覽器視窗 | 使用者列表（`use-user-list.ts`）因 TanStack 預設在視窗回焦時重讀，讀到 `403` 後被帶離頁面 | 切回視窗不重讀，停留在原頁；只有按「重試」、重新整理、換頁或改篩選、寫入成功後的失效才重讀，行為對齊 07-02 §權限或資料失效 第 4 條與 Q12，也對齊角色設定頁 |
| 使用者管理異動紀錄抽屜開著時切回視窗           | 回焦重讀，內容可能無聲更新                                                                | 若待決 2 納入兩個抽屜：不重讀，內容維持開啟時讀到的；失敗橫幅也不會因回焦而自行出現                                                                        |
| 角色設定操作紀錄抽屜開著時切回視窗             | 同上，且 infinite query 回焦會重讀所有已載入頁                                            | 若納入：不重讀已載入頁                                                                                                                                     |

這些都沒有新的控制項或文案，只有「切回視窗時是否發生網路請求與可能的導頁」。待決 1 選（b）另開單時，本單維持「畫面與行為完全不變」，不需要改上表以外的任何內容。

## 響應式與 a11y

不變。抽屜桌面（768 以上）從右側、手機（767 以下）從底部出現，由 `side` prop 決定，這個 prop 不經過共用元件。a11y 要點在改動後須原樣保留，實作自檢：

- 載入中：容器 `aria-busy="true"`，內有 `role="status"` 的 `sr-only`「載入中」。
- 讀取失敗：圖示 `aria-hidden`；「重試」是 `type="button"`；追蹤碼行的複製行為由 `TraceIdLine` 負責，不動。
- 關閉後焦點回到開啟抽屜的按鈕（`onCloseAutoFocus` 留在各抽屜外框）。
- 錯誤 toast 蓋在使用者管理抽屜上時，Esc 歸 toast，面板內 Esc 仍關面板，維持。

## 待決問題

| #   | 問題                                                                    | 建議                                                             | 依賴                                           |
| :-- | :---------------------------------------------------------------------- | :--------------------------------------------------------------- | :--------------------------------------------- |
| 1   | 通知型別放 `components/ui/toast-notice.ts` 還是 `lib/`                  | 放 `components/ui/`，理由見上表；`lib/` 違反 F1 或造成第四份定義 | clarification；`sd` 在 `system-design.md` 確認 |
| 2   | 回焦重讀（sa 待決 1、2）是否併進本單                                    | 不在這份定案；若併進，畫面差異見上節                             | clarification                                  |
| 3   | 兩個抽屜的 Esc 處理不一致（只有使用者管理那個有 `onKeyDown`）是否算缺口 | 本單不改，保持現況；若維護者要對齊，另開單                       | 維護者                                         |
