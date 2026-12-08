# Clarification

## 檢查範圍

關卡模式：system-analysis、system-design、ui-design、api-contract、proposal。specs、design、tasks 尚未產生，相關檢查項標「後續產物」。

`sa` 的 13 條與 `sd` 的 3 條待決問題已在規劃期間處理完（維護者裁定見 #967 留言 2026-12-07 第二則、「規劃中的決定（2026-12-08）」、「設計階段的維護者裁定（2026-12-08）」）。本關卡沒有新的 Q。

## 檢查結論

| 面向             | 結論                                                                                                                | 問題數 |
| :--------------- | :------------------------------------------------------------------------------------------------------------------ | :----- |
| 規格完整性       | 通過：新位置、薄殼、伺服器掛載、所有讀取端、文件範圍、治理規則都在範圍內                                            | 0      |
| API Contract     | 通過：無 API 變更                                                                                                   | 0      |
| 邏輯一致性       | 問題：ui-design 寫「本次無常駐文件異動」，但 `frontend-routes.mdx` 第 290 行描述 token 讀取路徑，搬移後須更新（P1） | 1      |
| 可行性           | 通過：拆檔後的取出結果已在規劃階段驗證與基準逐位元組相同（8396 bytes，SHA-256 `ebf3f8e6…fd7e90`）                   | 0      |
| 邊界情況         | 通過：伺服器掛載的跳脫路徑、`file://`、docs iframe、展示頁圖庫都有驗證                                              | 0      |
| 跨功能影響       | 通過：Docker、CI 觸發路徑、`build-design-artifact-tokens.mjs`、`check-citations.mjs`、e2e 都有對應修改              | 0      |
| 可測試性         | 通過：逐位元組常駐測試、伺服器掛載測試、prototype 計算樣式比對                                                      | 0      |
| 規格範圍         | 通過：不改 `docs/specs/`、PRD；design/ 改動限維護者核准範圍                                                         | 0      |
| 任務設定驅動     | 通過：不涉任務類型                                                                                                  | 0      |
| 測試集答案不外露 | 通過：只涉樣式與工具                                                                                                | 0      |

## 決議（Q）

無。

維護者裁定（彙整）：正本放 `design/system/tokens/`；`serve-prototype.mjs` 另外開放該目錄，prototype 的 `tokens.css`、`data-palette.css` 留成薄殼，頁面 `<link>` 不改；只改現行文件、歷史不動；改 token 照舊要過 Ready gate；`bundle.css` 只改第 15 行註解的路徑與行號；展示頁圖庫腳本改為讀 `@import` 進來的 `tokens.css`，名稱與順序不變。

主 session 決定（常設授權）：

- **T1** 兩個檔名不變，只放宣告與其註解；新 `tokens.css` 保留原行號（字型 `@import` 那行換成註解），多數行號引用只改路徑。
- **T2** `virtual:design-tokens.css` 逐位元組相同，以提交的基準檔做常駐測試（不用 snapshot），基準檔加入 `.prettierignore`。
- **T3** 這次不重跑 design-handoff；`check-handoff-pin.mjs` 不改，`MASTER.md` 與 `design-handoff.mdx` 寫明改 token 後要手動重跑。
- **T4** `ci-quality-gates` 主規格「不得依路徑跳過」與現行 CI 的落差早於本 change，不在範圍；PR 註記。
- **T5** `design-token-mapping` 的 Purpose 由 `ops` 歸檔時更新為不再綁定 prototype。

## 已修正（P）

| 編號 | 位置                         | 問題                                         | 修正                                |
| :--- | :--------------------------- | :------------------------------------------- | :---------------------------------- |
| P1   | `ui-design.md` §常駐文件異動 | 漏列 `frontend-routes.mdx` 的 token 路徑描述 | 退回 `ui-ux` 補列，由實作者修改該檔 |

## 移出本次的驗收標準

無。

## 交給後續產出

- specs：MODIFIED `design-token-mapping` 中引用舊路徑的 Requirement，標題逐字對照主規格；新增「取出結果與搬移前逐位元組相同」「prototype 經薄殼載入正本（伺服與 `file://`）、畫面不變」「展示頁圖庫列舉不變」。
- tasks：依 system-design 的順序；先寫逐位元組測試與伺服器掛載測試（紅燈）→ 建新檔與薄殼 → 讀取端（extract-tokens、theme.test、e2e、Docker、CI 路徑、兩支腳本）→ 展示頁圖庫腳本 → `bundle.css` 第 15 行 → 行號引用與現行文件、`frontend-routes.mdx` → 治理規則文字（AGENTS.md Ready gate、MASTER.md、F6、design-handoff.mdx）→ 驗證（計算樣式比對以 origin/main 的唯讀 worktree 為基準、`check-citations --strict`、`build-design-artifact-tokens.mjs --check`、前端與 scripts 測試）；worktree 先 `pnpm install`；不用 `git stash`；不列本機 `notecraftapp build`。
