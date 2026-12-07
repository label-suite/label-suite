# System Analysis

## 需求依據

| 來源                                                                           | 章節／編號                                                                    | 摘要（一句）                                                                                                                                                                |
| :----------------------------------------------------------------------------- | :---------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub issue #969                                                              | 問題描述、待辦三項                                                            | `tokens.css` 留有值與正式名稱相同的舊別名；要標棄用、加檢查、把 prototype 用法改成正式名稱後刪除別名                                                                        |
| GitHub issue #969 維護者裁定（2026-12-07）                                     | design/ 核准                                                                  | 可改 `design/prototype/assets/tokens.css` 與使用舊別名的 prototype 檔，限不改變畫面的改動（別名換成值相同的正式名稱），改完畫面須與改之前完全相同；排在 #968 之後（已合併） |
| `AGENTS.md`                                                                    | Ready gate、SDD Workflow「What /sdd authorizes」                              | `design/prototype/` 與 `docs/specs/` 需求不在 `/sdd` 授權內，本單的 design 授權只來自上列維護者裁定                                                                         |
| `openspec/config.yaml` context                                                 | 規則 81 行附近                                                                | 畫面長相以 `design/prototype/pages/` 為準；token 只用 `tokens.css` 與 label-suite-design skill 的語意名稱                                                                   |
| `docs/specs/`                                                                  | 無相關規格                                                                    | 本需求是設計系統的內部整理，沒有對應的業務規格頁；`docs/specs/` 內沒有出現這些別名（已 grep 確認）                                                                          |
| `openspec/specs/design-token-mapping`                                          | §建置只取 token 檔的自訂屬性、語意變數對照                                    | 前端只從 `tokens.css` 取 `:root` 與 `html[data-theme="dark"]` 兩個區塊的自訂屬性；`theme.css` 的對照只指向正式名稱                                                          |
| `design/prototype/assets/tokens.css`                                           | Core Palette、Supporting、Semantic State Colors、Semantic aliases、Dark Theme | 別名的宣告處與值                                                                                                                                                            |
| `design/system/artifact/README.md`、`scripts/build-design-artifact-tokens.mjs` | 全文                                                                          | `project/tokens.json` 由 `tokens.css` + `token-usage.json` 產生，不手改                                                                                                     |

## 範圍

- 這次包含：
  - 盤點所有舊別名（`tokens.css` 宣告、prototype／前端／設計系統文件／產生物／其他的使用處）。
  - 在 `tokens.css` 把別名標棄用並寫明對應的正式名稱；新增檢查，禁止 `frontend/src` 與 `theme.css` 使用別名；prototype 使用處改成正式名稱後刪除別名（issue 三項待辦）。
  - 因刪除別名而必然連動的產生物（`token-usage.json`、`project/tokens.json`）。
- 這次不包含：
  - 不改畫面：任何會讓畫面與改之前不同的值變動。
  - 不改 `docs/specs/`、PRD。
  - 不重做 `--color-primary-soft-bg`（它是正式名稱，不是別名）。
  - `--color-text-soft` 的改名與刪除（保留並標棄用，待維護者另行裁定）；`bundle.css`。

## 盤點

### 一、別名與正式名稱（值已逐一比對 `tokens.css`）

| 別名                          | 正式名稱                 | 淺色                  | 深色                  | 結論                   |
| :---------------------------- | :----------------------- | :-------------------- | :-------------------- | :--------------------- |
| `--color-text-muted`          | `--color-ink-muted`      | `#5E6B7F` = `#5E6B7F` | `#9CA3AF` = `#9CA3AF` | 兩主題相同             |
| `--color-text-soft`           | `--color-ink-muted`      | `#5E6B7F` = `#5E6B7F` | `#A1A1AA` ≠ `#9CA3AF` | **淺色相同，深色不同** |
| `--color-error-soft-bg`       | `--color-error-bg`       | `#FEF2F2`             | `#2A1414`             | 兩主題相同             |
| `--color-error-soft-border`   | `--color-error-border`   | `#FECACA`             | `#5B2222`             | 兩主題相同             |
| `--color-success-soft-bg`     | `--color-success-bg`     | `#F0FDF4`             | `#0F2A18`             | 兩主題相同             |
| `--color-success-soft-border` | `--color-success-border` | `#BBF7D0`             | `#1F5132`             | 兩主題相同             |
| `--color-warning-soft-bg`     | `--color-warning-bg`     | `#FEFCE8`             | `#2A2210`             | 兩主題相同             |
| `--color-warning-soft-border` | `--color-warning-border` | `#FEF08A`             | `#5C4A1A`             | 兩主題相同             |

