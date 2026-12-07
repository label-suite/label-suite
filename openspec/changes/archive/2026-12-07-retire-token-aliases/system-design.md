# System Design

## 分層與類別

本次無後端變更：沒有新增或修改 Router、Service、Repository、Model 或 Pydantic schema，也不動 `backend/app/core/`。以下只描述設計 token 的整理方式。

```mermaid
classDiagram
  class TokensCss {
    design/prototype/assets/tokens.css
    :root 與 html[data-theme=dark] 兩區塊
  }
  class PrototypeFiles {
    28 files, 別名以正式名稱取代
  }
  class TokenUsageJson {
    design/system/artifact/token-usage.json
    手寫旁注與 contrast 清單
  }
  class BuildScript {
    scripts/build-design-artifact-tokens.mjs
  }
  class TokensJson {
    design/system/artifact/project/tokens.json
    產生物
  }
  class AliasGuardTest {
    frontend/src/styles/token-aliases.test.ts
    RETIRED_ALIASES 常數
  }
  TokensCss --> BuildScript : 讀
  TokenUsageJson --> BuildScript : 讀
  BuildScript --> TokensJson : 寫 或 --check
  AliasGuardTest ..> TokensCss : 不讀，只掃 frontend/src
  PrototypeFiles ..> TokensCss : var(--...)
```

### 後端與資料

- 後端：本次無後端變更。
- 資料：本次無資料模型異動；沒有 Alembic migration，也沒有 SQLite／PostgreSQL 差異。

### 別名清單（單一事實）

| 別名                          | 正式名稱                   | 處置                       |
| :---------------------------- | :------------------------- | :------------------------- |
| `--color-text-muted`          | `--color-ink-muted`        | 刪除                       |
| `--color-error-soft-bg`       | `--color-error-bg`         | 刪除                       |
| `--color-error-soft-border`   | `--color-error-border`     | 刪除                       |
| `--color-success-soft-bg`     | `--color-success-bg`       | 刪除                       |
| `--color-success-soft-border` | `--color-success-border`   | 刪除                       |
| `--color-warning-soft-bg`     | `--color-warning-bg`       | 刪除                       |
| `--color-warning-soft-border` | `--color-warning-border`   | 刪除                       |
| `--fg-2`、`--fg-3`            | 無使用處                   | 刪除                       |
| `--color-text-soft`           | 深色值不同，無等價正式名稱 | 保留，標棄用，待維護者裁定 |

`--color-primary-soft-bg` 是正式名稱，不在清單內。

## tokens.css 的編輯計畫

分兩步，每步之後畫面都與改之前相同，因此可分開驗證。

1. 標棄用（不改行為）
   - 淺色與深色兩區塊，七個將刪除的別名統一註解為 `/* deprecated alias of --color-xxx; removed in #969 */` 形式（寫明對應的正式名稱）。
   - `--color-text-soft` 註解寫明：deprecated、淺色與 `--color-ink-muted` 相同、深色 `#A1A1AA` 與 `#9CA3AF` 不同、保留待維護者裁定、前端不得使用。
   - 更正 `--color-ink-muted` 的註解（淺 34 行、深 212 行附近）：不再宣稱 `--color-text-soft` 共用其值（深色不成立）。
2. 刪除（依下列順序，避免出現懸空參照）
   1. 先改完全部 prototype 使用處（見下節驗證），確認 `git grep` 七個別名在 `design/prototype/` 為 0 處。
   2. 刪 `--fg-2`、`--fg-3`（`:root` 的 Semantic aliases 區塊；兩者無使用處，`--fg-2` 原指向保留的 `--color-text-soft`，`--fg-3` 指向 `--color-text-muted`）。`--fg-1` 保留。
   3. 刪淺色區塊七個別名宣告，再刪深色區塊七個。`--color-text-soft` 兩區塊的宣告留下。

prototype 改名機制：對 28 個檔案做精確字串取代，邊界用 `(?![\w-])`，以免 `--color-text-muted` 之類為較長名稱的前綴時被誤傷（`--color-primary-soft-bg` 不含於任何目標字串）。`--color-text-soft` 的 206 處與兩處後備色值不動。JS 檔（`task-config.engine.js`、`annotation-workspace.config.js`）內的字串一併取代。

