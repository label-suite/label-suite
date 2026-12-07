## ADDED Requirements

### Requirement: 前端不得使用已淘汰的 token 別名

`frontend/src` 的原始檔（含 `src/styles/theme.css`）SHALL NOT 出現已淘汰的 token 別名：`--color-text-muted`、`--color-text-soft`、六個 `--color-{error,success,warning}-soft-{bg,border}`、`--fg-2`、`--fg-3`。比對 MUST 以整個名稱為單位，正式名稱（如 `--color-primary-soft-bg`）MUST NOT 被判為別名。本條只約束前端使用，不約束 `tokens.css` 是否宣告（`--color-text-soft` 保留宣告並標棄用）。

來源：issue #969 待辦（加檢查禁止前端使用別名）與維護者 2026-12-07 裁定（`--color-text-soft` 保留並標棄用）；clarification T5；既有 Requirement「元件只用語意變數且對照層不寫色值」（對照層只指向正式名稱）。

#### Scenario: 前端原始檔不含任何已淘汰別名

- **WHEN** 掃描 `frontend/src` 內的 `.ts`、`.tsx`、`.css` 檔（含 `src/styles/theme.css`），排除檢查測試檔本身
- **THEN** 沒有任何檔案含清單中的名稱
- **AND** 掃描範圍包含 `src/styles/theme.css`

#### Scenario: 清單內每個名稱都能被比對到

- **WHEN** 對每個已淘汰別名各構造一段只含該名稱的 `var(...)` 文字，套用比對規則
- **THEN** 每一段都被判為命中，包含 `--color-text-soft`

#### Scenario: 正式名稱不被誤判為別名

- **WHEN** 對含 `--color-primary-soft-bg`、`--color-error-bg`、`--color-ink-muted` 的文字套用比對規則
- **THEN** 沒有任何一個被判為命中

#### Scenario: 前端出現別名時檢查失敗並指出檔名與別名

- **WHEN** 某個 `frontend/src` 檔案含 `var(--color-success-soft-bg)`
- **THEN** 前端測試失敗
- **AND** 失敗訊息含該檔路徑與 `--color-success-soft-bg`

#### Scenario: tokens.css 仍宣告保留的別名不影響前端檢查

- **WHEN** `tokens.css` 仍宣告 `--color-text-soft`，且 `frontend/src` 沒有使用它
- **THEN** 前端檢查通過

### Requirement: 別名改名後 prototype 畫面不變

把 `design/prototype/` 的舊別名換成值相同的正式名稱後，受影響頁面在淺色與深色主題下每個元素的計算樣式 SHALL 與改名之前相同（差異數 0）。改名 MUST 只置換名稱本身；被刪的 7 個別名（`--color-text-muted` 與六個 soft 別名）在 `design/prototype/` 與 `design/system/`（`bundle.css` 除外）MUST NOT 殘留，`--color-text-soft` 的使用處數 MUST 不變。

來源：issue #969 維護者 2026-12-07 裁定（design/ 核准限不改變畫面，改完畫面須與改之前完全相同）；clarification T6、T3。

#### Scenario: 淺色主題的計算樣式與改名之前相同

- **WHEN** 以改名之前的 prototype 與改名之後的 prototype 各載入含別名的頁面（`components-showcase.html`、`admin/role-settings`、`admin/user-management`、`annotation/annotation-list`、`annotation/annotation-workspace`、`account/profile`、`task-management/task-new`、`task-management/task-detail`、`dashboard`）於淺色主題，逐元素擷取 `color`、`background-color`、四邊 `border-*-color`、`outline-color`、`box-shadow`、`text-decoration-color`、`fill`、`stroke`、`caret-color`，頁面含各頁既有的 `state-*`、`modal-*`、`role-*` 視圖
- **THEN** 兩份擷取結果逐元素逐屬性的差異數為 0

#### Scenario: 深色主題的計算樣式與改名之前相同

- **WHEN** 同上頁面與狀態於深色主題（`html[data-theme]` 為 `dark`）擷取
- **THEN** 兩份擷取結果的差異數為 0

#### Scenario: 動態注入的樣式一併不變

- **WHEN** 載入由 `annotation-workspace.config.js` 注入元素的標註工作區頁面，淺色與深色各一次
- **THEN** 注入元素的底色與邊框色與改名之前相同

#### Scenario: 被刪除的別名沒有殘留

- **WHEN** 在 `design/prototype/`、`design/system/`（不含 `bundle.css`）、兩份 `label-suite-design/SKILL.md` 搜尋 7 個被刪別名
- **THEN** 命中數為 0

#### Scenario: 保留的別名與正式名稱沒有被誤改

- **WHEN** 在 `design/prototype/` 排除 `assets/tokens.css` 後計算 `--color-text-soft` 與 `--color-primary-soft-bg` 的出現處數
- **THEN** 兩者都與改名之前相同（`--color-text-soft` 為 206 處，分布於 28 個檔案）
- **AND** `tokens.css` 內 `--color-text-soft` 的宣告在淺色與深色區塊各恰好一個

#### Scenario: 改名只置換名稱

- **WHEN** 以逐詞差異檢視 `design/prototype/` 的改動
- **THEN** 每一個被刪除的詞與新增的詞恰為「舊別名 → 對應正式名稱」的一組，沒有其他字元變動

### Requirement: 設計系統產生物與 tokens.css 一致

`design/system/artifact/project/tokens.json` SHALL 由 `tokens.css` 與 `token-usage.json` 產生、不得手改，`tokens.css` 刪除別名後 MUST 重新產生，不一致時檢查 MUST 失敗。`token-usage.json` 的旁注與 `contrast` 前景色 MUST 只引用 `tokens.css` 仍宣告的 token：已刪別名與 `--fg-2`、`--fg-3` 的 `contrast` 條目一律刪除（`color-ink-muted` 已涵蓋 `color-text-muted` 的同一組對比，不是改名），保留的 `--color-text-soft` 條目保留並標棄用。

來源：issue #969 維護者 2026-12-07 裁定（同步 `token-usage.json`、重新產生 `tokens.json` 並以 `--check` 驗證）；clarification T7；`design/system/artifact/README.md`。

#### Scenario: 刪除別名後重新產生的檔案通過一致性檢查

- **WHEN** `tokens.css` 已刪除 7 個別名與 `--fg-2`、`--fg-3`，`token-usage.json` 已同步，重新產生 `tokens.json` 後執行一致性檢查
- **THEN** 檢查通過
- **AND** `tokens.json` 不含已刪除的 token，仍含 `--color-text-soft`

#### Scenario: 旁注指向未宣告的 token 時失敗

- **WHEN** `token-usage.json` 為 `tokens.css` 未宣告的 token 保留旁注，執行產生
- **THEN** 執行（含一致性檢查）以非 0 結束碼失敗，訊息指出該 token

#### Scenario: tokens.json 的值與 tokens.css 不符時一致性檢查失敗

- **WHEN** `tokens.json` 中某個 token 的值與 `tokens.css` 宣告的值不同，執行一致性檢查
- **THEN** 檢查以非 0 結束碼失敗，訊息含該 token 名稱與兩邊的值

#### Scenario: 對比清單不引用已刪除的 token

- **WHEN** 檢視 `token-usage.json` 的 `contrast` 清單
- **THEN** 前景色沒有 `color-text-muted`、`fg-2`、`fg-3`
- **AND** `color-ink-muted` 的條目仍涵蓋 `color-text-muted` 原有的對比組合
- **AND** `color-text-soft` 的條目仍在