- 與 issue 描述的差異：issue 稱 `--color-text-soft` 值與 `--color-ink-muted` 完全相同，實際只有淺色成立，深色差 `#A1A1AA`（zinc-400）對 `#9CA3AF`。
- 另有兩個「語意別名」（`tokens.css` 的 `:root` 區塊，約 164–175 行）：`--fg-2: var(--color-text-soft)`、`--fg-3: var(--color-text-muted)`。它們自己是別名，且指向舊別名，刪除舊別名時必須同步改指向（見待決問題 2）。`--fg-1` 指向 `--color-ink`，不受影響。
- 容易誤傷：`--color-primary-soft-bg` 名稱含 `-soft-bg`，但它是正式名稱（淺 `#EEF2FF`／深 `#1E1B4B`），檢查規則不可用 `-soft-bg` 這種寬鬆比對。
- 淺深兩主題只有 `:root` 與 `html[data-theme="dark"]` 兩個區塊宣告 token；`tokens.css` 外沒有任何檔案重新宣告這些別名或 `--color-ink-muted`（`git grep` 確認），沒有 `prefers-color-scheme` 區塊。

### 二、`tokens.css` 內部

- 宣告：淺色 8 行、深色 8 行（各 `text-muted`、`text-soft`、六個 soft）。
- 只有 `--color-text-muted` 帶「deprecated alias」註解（淺 29 行、深 207 行）；`--color-text-soft` 淺色註解寫「same value as --color-ink-muted」，另六個只寫 `/* alias */`（淺色）或沒有註解（深色）。`--color-ink-muted` 的註解（34、212 行）寫著 text-muted 是舊別名，刪除後要同步更新。
- 內部使用：`--fg-2`、`--fg-3`（167、168 行）。除此之外 `tokens.css` 內沒有別的消費者。

### 三、`design/prototype/`（不含 `tokens.css`）：共 28 個檔案、255 處（以 `--名稱` 計）

| 別名                          | 處數 | 檔案數 |
| :---------------------------- | :--- | :----- |
| `--color-text-muted`          | 0    | 0      |
| `--color-text-soft`           | 206  | 28     |
| `--color-error-soft-bg`       | 17   | 9      |
| `--color-error-soft-border`   | 9    | 7      |
| `--color-success-soft-bg`     | 8    | 4      |
| `--color-success-soft-border` | 2    | 2      |
| `--color-warning-soft-bg`     | 9    | 5      |
| `--color-warning-soft-border` | 4    | 3      |

- issue 表中「`--color-text-muted` prototype 1 個檔案」指的是 `tokens.css` 的 `--fg-3`，prototype 頁面實際 0 處。
- 各檔含任一別名的行數（`git grep -c`）：`pages/task-management/task-detail.html` 44、`task-config.css` 35、`pages/annotation/annotation-workspace.html` 20、`pages/dataset/dataset-analysis-detail.html` 16、`pages/annotation/annotation-list.html` 14、`task-new.html` 13、`pages/account/profile.html` 12、`pages/admin/user-management.html` 12、`task-config.engine.js` 10、`annotation-workspace.config.js` 9、`components-showcase.html` 7、`pages/admin/role-settings.html` 7、`pages/shared/sidebar.css` 6、`dataset-analysis-list.html` 6、`stats-entity_recognition.html` 6、`stats-multi_dim.html` 5、`pages/shared/empty-state.css` 4、`stats-free_text.html` 4、`pages/shared/audit-drawer.css` 3、`dashboard.layout.css` 3、`list-page.css` 2、`task-list.html` 2、`stats-sequence_tagging.html` 2、`pages/shared/metric.css`、`modal.css`、`content-tabs.css`、`quality-sequence_tagging.html`、`quality-entity_recognition.html` 各 1。
- 使用形式有三類：CSS／內嵌 `<style>` 的 `var(--…)`；JS 檔（`task-config.engine.js`、`annotation-workspace.config.js`）內的字串；兩處帶後備值 `var(--color-text-soft, #5E6B7F)`（`pages/account/profile.html` 106 行、`pages/shared/sidebar.css` 443 行）。改名時後備值要保留原樣或一併決定（後備值不影響畫面，因為變數有定義）。
- prototype 內沒有重新宣告別名的內嵌 `:root`。

### 四、`frontend/` 與 `theme.css`

- `frontend/src`（含 `src/styles/theme.css`、`src/styles/index.css`）與 `frontend/build`：別名 0 處（`git grep` 確認）。`theme.css` 的語意變數全指向正式名稱（例：`--muted-foreground: var(--color-ink-muted)`）。
- 前端經 `frontend/build/extract-tokens.ts` 取 `tokens.css` 的自訂屬性，並不依賴別名名稱存在；刪除別名後取出結果少 16 行宣告，不影響 `theme.css` 的對照。

