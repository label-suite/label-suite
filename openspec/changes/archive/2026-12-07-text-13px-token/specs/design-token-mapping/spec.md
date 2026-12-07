## ADDED Requirements

### Requirement: 字級刻度含 13px 的 `--text-meta`

Type Scale SHALL 定義 `--text-meta`（`13px`），且 MUST NOT 更動 Type Scale 既有變數的值。原本寫死 13px 的七處（分頁資訊與頁碼、空狀態、Sheet 說明、稽核紀錄項說明、表單欄位 Label）SHALL 取用 `--text-meta`，渲染仍為 13px。

來源：issue #968 與維護者 2026-12-07 裁定（新增 13px 字級 token，名稱 `--text-meta`，畫面不變）；clarification T1、T2、T4；ADR-005 D3、D4；frontend-agent-rules F6。

#### Scenario: token 檔含 `--text-meta` 且既有字級不變

- **WHEN** 從實際的 `design/prototype/assets/tokens.css` 取出自訂屬性
- **THEN** 結果的 `:root` 區塊含 `--text-meta: 13px`
- **AND** `--text-caption` 仍為 `14px`、`--text-label` 仍為 `12px`

#### Scenario: 七處 13px 改用 token 後計算字級仍為 13px

- **WHEN** 在元件展示頁與使用者管理表單、稽核紀錄頁讀取分頁資訊列、頁碼按鈕、省略號、空狀態面板、Sheet 說明、稽核紀錄項說明、表單欄位 Label 的計算字級
- **THEN** 七處皆為 `13px`，且 `line-height` 與替換前一致

#### Scenario: 已降為 12px 的位置不改用新 token

- **WHEN** 讀取側欄與登入頁中先前依裁定取 `--text-label` 的元素計算字級
- **THEN** 仍為 `12px`

### Requirement: 共用元件不得寫死 px 字級與尺寸，例外須登記理由且不得過期

`components/ui/` 的非測試元件檔（不含 `*.test.tsx`）原始碼 SHALL NOT 含 `[Npx]` 形式的任意值（例如 `text-[13px]`、`ring-[3px]`）；Tailwind 刻度類別、非 px 單位與 token 引用不算寫死。沒有對應 token 的值 SHALL 登記為例外，載明檔案、字面值與非空理由；未登記者 MUST 使測試失敗並列出檔名與字面值。例外 MUST NOT 過期：檔案不在非測試元件檔範圍、已不含該字面值或理由為空時，測試 MUST 失敗。

來源：issue #968 待辦（`tokens-usage.test.ts` 擋寫死 px 與尺寸）與維護者 2026-12-07 裁定；clarification T2、T3；ADR-005 D3、D4；frontend-agent-rules F6。

#### Scenario: 新增寫死的 px 字級會被擋下

- **WHEN** `components/ui/` 某檔含 `text-[13px]` 且未登記為例外，執行 `tokens-usage` 測試
- **THEN** 測試失敗，訊息含該檔名與 `text-[13px]`，並提示改用 token 或登記例外並寫理由

#### Scenario: 規則自證能辨識寫死形式且不誤殺

- **WHEN** 比對 `text-[13px]`、`h-[22px]`、`p-[3px]`、`ring-[3px]`、`w-[min(384px,calc(100vw-32px))]`、`h-[22PX]`
- **THEN** 六者皆匹配
- **AND** `p-3.5`、`text-(length:--text-meta)`、`tracking-[0.05em]` 皆不匹配

#### Scenario: 已登記的例外通過

- **WHEN** `components/ui/` 內僅有的 `[Npx]` 都在例外清單中（資料表表頭 `text-[11px]`、開關的 `h-[22px]`、`p-[3px]`、`translate-x-[18px]`，焦點環 `ring-[3px]`，容器寬度 `w-[min(384px,calc(100vw-32px))]`，與頁籤底線 `shadow-[inset_0_-2px_0_var(--border)]`），且每筆理由非空
- **THEN** 寫死 px 的檢查通過

#### Scenario: 過期的例外會失敗

- **WHEN** 例外清單登記某檔的某字面值，但該檔已不含該字面值
- **THEN** 例外過期檢查失敗，訊息指出該筆例外

#### Scenario: 例外理由為空會失敗

- **WHEN** 例外清單某筆的理由為空字串
- **THEN** 測試失敗

#### Scenario: 例外登記的檔案不在檢查範圍會失敗

- **WHEN** 例外清單某筆的檔案不屬 `components/ui/` 的非測試元件檔（例如測試檔或不存在的檔名）
- **THEN** 測試失敗

#### Scenario: 測試檔內的寫死 px 不算違規

- **WHEN** `components/ui/` 的某個 `*.test.tsx` 含 `ring-[3px]`（例如斷言焦點環類別），而對應元件檔已登記該例外
- **THEN** 寫死 px 的檢查不因該測試檔失敗
- **AND** 例外過期檢查不把測試檔計入