## 別名使用檢查的設計

- 落點：新增 sibling 測試 `frontend/src/styles/token-aliases.test.ts`，不擴充 `frontend/src/components/ui/tokens-usage.test.ts`。理由：後者只掃 `components/ui/*.tsx` 且以 `--color-*` 一律禁止，語意不同；新檢查要掃整個 `frontend/src` 與 `theme.css`，而 `theme.css` 本來就允許寫 `var(--color-…)`，只能對別名清單做精確比對。搜過：`scripts/check-*.mjs`、`tokens-usage.test.ts`、`extract-tokens.ts`，沒有可重用的別名檢查。
- 別名清單為測試內的常數 `RETIRED_ALIASES`（上表前九個名稱：七個將刪除的、`--color-text-soft`，另含 `--fg-2`、`--fg-3`）。
- 掃描範圍：`import.meta.glob("/src/**/*.{ts,tsx,css}", { query: "?raw", import: "default", eager: true })`，涵蓋 `frontend/src` 全部檔案與 `src/styles/theme.css`、`index.css`；以路徑過濾排除測試檔自己（它含別名清單），其餘不做排除。`frontend/build/` 不在 `src` 內，不掃（0 處，且不依賴別名名稱）。
- 比對：每個別名用 `new RegExp(escape(name) + "(?![\\w-])")`，避免 `--color-primary-soft-bg` 這類被寬鬆比對誤判。
- 測試案例：
  1. 清單每個名稱的規則都能比對到自己（含 `--color-text-soft`），且比對不到 `--color-primary-soft-bg`、`--color-error-bg`，確保「乾淨」有意義（同 `tokens-usage.test.ts` 的 recognises 手法）。
  2. `it.each` 每個來源檔不得出現任何別名。
  3. 掃描範圍含 `theme.css`（斷言路徑集合包含它），避免 glob 悄悄漏掉。
- 錯誤形態：測試失敗即回報檔名與別名；無需執行時機制。與 `tokens.css` 是否仍宣告別名無關（保留的 `--color-text-soft` 仍宣告，但前端不得使用）。

## 產生物流程

```mermaid
flowchart LR
  A[tokens.css 刪除別名] --> C[build-design-artifact-tokens.mjs]
  B[token-usage.json 同步] --> C
  C --> D[project/tokens.json]
  D --> E[node scripts/build-design-artifact-tokens.mjs --check]
```

1. 先改 `token-usage.json`：刪除七個別名與 `fg-2`、`fg-3` 的旁注（第 20–21、29–30、34–35、39–40、56–57 行附近），旁注對應 token 若 `tokens.css` 未宣告腳本會失敗（`has a note for --…, which tokens.css does not declare`）；`--color-text-soft` 旁注保留並補棄用說明；`contrast` 清單（147、149 行附近）中的 `color-text-muted` 前景改為 `color-ink-muted`（若已有同一組則刪除重複項），`color-text-soft` 保留。實作時先確認腳本對 `contrast` 引用不存在 token 的行為（`resolve` 失敗模式），以實測為準。
2. 執行 `node scripts/build-design-artifact-tokens.mjs` 重新產生 `tokens.json`，不手改。
3. 執行 `node scripts/build-design-artifact-tokens.mjs --check` 須通過；同一個 PR 內完成，否則 CI 失敗。
4. 手寫文件（`design/system/components/*.md`、`brand.md`、`design-gaps.md`、`pages/account-profile.md`、`artifact/project/` 各 README 與 preview）只改七個被刪別名的名稱；`bundle.css` 不動（已決）。兩份 `label-suite-design/SKILL.md` 第 45 行同步改寫並補 `--color-text-soft` 為棄用保留。
5. `scripts/check-handoff-pin.mjs` 因 prototype 變動會 WARN，不擋合併，不處理。

## 「畫面相同」的驗證

目標：改前與改後，受影響的 prototype 頁面在淺色與深色主題下，每個元素的 computed style 完全一致。