### 五、`design/system/`

- 產生物（不手改）：
  - `artifact/project/tokens.json`：15 處；由 `scripts/build-design-artifact-tokens.mjs` 從 `tokens.css` 與 `token-usage.json` 產生，別名會作為獨立 token 出現。
  - `artifact/token-usage.json`（手寫旁注，12 處）：第 20–21、29–30、34–35、39–40 行為別名用途說明，56–57 行為 `fg-2`、`fg-3`，147、149 行 `contrast` 清單以 `color-text-muted`、`color-text-soft` 為前景色。腳本規則：旁注對應的 token 若 `tokens.css` 未宣告，建置失敗（「has a note for --…, which tokens.css does not declare」）；`contrast` 清單引用不存在的 token 的行為需實作階段確認。
- 手寫、由 prototype 抄錄（design handoff 產物，屬 `design/system/`，不在維護者本次核准內）：
  - `artifact/project/components/bundle.css`：20 處（抄自 `pages/shared/*.css` 與 `components-showcase.html`）；README 稱它與 prototype 同步，改 prototype 後它會落後。
  - `artifact/project/README.md`（1）、`components/Breadcrumb/README.md`（2）、`Card/preview.html`（1）、`Pagination/README.md`（1）、`StepIndicator/README.md`（1）。
  - `design/system/components/*.md`：accordion、breadcrumb、chip、empty-state、metric、modal、pagination、sheet 各 1，content-tabs 2，status-pill 3；另 `brand.md` 1、`design-gaps.md` 1、`pages/account-profile.md` 1。
  - `design/system/handoff/*`：0 處。
- 相關檢查：`scripts/check-handoff-pin.mjs` 比對 `design/system/handoff/manifest.json` 記的 `design/prototype/` 樹與目前 HEAD；改了 prototype 會使 pin 落後，該檢查只發出 WARN、不擋合併（依 #854 決議，事後重跑 handoff）。

### 六、其他

- `.claude/skills/label-suite-design/SKILL.md` 與 `.agents/skills/label-suite-design/SKILL.md`（各 45 行）寫「`--color-text-muted` 是 `--color-ink-muted` 的舊別名，新元件不要用」；別名刪除後這句變成對不存在名稱的說明。
- `openspec/changes/archive/*/ui-design.md`（9 份）提到這些別名，屬歷史紀錄，不應改。
- `docs/`（含 `docs/specs/`、`docs/development/`）：沒有別名用法。

### 七、相關檢查

- `frontend/src/components/ui/tokens-usage.test.ts`：只掃 `components/ui/*.tsx`，禁止出現任何 `--color-*`（TOKEN_NAME）、色值與 Tailwind 色盤，等於已間接禁止元件使用別名，但**不涵蓋** `frontend/src` 其他目錄與 `theme.css`；issue 要的「`frontend/src` 與 `theme.css` 不能使用別名」目前沒有檢查。`theme.css` 本來就允許寫 `var(--color-…)`，所以新檢查須對「別名清單」做精確比對。
- `scripts/build-design-artifact-tokens.mjs`（`--check`）：驗證 `tokens.json` 與 `tokens.css`＋`token-usage.json` 一致；別名刪除後必須重新產生並通過 `--check`；`FAMILY_RULES` 不受影響。
- 新檢查的落點（`scripts/check-*.mjs`、`tokens-usage.test.ts` 擴充、或前端 vitest）屬技術設計，留給 sd，這裡不決定。

## 業務流程

不適用：本需求是設計 token 的內部整理，沒有對應的 `docs/specs/` 規格，也沒有使用者可見的業務流程。

## 跨模組依賴

- 前置：#968 已合併（兩單都改 `tokens.css`），無並行修改。
- 被依賴：
  - 前端經 `virtual:design-tokens.css` 取 `tokens.css` 的自訂屬性（能力 `design-token-mapping`），刪別名後取出結果變少，對照層不受影響。
  - 設計系統產生物 `tokens.json` 依賴 `tokens.css`，必須在同一個 PR 重新產生，否則 `--check` 失敗。
  - `design/system/artifact/project/components/bundle.css` 與 `design/system/components/*.md` 是 prototype 的抄錄，本次是否同步見待決問題 3。
- 共用資料：`tokens.css` 的淺／深兩組自訂屬性；`data-palette.css` 不受影響（不含別名）。
- 進行中的其他 change：`openspec/changes/` 只有 `pytest-xdist`，無重疊。既有 capability `design-token-mapping` 的 Requirement 沒有提到別名，是否需要新增一條「別名不得被前端使用」的 Requirement 由 planner 判斷，不在這裡決定。

