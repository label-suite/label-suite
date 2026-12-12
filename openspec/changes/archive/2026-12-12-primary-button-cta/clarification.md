# Clarification

## 檢查範圍

關卡模式。這次檢查 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`、`proposal.md`。specs、design、tasks 還沒產生，那三份才能檢查的項目標成「後續產物」。

維護者 2026-12-11 晚間授權照建議答案進行，以下 Q 全部採用建議答案並留下紀錄，請維護者早上複核。

## 檢查結論

| 面向             | 結論                                                                                                      | 問題數 |
| :--------------- | :-------------------------------------------------------------------------------------------------------- | :----- |
| 規格完整性       | 通過。三顆按鈕對應 03-01、06-01 的 Scenario，規格頁不規定顏色。草圖元素清單由維護者 2026-12-11 核定「做」 | 0      |
| API Contract     | 通過。本次沒有 API 變更                                                                                   | 0      |
| 邏輯一致性       | 通過。五份產物對範圍與不做的項目說法一致                                                                  | 0      |
| 可行性           | 通過。`Button` 已有 `cta` 變體，不需要新增變體或 token                                                    | 0      |
| 邊界情況         | 通過。淺色與深色主題都已列出預期的 token 與色值                                                           | 0      |
| 跨功能影響       | 通過。只動三個功能元件與 `button.md`，共用的 `Button` 不動                                                | 0      |
| 可測試性         | 通過。單元測試驗證 `data-variant="cta"`；量測值記在 PR                                                    | 0      |
| 規格範圍         | 通過。`design/prototype/` 與 `design/system/tokens/` 都不改；`button.md` 只補對照節                       | 0      |
| 任務設定驅動     | 通過，不適用                                                                                              | 0      |
| 測試集答案不外露 | 通過，不適用                                                                                              | 0      |

## 決議（Q）

### Q1–Q3. system-analysis 的三題

- **來源**：`system-analysis.md` §待決問題；#1040 留言「決議（2026-12-12 夜間，依維護者授權採建議答案）」。
- **決議**：
  - `blocked-screen` 的「返回」不改。
  - 不更改變體的名稱。
  - 以單元測試驗證變體；量測值記在 PR。
- **理由**：範圍維持維護者核定的三顆按鈕。
- **已回修**：無，上游已依此撰寫。
- **日期**：2026-12-12

### Q4. 要不要寫 spec delta

- **來源**：`proposal.md` 待決 1。
- **問題**：規格 03-01、06-01 不規定按鈕顏色，delta 無法追溯到 `docs/specs/`。
- **決議**：寫。`task-list` 與 `user-management` 各補一條 Requirement，規定主要行動使用 `cta` 變體。
  - 來源追溯到 #1040 的草圖元素清單（維護者 2026-12-11 核定「做」）、`design/system/components/button.md` 的對照節，以及原型的行號。
  - 依 `openspec/config.yaml`，技術性的 change 若沒有規格頁可追溯，改追 ADR 或規則條號；這次的依據是維護者核定的草圖元素清單，這一點在 Requirement 中寫明。
- **理由**：變體是看得到、也測得到的行為。沒有 spec 的話，之後被改回 `default` 時擋不住。
- **已回修**：無，proposal 已依此撰寫。
- **日期**：2026-12-12

### Q5. `.mini-btn-warning` 沒有對應的變體

- **來源**：`ui-design.md` 待決 3。
- **決議**：本次不處理。`button.md` 該列寫「尚無對應變體，前端尚未使用」，等有畫面需要再開卡。
- **日期**：2026-12-12

### Q6. task-detail 面板的提醒

- **來源**：`ui-design.md` 待決 4。
- **決議**：在 `button.md` 的對照節加一句備註：原型 `.btn-primary` 一律對應 `cta`，日後 task-detail 實作照用。不另開 issue。
- **日期**：2026-12-12

### Q7. 對照表各列的一致程度與查證

- **來源**：`proposal.md` 待決 4；規劃審閱（必須修正 1、建議 2）。
- **決議**：對照表每一列加「一致程度」欄（一致／近似並寫出差異）。實作者在 `/dev/gallery` 對所有列比對計算後樣式（不只 `.mini-btn-log`），不一致的標「近似」並附差異，不改 `Button`。規劃審閱已查出 `.mini-btn-primary` → `default`（前端 `--color-primary-strong`、原型 `--color-primary`）、`.btn-secondary` → `outline`、`.btn-ghost` → `ghost`、`.mini-btn` → `neutral-outline` 屬近似。
- **日期**：2026-12-12

## 已修正（P）

無。

## 移出本次的驗收標準

無。

## 交給後續產出

- **specs**：
  - `task-list`：一條 Requirement，「新增任務」使用 `cta` 變體。
  - `user-management`：一條 Requirement，「新增使用者」與表單「儲存」使用 `cta` 變體。
  - 兩條都依 Q4 寫明來源。
- **tasks**：
  - 三顆按鈕改用 `cta`，並補單元測試。
  - `button.md` 補上對照節，含 Q5、Q6、Q7。
  - 在瀏覽器以淺色與深色量測，數值記在 PR。
  - 前端四項檢查。
  - 相關 e2e 不需要新增，但既有的 task-list、user-management e2e 要通過。