1. 取基準：在改動前的 commit（`git stash` 不使用；以 `git worktree` 或在同一 worktree 先跑一次再改，輸出存到 scratchpad）啟動 `pnpm prototype`（`scripts/serve-prototype.mjs`，預設 port 4331，`PROTOTYPE_PORT` 可覆寫），用瀏覽器自動化（Playwright）逐頁載入。
2. 頁面範圍：含任一別名的 28 個檔案所屬頁面（`pages/**` 的 html 與 `components-showcase.html`；純 CSS／JS 檔由載入它的頁面涵蓋），含 `task-config.engine.js`、`annotation-workspace.config.js` 動態產生的 DOM。
3. 對每頁、每主題（`document.documentElement.dataset.theme` 設為預設與 `dark`）：遍歷所有元素，擷取 `getComputedStyle` 中會受影響的屬性（`color`、`background-color`、`border-*-color`、`outline-color`、`fill`、`stroke`、`box-shadow`、`text-decoration-color`、`caret-color`）寫成 JSON。動態狀態（hover、焦點、展開）由頁面既有腳本觸發或另行補點擊，至少涵蓋 error／success／warning 區塊所在畫面。
4. 改動後重跑同一腳本，逐元素逐屬性比對，差異數須為 0。
5. 補強：對 `tokens.css` 在改前改後各解析兩主題的所有保留 token 的計算值，確認未被改動的 token 值相同；並以 `git grep` 確認七個別名在 `design/prototype/` 為 0 處、`--color-text-soft` 處數仍為 206。
6. 驗證腳本與輸出放 scratchpad，不入庫；驗證結果寫進 `acceptance.md`。

## 關鍵情境

本需求無對應的 `docs/specs/` 規格與驗收標準；以下情境由 issue 待辦與 `design-token-mapping` 能力導出，標題供 planner 對應 specs。

### Scenario: 前端不得使用已淘汰的 token 別名

```mermaid
sequenceDiagram
  participant Dev as 開發者或 CI
  participant Vitest
  participant Test as token-aliases.test.ts
  participant Src as frontend/src 與 theme.css
  Dev->>Vitest: pnpm test
  Vitest->>Test: 載入
  Test->>Src: import.meta.glob ?raw
  alt 任一檔含別名
    Test-->>Vitest: 失敗，指出檔名與別名
  else 皆無
    Test-->>Vitest: 通過
  end
```

### Scenario: 別名改名後畫面不變

```mermaid
sequenceDiagram
  participant Verifier as 驗證腳本
  participant Serve as pnpm prototype
  participant Page as prototype 頁面
  Verifier->>Serve: 啟動（改前）
  Verifier->>Page: 淺色與深色載入，擷取 computed style
  Verifier->>Serve: 套用改名後重啟
  Verifier->>Page: 重新擷取
  alt 有任一差異
    Verifier-->>Verifier: 回報元素與屬性，修正改名
  else 差異為 0
    Verifier-->>Verifier: 記錄到 acceptance.md
  end
```

### Scenario: 設計系統產生物與 tokens.css 一致

```mermaid
sequenceDiagram
  participant Dev
  participant Script as build-design-artifact-tokens.mjs
  participant Files as tokens.css 與 token-usage.json
  participant Out as tokens.json
  Dev->>Script: 無參數執行
  Script->>Files: 讀取
  Script->>Out: 寫入
  Dev->>Script: --check
  alt 旁注指向未宣告 token 或 tokens.json 過期
    Script-->>Dev: 失敗
  else 一致
    Script-->>Dev: 通過
  end
```

## 常駐文件異動

本次無常駐文件異動

（`backend-modules.mdx` 等後端常駐文件不受影響；`design/system/` 與兩份 `SKILL.md` 屬設計系統文件，異動見上節與 tasks.md。）

## 給使用者的介面說明

本次無共用元件異動（不動 `backend/app/core/`）。

## 權限檢查點

不適用：沒有端點、角色或欄位遮蔽。測試集答案隔離：無（本次不涉及任何資料或 API 回應）。

## 技術待決問題

- `contrast` 清單引用不存在的 token 時 `build-design-artifact-tokens.mjs` 的行為未在規劃階段實測，實作第一步先確認；若會靜默通過，仍須手動清掉別名前景項目。
- computed style 驗證若全頁遍歷量過大，可改為只比對含別名的規則所命中的元素；差異判定以「全頁為 0」為準，縮小範圍須在 acceptance.md 說明。