## 需求矛盾

- issue #969 表格說 `--color-text-soft` 與 `--color-ink-muted` 值「完全相同」，`tokens.css` 的深色區塊（208 行 `#A1A1AA`）與 `--color-ink-muted`（212 行 `#9CA3AF`）不同；同時維護者裁定要求「畫面改完須與改之前完全相同」。這兩點在深色主題下無法同時成立；已由維護者裁定保留 `--color-text-soft`（待決問題 1，已決）。issue 的「值完全相同」對 `--color-text-soft` 深色被推翻，需在 issue 留紀錄。
- `--color-ink-muted` 的註解（34 行）寫「`--color-text-soft` shares the value」，這在深色不成立。
- issue 表稱 `--color-text-muted` 在 prototype 有 1 個檔案使用，實際為 `tokens.css` 內的 `--fg-3`；prototype 頁面為 0。

## 待決問題

來源（全部）：GitHub issue #969 維護者裁定與「規劃中的決定（2026-12-07）」留言。

| #   | 問題                                                                                     | 影響                                                                                                                                                                                                                                                                                           | 狀態 |
| :-- | :--------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 1   | 深色 `--color-text-soft`（`#A1A1AA`）與 `--color-ink-muted`（`#9CA3AF`）不同，怎麼處理？ | **已決（維護者）**：`--color-text-soft` 不動，標棄用並註明深色值與 `--color-ink-muted` 不同、待裁定；prototype 的 206 處使用保留。其餘 7 個別名（`--color-text-muted` 與六個 soft）依 issue 改名後刪除。issue 稱「值完全相同」的說法對 `--color-text-soft` 在深色模式被推翻，需在 issue 記錄。 | 已決 |
| 2   | `--fg-2`、`--fg-3` 怎麼處理？                                                            | **已決（主 session）**：兩者無使用處，直接刪除（`tokens.css`、`token-usage.json`、`tokens.json`、README 提及處同步）                                                                                                                                                                           | 已決 |
| 3   | 設計系統文件是否改？                                                                     | **已決（維護者）**：`design/system/components/*.md`、`brand.md`、`design-gaps.md`、`pages/account-profile.md` 只改名稱、語意不變，且只改被刪除的 7 個別名（含 `--color-text-muted`）；`--color-text-soft` 因保留而不改；`bundle.css` 不動                                                      | 已決 |
| 4   | `token-usage.json`、`tokens.json` 是否納入？                                             | **已決（維護者）**：同步 `token-usage.json`（旁注、`contrast` 清單；`--color-text-soft` 的條目保留並補棄用說明），以 `build-design-artifact-tokens.mjs` 重新產生 `tokens.json`，並以 `--check` 驗證                                                                                            | 已決 |
| 5   | 是否更新兩份 label-suite-design `SKILL.md`？                                             | **已決（主 session）**：兩份（`.claude`、`.agents`）同步更新第 45 行，並補 `--color-text-soft` 為棄用保留                                                                                                                                                                                      | 已決 |
| 6   | 兩處後備色值是否保留？                                                                   | **已決（主 session）**：兩處屬於保留的 `--color-text-soft`，不動                                                                                                                                                                                                                               | 已決 |
| 7   | 新檢查的別名清單與範圍？                                                                 | **已決（主 session）**：別名清單寫成測試常數；`frontend/src` 與 `theme.css` 不得使用任何別名，包含保留的 `--color-text-soft`                                                                                                                                                                   | 已決 |
| 8   | 「畫面相同」如何驗證？                                                                   | **已決（主 session）**：在受影響的 prototype 頁面比對淺色與深色的 computed style                                                                                                                                                                                                               | 已決 |

## 參考檔案

- `design/prototype/assets/tokens.css`
- `design/prototype/pages/**`、`design/prototype/components-showcase.html`
- `design/system/artifact/token-usage.json`、`design/system/artifact/project/tokens.json`、`design/system/artifact/project/components/bundle.css`、`design/system/artifact/README.md`
- `scripts/build-design-artifact-tokens.mjs`、`scripts/check-handoff-pin.mjs`
- `frontend/src/components/ui/tokens-usage.test.ts`、`frontend/src/styles/theme.css`、`frontend/build/extract-tokens.ts`
- `openspec/specs/design-token-mapping/spec.md`
- `.claude/skills/label-suite-design/SKILL.md`、`.agents/skills/label-suite-design/SKILL.md`
- GitHub issue #969（本文與維護者 2026-12-07 裁定）
