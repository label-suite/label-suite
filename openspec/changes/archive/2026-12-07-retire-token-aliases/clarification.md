# Clarification

## 檢查範圍

關卡模式：system-analysis、system-design、ui-design、api-contract、proposal。specs、design、tasks 尚未產生，相關檢查項標「後續產物」。

`sa` 的 8 條與 `ui-ux` 的 3 條待決問題已在規劃期間處理完（2026-12-07，見 #969 留言「規劃中的決定」與下方技術決定）。本關卡沒有新的 Q。

## 檢查結論

| 面向             | 結論                                                                                                                | 問題數 |
| :--------------- | :------------------------------------------------------------------------------------------------------------------ | :----- |
| 規格完整性       | 通過：7 個別名改名與刪除、`--fg-2`／`--fg-3` 刪除、`--color-text-soft` 標棄用、前端檢查、文件與產生物同步都在範圍內 | 0      |
| API Contract     | 通過：無 API 變更                                                                                                   | 0      |
| 邏輯一致性       | 問題：ui-design 仍把已決的 3 題列為待決（P1）                                                                       | 1      |
| 可行性           | 通過：prototype 改名只換字不換行；`token-usage.json` → 腳本 → `tokens.json` 流程既有                                | 0      |
| 邊界情況         | 通過：`--color-primary-soft-bg` 是正式名稱，檢查不得誤判；兩處 `var(--color-text-soft, #5E6B7F)` 不動               | 0      |
| 跨功能影響       | 通過：前端 0 處使用別名；`bundle.css` 不動，留待 design-handoff 重跑                                                | 0      |
| 可測試性         | 通過：前端以測試常數擋別名；prototype 以淺色與深色計算樣式比對證明畫面不變                                          | 0      |
| 規格範圍         | 通過：不改 `docs/specs/`、PRD；design/ 改動限維護者核准範圍                                                         | 0      |
| 任務設定驅動     | 通過：不涉任務類型                                                                                                  | 0      |
| 測試集答案不外露 | 通過：只涉樣式                                                                                                      | 0      |

## 決議（Q）

無。

維護者裁定（2026-12-07）：

- `--color-text-soft` 深色值 `#A1A1AA` 與 `--color-ink-muted` 的 `#9CA3AF` 不同，本次不動，只標棄用並註明差異待裁定（前端的取值已於 2026-12-22 定案：改用 `--color-ink-muted`，見 `docs/development/rules/frontend-agent-rules.mdx` F6 的取值通則）；其餘 7 個別名照單處理。issue 所述「值完全相同」對 `--color-text-soft` 深色不成立。
- design/system 文件只改名稱、不改意思；`bundle.css` 不動。
- `token-usage.json` 同步、腳本重產 `project/tokens.json` 並以 `--check` 確認。

主 session 決定（常設授權，2026-12-07）：

- **T1** `--fg-2`、`--fg-3` 沒有使用處，一併刪除。
- **T2** 兩份 `label-suite-design` SKILL.md、`brand.md:176`、`design/system/artifact/project/README.md:33` 提到已刪除名稱的句子，改成只說 `--color-text-soft` 已棄用保留。
- **T3** design/system 改名範圍只含實際使用這 7 個別名的檔案：`status-pill.md`、`brand.md`、`design-gaps.md`、`project/README.md`。
- **T4** `status-pill.md` 的「`-soft-bg` 比 `-bg` 更淡」是語意敘述，不在只改名的範圍，本次不動，於 PR 註記。
- **T5** 別名清單是測試常數，`frontend/src` 與 `theme.css` 一律不得使用（含保留中的 `--color-text-soft`）；比對不得誤判 `--color-primary-soft-bg`。
- **T6** 畫面不變以 prototype 受影響頁面淺色與深色的計算樣式比對證明，基準取 main checkout，不使用 `git stash`。
- **T7** `token-usage.json` 的 `contrast` 清單：已刪別名的前景改為正式名稱，`color-text-soft` 保留。

## 已修正（P）

| 編號 | 位置                     | 問題                             | 修正                  |
| :--- | :----------------------- | :------------------------------- | :-------------------- |
| P1   | `ui-design.md` §待決問題 | 已由 T2–T4 決定的 3 題仍列為待決 | 退回 `ui-ux` 標為已決 |

## 移出本次的驗收標準

無。

## 交給後續產出

- specs：`design-token-mapping` 新增 Requirement「前端不得使用已淘汰的 token 別名」（是「前端不得使用」，不是「tokens.css 不得宣告」），含不誤判 `--color-primary-soft-bg` 的 Scenario；以及「別名改名後 prototype 畫面不變」「設計系統產生物與 tokens.css 一致」。
- tasks：先寫前端別名檢查（紅燈：真實清單或合成輸入）→ tokens.css 標棄用 → prototype 49 處改名（精確字串、不換行）→ 刪除別名與 `--fg-2`／`--fg-3` → 文件與 SKILL.md → `token-usage.json` 與重產 `tokens.json`（先確認 `contrast` 引用不存在 token 時腳本的行為）→ 驗證（計算樣式比對、`git grep` 殘留 0、`--color-text-soft` 仍 206 處、`design-gaps.md:29` 的行號引用仍正確、`check-citations --strict`）；不列本機 `notecraftapp build`。
