# Design

## Context

`design/prototype/assets/tokens.css` 同時有正式名稱與舊別名；7 個別名與正式名稱兩主題值相同，`--color-text-soft` 深色值不同（`#A1A1AA` 對 `#9CA3AF`）。前端經 `virtual:design-tokens.css` 取 `tokens.css` 的自訂屬性，`frontend/src` 與 `frontend/build` 目前 0 處使用別名。本次無後端、API、資料模型、UI 行為變更（見 `api-contract.md`、`ui-design.md`、`system-design.md` §後端與資料）。別名清單與處置見 `system-design.md` §別名清單（單一事實），這裡不重抄。

## Goals / Non-Goals

**Goals:**

- 7 個別名與 `--fg-2`、`--fg-3` 從 `tokens.css` 移除，使用處改成正式名稱，畫面與改之前完全相同。
- `--color-text-soft` 標棄用保留，前端以測試禁止使用。
- 設計系統文件、`token-usage.json`、`tokens.json`、兩份 SKILL.md 與 `tokens.css` 一致。

**Non-Goals:**

- 不改 `--color-text-soft` 的名稱、值或其 206 處使用，不動兩處帶後備色值的寫法。
- 不改 `docs/specs/`、PRD、`bundle.css`、`design/system/handoff/*`、`openspec/changes/archive/*`。
- 不修 `status-pill.md` 的「`-soft-bg` 比 `-bg` 更淡」語意敘述（clarification T4，於 PR 註記）。
- 不處理 `scripts/check-handoff-pin.mjs` 的 WARN（依 #854 事後重跑 handoff）。

## Decisions

1. **別名檢查放 sibling 測試 `frontend/src/styles/token-aliases.test.ts`**，不擴充 `components/ui/tokens-usage.test.ts`。後者只掃 `components/ui/*.tsx` 且一律禁 `--color-*`，語意不同；新檢查要掃整個 `frontend/src` 與 `theme.css`，只能對清單精確比對。替代方案：`scripts/check-*.mjs`（要另接 CI，前端 vitest 已在 CI）。依據：`system-design.md` §別名使用檢查的設計；clarification T5。
2. **比對用整名邊界 `(?![\w-])`**，清單為測試常數 `RETIRED_ALIASES`（10 個名稱，含 `--color-text-soft`、`--fg-2`、`--fg-3`）。測試含「清單每個名稱比對得到自己」「不誤判 `--color-primary-soft-bg`」「掃描集合含 `theme.css`」三類案例，讓「乾淨」有意義。
3. **兩步編輯 `tokens.css`：先標棄用、改完使用處、再刪**，依 `system-design.md` §tokens.css 的編輯計畫，避免懸空參照；每步畫面皆與改前相同，可分開驗證。
4. **prototype 改名用精確字串置換、不換行**，邊界同上；28 個含 `--color-text-soft` 的檔案中只動含 7 個別名的 12 個，且僅置換名稱本身。靜態以逐詞差異驗證每組變動恰為「舊名 → 正式名稱」。依據：`ui-design.md` §附：改名對照、§附：驗證計畫第 6 點。
5. **`token-usage.json` 先改再重產 `tokens.json`**：刪別名與 `fg-2`、`fg-3` 旁注；`contrast` 清單刪除前景為 `color-text-muted`、`fg-2`、`fg-3` 的條目（`color-ink-muted` 已涵蓋同一組對比，是刪除不是改名），`color-text-soft` 保留並補棄用說明（clarification T7）。已知結果：`contrast` 引用未宣告 token 時腳本的 `resolve()` 會失敗（不是靜默），所以 4.1 之後、重產之前先跑一次 `--check` 取得失敗輸出。`--check` 只確認 `tokens.css` 的宣告都在 `tokens.json` 且值相同，不會抓多出來的 token，「`tokens.json` 不含已刪 token」改以 grep 判定。`tokens.json` 只由腳本產生。依據：`system-design.md` §產生物流程。
6. **畫面不變以計算樣式比對證明，基準取分支起點的唯讀 worktree，不用 `git stash`、不碰 main checkout**：main checkout 停在 #968 之前，不是本分支的起點，不能當基準。改前取自 `git merge-base HEAD main`（預期 `0f49b401`）所建的分離 worktree `/Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-969-baseline`（埠 4331），改後取自本 worktree（`PROTOTYPE_PORT=4332 node scripts/serve-prototype.mjs`）；兩者都須重啟 serve 並以頁面文字確認不是舊內容。基準 commit 記進 `acceptance.md`，比對完移除基準 worktree。替代方案：在同一 worktree 先跑一次再改（容易誤讀成已改的內容，且要暫存還原）。驗證腳本與輸出放 scratchpad，不入庫；結果寫進 `acceptance.md`。全頁遍歷量過大時可縮小到命中別名規則的元素，但判定以全頁差異為 0 為準，縮小須在 `acceptance.md` 說明。依據：`ui-design.md` §附：驗證計畫；clarification T6。
7. **文件措辭（clarification T2–T4）**：`brand.md:176`、兩份 SKILL.md 第 45 行、`design/system/artifact/project/README.md:33` 改成只說 `--color-text-soft` 已棄用保留、新元件用 `--color-ink-muted`；`design/system` 改名範圍只含 `status-pill.md`、`brand.md`、`design-gaps.md`、`project/README.md`。`design-gaps.md:29` 引用 `components-showcase.html:379`：改名不換行，只確認 `check-citations --strict` 結果與改前相同；379 對實際行號的既有偏移早於本 change，不在範圍。兩份 SKILL.md 內容必須一致。
8. **Spec 只加 ADDED，不改既有 Requirement**：既有條文未提到別名，新增三條而不是 MODIFIED，避免動到 archive 同步。

## Risks / Trade-offs

- **漏改的使用處會變成無值的 `var()`**：以刪除前 `git grep` 為 0 與計算樣式差異為 0 雙重確認；刪除排在使用處改完之後。
- **基準過期**：main checkout 在 #968 之前，若拿來當基準，差異會混入 #968 的改動而誤判；改用分支起點的唯讀 worktree。
- **`--color-text-soft` 兩主題值不同**：保留是為了不改變深色畫面，代價是 token 仍有一個棄用名稱；以註解與前端測試限制擴散。
- **誤傷 `--color-primary-soft-bg`**：整名邊界比對與負向測試案例擋住。
- **handoff pin 落後**：`check-handoff-pin.mjs` 只 WARN，PR 說明註記，之後重跑 handoff。
- **`bundle.css` 仍含被刪別名**：維護者裁定不動；它不被前端建置讀取，會在重跑 handoff 時更新。
- **遷移與回滾**：無資料遷移、無 Alembic。回滾為還原 commit；`tokens.json` 為產生物，還原後重跑腳本即可。無後端、API、資料模型、常駐文件異動。

## Open Questions

無。
