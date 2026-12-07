# Proposal

## Why

`design/prototype/assets/tokens.css` 留有 8 個舊別名（`--color-text-muted`、`--color-text-soft` 與六個 `--color-{error,success,warning}-soft-{bg,border}`），其中 7 個與各自的正式名稱在淺色與深色兩個主題的值逐一相同，只是讓同一個顏色有兩個名字；prototype 另有 49 處仍在用這些別名，前端也沒有任何檢查擋住別名被引入。issue #969 要把它們標棄用、加檢查、把使用處改成正式名稱後刪除，讓 token 只剩一套名稱。#968 已合併，兩單不再同時改 `tokens.css`。

另有一個與 issue 描述不符的事實：`--color-text-soft` 的深色值是 `#A1A1AA`，與 `--color-ink-muted` 的 `#9CA3AF` 不同（issue 稱完全相同，只有淺色成立）。維護者已裁定它不改名、不刪除，只標棄用，待另行裁定。

## What Changes

- `design/prototype/assets/tokens.css`
  - 淺色與深色兩區塊刪除 7 個別名宣告：`--color-text-muted`、`--color-error-soft-bg`、`--color-error-soft-border`、`--color-success-soft-bg`、`--color-success-soft-border`、`--color-warning-soft-bg`、`--color-warning-soft-border`。
  - 刪除無使用處的 `--fg-2`、`--fg-3`（它們指向舊別名）。
  - `--color-text-soft` 保留，註解標明已棄用、深色值與 `--color-ink-muted` 不同、待維護者裁定、前端不得使用；更正 `--color-ink-muted` 註解中不成立的「`--color-text-soft` 共用其值」。
- `design/prototype/` 的 12 個檔案、49 處：7 個別名換成值相同的正式名稱（CSS、內嵌 `<style>`、`annotation-workspace.config.js` 內的字串）。`--color-text-soft` 的 206 處（排除 `tokens.css`，分布於 28 個檔案）與兩處後備色值不動，`--color-primary-soft-bg`（正式名稱）不動。改完畫面須與改之前完全相同（淺色與深色逐元素比對 computed style，差異為 0）。
- 新增前端靜態檢查 `frontend/src/styles/token-aliases.test.ts`：`frontend/src`（含 `theme.css`）不得出現已淘汰別名清單中的任何名稱，包含保留的 `--color-text-soft`。
- `design/system/` 與技能文件只改名稱、語意不變：
  - `components/status-pill.md`、`brand.md`、`design-gaps.md`、`artifact/project/README.md` 中含 7 個被刪別名的位置。
  - `brand.md`、兩份 `label-suite-design/SKILL.md`（`.claude`、`.agents`）、`artifact/project/README.md` 內「某名稱是舊別名」的句子，改成只說 `--color-text-soft` 已棄用保留、新元件用 `--color-ink-muted`，不再提已刪除的名稱。
  - `artifact/token-usage.json` 同步（別名與 `fg-2`、`fg-3` 旁注刪除、`contrast` 清單刪除前景為 `color-text-muted`、`fg-2`、`fg-3` 的條目（`color-ink-muted` 已涵蓋同一組對比）、`color-text-soft` 條目保留並補棄用說明），再以 `scripts/build-design-artifact-tokens.mjs` 重新產生 `artifact/project/tokens.json`，並通過 `--check`。
- 不動：`docs/specs/`、PRD、`bundle.css`、`design/system/handoff/*`、`openspec/changes/archive/*`、`status-pill.md` 內「`-soft-bg` 比 `-bg` 更淡」的語意描述（與 tokens 不符，另案處理，PR 說明記載）。
- 無後端、API、資料模型、migration、常駐文件（`backend-modules.mdx`、`frontend-routes.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`）異動。
- **BREAKING**（僅限設計 token 層）：7 個別名與 `--fg-2`、`--fg-3` 從 `tokens.css` 移除，任何仍引用這些名稱的樣式會失效。盤點結果為 `frontend/src`、`frontend/build` 皆 0 處，prototype 使用處於本 change 一併改完，沒有已知的受影響使用者。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `design-token-mapping`：新增三條 Requirement（皆 ADDED，既有 Requirement 不變）：
  - 「前端不得使用已淘汰的 token 別名」：`frontend/src`（含 `theme.css`）不得使用已淘汰別名清單，且比對不誤判 `--color-primary-soft-bg`；只約束前端使用，不約束 `tokens.css` 是否宣告。
  - 「別名改名後 prototype 畫面不變」：淺色與深色計算樣式差異為 0，被刪別名無殘留。
  - 「設計系統產生物與 tokens.css 一致」：`tokens.json` 重新產生並通過 `--check`，`contrast` 清單不引用已刪 token；一致性檢查與 grep 各自判定可判定的部分。

## Impact

- 程式與設計檔：`design/prototype/assets/tokens.css`、`design/prototype/pages/**` 與 `components-showcase.html` 共 12 個檔案、`design/system/components/status-pill.md`、`design/system/brand.md`、`design/system/design-gaps.md`、`design/system/artifact/project/README.md`、`design/system/artifact/token-usage.json`、`design/system/artifact/project/tokens.json`（產生物）、`.claude/skills/label-suite-design/SKILL.md`、`.agents/skills/label-suite-design/SKILL.md`。
- 測試：新增 `frontend/src/styles/token-aliases.test.ts`；既有 `tokens-usage.test.ts` 不改。
- 相依：前端經 `virtual:design-tokens.css` 取 `tokens.css` 自訂屬性，取出結果少 16 行宣告，`theme.css` 的對照不受影響。`scripts/check-handoff-pin.mjs` 會因 prototype 變動發出 WARN，不擋合併（依 #854 事後重跑 handoff）。
- 授權：`design/prototype/` 不在 `/sdd` 授權內，本 change 的改動只來自 issue #969 維護者 2026-12-07 的核准，限不改變畫面的別名換名。

### 引用的需求來源

- GitHub issue #969（問題描述、三項待辦、維護者 2026-12-07 裁定與規劃中的決定留言）。
- 本 change 無對應的 `docs/specs/` 規格，`docs/specs/` 內沒有出現這些別名；技術 change 無規格可追溯時，Requirement 追溯到 `openspec/specs/design-token-mapping` 既有條文與 issue #969。
- `openspec/config.yaml` context（畫面以 `design/prototype/pages/` 為準；token 只用 `tokens.css` 與 label-suite-design 的語意名稱）、`AGENTS.md`（Ready gate、What `/sdd` authorizes）。
- 上游產出：`system-analysis.md`（盤點、待決問題 1–8，皆已決）、`system-design.md`（別名清單、編輯計畫、檢查設計）、`ui-design.md`（改名對照與驗證計畫；開放項由主 session 裁定如上）、`api-contract.md`（無 API 變更）。

### 待決問題

system-analysis 待決問題 1–8 與 ui-design 待決問題 1–3 皆已裁定，無新增。技術項：`contrast` 引用未宣告 token 時腳本會失敗（已知，見 design 決策 5）；computed style 全頁比對量過大時縮小範圍須在 `acceptance.md` 說明。畫面比對的基準取分支起點的唯讀 worktree（design 決策 6），不是 main checkout。
