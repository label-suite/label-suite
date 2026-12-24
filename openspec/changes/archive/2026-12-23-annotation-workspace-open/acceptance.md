## 驗收：annotation-workspace-open

結論：**通過**（4 筆畫面差異已由維護者於 2026-12-24 接受，見[該節](#待維護者確認)）。合併前由主 session 確認最後版本的 CI 全綠

182 個情境都有證據，規格頁的 52 條有 43 條完整、9 條一部分，沒有人讀得到不該讀的東西。第一次驗收找到的 5 個缺陷都已修好並重驗。

判定的對象是 `380704fac`。各項是在哪個版本驗的：

- **`f668183b4`**：API 實測、逐則讀測試、瀏覽器實測、正式建置。之後後端沒有再改
- **`49282fa3d`**：樣式腳本、`annotation-workspace-*` 五個檔的全部 E2E
- **`380704fac`**：三個缺陷的重驗；`open` 與 `layout` 兩個檔的 E2E 各一次。之後只有這份報告

證據有四種：

- **自動測試**：每一條的主責測試逐則讀過斷言
- **API 實測**：起真的服務（SQLite），每個人以 Email 與密碼登入，用 HTTP 呼叫。任務、匯入、成員、發布、停用、移除、權限矩陣與退回草稿都用產品的端點
- **瀏覽器實測**：開發伺服器與正式建置各一次
- **CI**：整套測試以 [51336815758](https://github.com/label-suite/label-suite/actions/runs/51336815758)（`f668183b4`）為準，全部成功

還沒有畫面能送出、改派或排除，所以作業狀態、改派、排除、封存與回合結束由測試工具寫進資料庫；#1317 之後用真的提交重跑。

### Scenario 結果

「一部分」是剩下的由別張單驗，見下一節。E2E 的檔名省略 `annotation-workspace-` 時，指同名的那一個檔。

| 規格                        | Scenario                                 | 規格頁驗收標準 | 證據                                                                                                          | 結果           |
| :-------------------------- | :--------------------------------------- | :------------- | :------------------------------------------------------------------------------------------------------------ | :------------- |
| annotation-navigation       | 清單上的快速繼續同行為                   | 04-01-S04      | `annotation-list.spec.ts`、`annotation-workspace-return.spec.ts`                                              | 通過           |
| annotation-navigation       | 檢視狀態帶進工作區                       | 04-01-S22      | `annotation-workspace-return.spec.ts`、`annotation-address.test.ts`                                           | 通過（一部分） |
| annotation-navigation       | 最新未完成有優先序                       | 04-01-S37      | `test_annotator_work.py`、`annotation-workspace-return.spec.ts`                                               | 通過           |
| annotation-navigation       | 沒有待處理就取已儲存                     | 04-01-S38      | `test_annotator_work.py`、`annotation-workspace-return.spec.ts`                                               | 通過           |
| annotation-navigation       | 全部做完就回退最後一筆                   | 04-01-S39      | `test_annotator_work.py`、`annotation-workspace-return.spec.ts`                                               | 通過           |
| annotation-navigation       | 試標的快速繼續只看指定回合               | 04-01-S213     | `test_annotator_work.py`、`annotation-workspace-return.spec.ts`                                               | 通過           |
| annotation-navigation       | 翻筆同步網址                             | 04-02-S23      | `annotation-workspace-move.spec.ts`                                                                           | 通過           |
| annotation-navigation       | 翻筆不新增身分參數                       | 04-02-S24      | `annotation-address.test.ts`                                                                                  | 通過           |
| annotation-navigation       | 查不到那一筆時網址正規化                 | 04-02-S27      | `annotation-workspace-move.spec.ts`                                                                           | 通過           |
| annotation-navigation       | 其餘參數不被丟掉                         | 04-02-S28      | `annotation-address.test.ts`                                                                                  | 通過           |
| annotation-navigation       | 麵包屑第二層回帶上下文                   | 04-01-S18      | `annotation-workspace-return.spec.ts`、`annotation-address.test.ts`                                           | 通過           |
| annotation-navigation       | 從工作區返回還原                         | 04-01-S23      | `annotation-workspace-return.spec.ts`、`annotation-list-page.test.tsx`                                        | 通過           |
| annotation-navigation       | 三條返回路徑都還原                       | 04-01-S24      | `annotation-workspace-return.spec.ts`、`annotation-address.test.ts`                                           | 通過           |
| annotation-navigation       | 返回時保留捲動位置                       | 04-01-S51      | `annotation-list.spec.ts`、`annotation-workspace-return.spec.ts`                                              | 通過           |
| annotation-navigation       | 返回路徑也轉發身分                       | 04-01-S52      | `annotation-workspace-return.spec.ts`、`annotation-address.test.ts`                                           | 通過           |
| annotation-navigation       | 返回網址帶回身分                         | 04-02-S20      | `annotation-address.test.ts`                                                                                  | 通過           |
| annotation-navigation       | 沒帶身分就不補                           | 04-02-S21      | `annotation-address.test.ts`                                                                                  | 通過           |
| annotation-navigation       | 身分與檢視狀態併存                       | 04-02-S22      | `annotation-address.test.ts`                                                                                  | 通過           |
| annotation-workspace        | 任務設定查不到就不給進                   | 04-02-S03      | `annotation-workspace-open.spec.ts`                                                                           | 通過           |
| annotation-workspace        | 沒帶那一筆就不給進                       | 04-02-S04      | `annotation-workspace-open.spec.ts`                                                                           | 通過           |
| annotation-workspace        | 沒有網址上的角色就不給進                 | 04-02-S375     | `annotation-workspace-open.spec.ts`                                                                           | 通過           |
| annotation-workspace        | 審核員回到自己的清單                     | 無             | `annotation-workspace-page.test.tsx`                                                                          | 通過           |
| annotation-workspace        | 自己一筆都沒有就導回清單                 | 04-02-S374     | `annotation-workspace-open.spec.ts`                                                                           | 通過           |
| annotation-workspace        | 標記階段缺值回退成試標                   | 04-02-S06      | `annotation-workspace-open.spec.ts`（沒帶與空值，驗收補）、`annotation-workspace-page.test.tsx`（不認得的值） | 通過           |
| annotation-workspace        | 導回之後沒有打不開的頁籤                 | 無             | `annotation-workspace-tabs.spec.ts`                                                                           | 通過           |
| annotation-workspace        | 平台關掉標記員那一格                     | 無             | `annotation-workspace-page.test.tsx`；瀏覽器實測                                                              | 通過           |
| annotation-workspace        | 桌機三欄就位                             | 04-02-S01      | `annotation-workspace-open.spec.ts`                                                                           | 通過（一部分） |
| annotation-workspace        | 桌面較窄時題目仍然看得到                 | 無             | `annotation-workspace-layout.spec.ts`                                                                         | 通過           |
| annotation-workspace        | 手機抽屜不含操作紀錄                     | 04-02-S44      | `guideline.test.tsx`                                                                                          | 通過           |
| annotation-workspace        | 中欄沒有任務標題卡                       | 04-02-S45      | `annotation-workspace-page.test.tsx`                                                                          | 通過（一部分） |
| annotation-workspace        | 任務名稱在右欄                           | 04-02-S46      | `guideline.test.tsx`                                                                                          | 通過           |
| annotation-workspace        | 翻筆後說明還在                           | 04-02-S34      | `annotation-workspace-page.test.tsx`；瀏覽器實測                                                              | 通過           |
| annotation-workspace        | 翻筆不自行改變收合狀態                   | 04-02-S35      | `annotation-workspace-page.test.tsx`                                                                          | 通過           |
| annotation-workspace        | 手動收起後翻筆維持收起                   | 04-02-S36      | `annotation-workspace-page.test.tsx`；瀏覽器實測                                                              | 通過           |
| annotation-workspace        | 手機抽屜維持開合                         | 04-02-S43      | `annotation-workspace-move.spec.ts`                                                                           | 通過           |
| annotation-workspace        | 沒有操作指引                             | 無             | `guideline.test.tsx`                                                                                          | 通過           |
| annotation-workspace        | 網址帶的那一筆就是作用中的那一筆         | 04-02-S02      | `annotation-workspace-open.spec.ts`                                                                           | 通過           |
| annotation-workspace        | 左欄標題不帶回合                         | 04-02-S07      | `annotation-workspace-open.spec.ts`、`sample-column.test.tsx`；瀏覽器實測                                     | 通過           |
| annotation-workspace        | 筆數仍按回合顯示                         | 04-02-S08      | `annotation-workspace-open.spec.ts`                                                                           | 通過           |
| annotation-workspace        | 列的三態標籤                             | 04-02-S09      | `sample-row.test.tsx`；瀏覽器實測                                                                             | 通過           |
| annotation-workspace        | 對話串的摘要標籤                         | 無             | `sample-row.test.tsx`                                                                                         | 通過           |
| annotation-workspace        | 很長的清單可以用鍵盤                     | 無             | `sample-column.test.tsx`；瀏覽器實測                                                                          | 通過           |
| annotation-workspace        | 進度摘要（標記員）                       | 04-02-S11      | `annotation-workspace-open.spec.ts`                                                                           | 通過           |
| annotation-workspace        | 桌面很窄時的長進度                       | 無             | `annotation-workspace-layout.spec.ts`、`sample-navigation.test.tsx`                                           | 通過           |
| annotation-workspace        | 首末筆按鈕停用                           | 04-02-S13      | `sample-navigation.test.tsx`；瀏覽器實測                                                                      | 通過           |
| annotation-workspace        | 第 3 層（標記員）                        | 04-02-S16      | `annotation-workspace-open.spec.ts`                                                                           | 通過           |
| annotation-workspace        | 只有一筆                                 | 無             | `sample-navigation.test.tsx`；瀏覽器實測                                                                      | 通過           |
| annotation-workspace        | 題目的順序與全文                         | 無             | `question-card.test.tsx`                                                                                      | 通過           |
| annotation-workspace        | 內容只當文字                             | 無             | `sample-content.test.tsx`、`question-card.test.tsx`                                                           | 通過           |
| annotation-workspace        | 不是文字與沒有內容的欄位                 | 無             | `sample-content.test.tsx`、`question-card.test.tsx`                                                           | 通過           |
| annotation-workspace        | 還不能作答的說明                         | 無             | `question-card.test.tsx`                                                                                      | 通過           |
| annotation-workspace        | 輸出類型是空的要擋                       | 04-02-S05      | `question-card.test.tsx`；瀏覽器實測                                                                          | 通過（一部分） |
| annotation-workspace        | 讀取中看不到舊的題目                     | 無             | `use-annotation-workspace.test.tsx`                                                                           | 通過           |
| annotation-workspace        | 連續換筆只顯示最後一筆                   | 無             | `annotation-workspace-page.test.tsx`、`use-annotation-workspace.test.tsx`；瀏覽器實測                         | 通過           |
| annotation-workspace        | 外框還沒回來就換筆                       | 無             | `use-annotation-workspace.test.tsx`                                                                           | 通過           |
| annotation-workspace        | 先讀的那一筆不能讀                       | 無             | `use-annotation-workspace.test.tsx`                                                                           | 通過           |
| annotation-workspace        | 先讀好的題目仍要再確認                   | 無             | `use-annotation-workspace.test.tsx`                                                                           | 通過           |
| annotation-workspace        | 四個快捷鍵真的有效                       | 04-02-S29      | `use-sample-shortcuts.test.tsx`；瀏覽器實測                                                                   | 通過（一部分） |
| annotation-workspace        | 首筆的方向鍵無作用                       | 04-02-S30      | `use-sample-shortcuts.test.tsx`                                                                               | 通過           |
| annotation-workspace        | 開著時失去角色就顯示找不到               | 04-02-S376     | `annotation-workspace-move.spec.ts`                                                                           | 通過           |
| annotation-workspace        | 連按三次之後才發現失去角色               | 無             | `use-annotation-workspace.test.tsx`                                                                           | 通過           |
| annotation-workspace        | 標記工作區失去網址上的角色顯示找不到     | 07-02-S86      | `annotation-workspace-tabs.spec.ts`、`workspace-tab-content.spec.ts`、`dev-tab-fixtures.test.tsx`             | 通過           |
| annotation-workspace        | 在這個頁籤上重新整理算剛進來             | 無             | `annotation-workspace-tabs.spec.ts`                                                                           | 通過           |
| annotation-workspace        | 權限恢復不自己換回去                     | 無             | `annotation-workspace-page.test.tsx`                                                                          | 通過           |
| annotation-workspace        | 目前那一筆改派給別人                     | 無             | `use-annotation-workspace.test.tsx`；瀏覽器實測                                                               | 通過           |
| annotation-workspace        | 後面的一筆改派之後仍走得過去             | 無             | `use-annotation-workspace.test.tsx`；瀏覽器實測                                                               | 通過           |
| annotation-workspace        | 很長的清單在重讀途中換筆                 | 無             | `use-annotation-workspace.test.tsx`                                                                           | 通過           |
| annotation-workspace        | 自動重讀有上限                           | 無             | `use-annotation-workspace.test.tsx`                                                                           | 通過           |
| annotation-workspace        | 開著時退回草稿                           | 無             | `annotation-workspace-page.test.tsx`                                                                          | 通過           |
| annotation-workspace        | 一塊失敗不影響其他塊                     | 無             | `annotation-workspace-page.test.tsx`；瀏覽器實測                                                              | 通過           |
| annotation-workspace        | 重試成功                                 | 無             | `annotation-workspace-page.test.tsx`；瀏覽器實測                                                              | 通過           |
| annotation-workspace        | 作業中途換語言                           | 無             | `use-annotation-workspace.test.tsx`；瀏覽器實測                                                               | 通過           |
| annotation-workspace        | 換過語言之後失去角色                     | 無             | `use-annotation-workspace.test.tsx`                                                                           | 通過           |
| annotation-workspace        | 真的清單與工作區只有一個頁籤             | 無             | `annotation-workspace-tabs.spec.ts`                                                                           | 通過           |
| annotation-workspace        | 英文介面的小標籤                         | 07-02-S64      | `annotation-workspace-tabs.spec.ts`、`tab-title.test.ts`、`task-detail-tabs.spec.ts`                          | 通過（一部分） |
| annotation-workspace        | 全部關閉後焦點落在被跳過的               | 07-02-S36      | `annotation-workspace-tabs.spec.ts`、`close-all-reopen.test.ts`                                               | 通過           |
| annotation-workspace-access | 網址參數不能建立身分                     | 06-02-S46      | `test_annotation_workspace_authz.py`、`test_annotation_workspace_isolation.py`；API 實測                      | 通過           |
| annotation-workspace-access | 其他作用角色                             | 無             | `test_annotation_workspace_authz.py`；API 實測                                                                | 通過           |
| annotation-workspace-access | 沒有登入與權限關掉                       | 無             | `test_annotation_workspace_authz.py`；API 實測                                                                | 通過           |
| annotation-workspace-access | 看不到任務的回應相同                     | 無             | `test_annotation_workspace_authz.py`；API 實測                                                                | 通過           |
| annotation-workspace-access | 不是自己的那一筆                         | 無             | `test_annotation_workspace_item.py`；API 實測                                                                 | 通過           |
| annotation-workspace-access | 開著的時候變了                           | 無             | `test_annotation_workspace_snapshot.py`；API 實測                                                             | 通過           |
| annotation-workspace-access | 外框拿得到的                             | 無             | `test_annotation_workspace_frame.py`；API 實測                                                                | 通過           |
| annotation-workspace-access | 外框裡完全沒有的                         | 無             | `test_annotation_workspace_frame.py`；API 實測                                                                | 通過           |
| annotation-workspace-access | 帶來的那一筆不能用                       | 無             | `test_annotation_workspace_frame.py`；API 實測                                                                | 通過           |
| annotation-workspace-access | 一筆都沒有                               | 無             | `test_annotation_workspace_frame.py`、`annotation-workspace-open.spec.ts`；API 實測                           | 通過           |
| annotation-workspace-access | 左欄一列拿得到的                         | 無             | `test_annotation_workspace_items.py`；API 實測                                                                | 通過           |
| annotation-workspace-access | 左欄裡完全沒有的                         | 無             | `test_annotation_workspace_items.py`；API 實測                                                                | 通過           |
| annotation-workspace-access | 標記員的摘要不顯示 id                    | 04-02-S377     | `test_annotation_workspace_item.py`、`test_item_summary.py`；API 實測                                         | 通過           |
| annotation-workspace-access | 摘要的長度                               | 無             | `test_annotation_workspace_items.py`、`test_item_summary.py`                                                  | 通過           |
| annotation-workspace-access | 摘要的語言                               | 無             | `test_annotation_workspace_items.py`、`test_item_summary.py`                                                  | 通過           |
| annotation-workspace-access | 題目拿得到的                             | 無             | `test_annotation_workspace_item.py`、`test_item_fields.py`；API 實測                                          | 通過           |
| annotation-workspace-access | 題目裡完全沒有的                         | 無             | `test_annotation_workspace_item.py`；API 實測                                                                 | 通過           |
| annotation-workspace-access | 沒有值的欄位                             | 無             | `test_annotation_workspace_item.py`、`test_item_fields.py`                                                    | 通過           |
| annotation-workspace-access | 文字與數字照檔案的寫法                   | 無             | `test_annotation_workspace_item.py`、`test_item_fields.py`；API 實測                                          | 通過           |
| annotation-workspace-access | 欄位的順序                               | 無             | `test_annotation_workspace_item.py`、`test_task_settings_rules.py`                                            | 通過           |
| annotation-workspace-access | 對話串只顯示指到的子欄位                 | 無             | `test_annotation_workspace_item.py`、`test_item_fields.py`、`test_item_summary.py`；API 實測                  | 通過           |
| annotation-workspace-access | 對話串的欄位整欄就是文字                 | 無             | `test_annotation_workspace_item.py`、`test_item_fields.py`、`test_item_summary.py`                            | 通過           |
| annotation-workspace-access | 很大的內容不縮排但完整                   | 無             | `test_item_fields.py`                                                                                         | 通過           |
| annotation-workspace-access | 層數很多的內容讀得到                     | 無             | `test_annotation_workspace_item.py`、`test_item_fields.py`                                                    | 通過           |
| annotation-workspace-access | 哪一個角色都看不出測試集                 | 04-02-S313     | `test_annotation_workspace_isolation.py`；API 實測                                                            | 通過（一部分） |
| annotation-workspace-access | 有沒有測試集的兩個任務讀起來逐字相同     | 無             | `test_annotation_workspace_isolation.py`；API 實測                                                            | 通過           |
| annotation-workspace-access | 同一個任務裡只差受保護內容的兩筆         | 無             | `test_annotation_workspace_isolation.py`                                                                      | 通過           |
| annotation-workspace-access | 比對真的抓得到差異                       | 無             | `test_annotation_workspace_isolation.py`                                                                      | 通過           |
| annotation-workspace-access | 標記員讀不到答案                         | 05-03-S22      | `test_annotation_workspace_isolation.py`、`test_dataset_leak_scan.py`；API 實測                               | 通過（一部分） |
| annotation-workspace-access | 全部端點的掃描涵蓋這三個                 | 無             | `test_dataset_leak_scan.py`                                                                                   | 通過           |
| annotation-workspace-access | 樣本切分不重算                           | 04-02-S70      | `test_annotation_workspace_items.py`                                                                          | 通過           |
| annotation-workspace-access | 標記員只看得到標記員那一組說明           | 04-02-S378     | `test_annotation_workspace_frame.py`                                                                          | 通過（一部分） |
| annotation-workspace-access | 說明另存新版                             | 無             | `test_annotation_workspace_frame.py`                                                                          | 通過           |
| annotation-workspace-access | 讀到一半有人動作                         | 無             | `test_annotation_workspace_snapshot.py`                                                                       | 通過           |
| annotation-workspace-access | 讀取不留紀錄                             | 無             | `test_annotation_workspace_snapshot.py`                                                                       | 通過           |
| annotation-workspace-access | 各種大小都在上限內                       | 無             | `measure-annotation-reads.mjs`，見 DoD                                                                        | 通過           |
| annotation-workspace-access | 讀取的句數固定                           | 無             | `test_annotation_workspace_snapshot.py`                                                                       | 通過           |
| annotation-workspace-access | 形狀不對與超過最後一頁                   | 無             | `test_annotation_workspace_authz.py`、`test_annotation_workspace_items.py`；API 實測                          | 通過           |
| app-shell-sidebar           | 在標記模組裡點標記作業保留目前的任務     | 07-01-S104     | `annotation-workspace-tabs.spec.ts`、`sidebar-task-roles.spec.ts`、`app-shell-layout.sidebar-roles.test.tsx`  | 通過（一部分） |
| app-shell-sidebar           | 按過快速審核再點側欄，沒有多開頁籤       | 無             | `app-shell-layout.sidebar-roles.test.tsx`                                                                     | 通過           |
| app-shell-sidebar           | 任務載入失敗時去挑任務                   | 無             | `app-shell-layout.sidebar-roles.test.tsx`                                                                     | 通過           |
| app-shell-sidebar           | 桌機開啟快捷鍵總覽                       | 07-01-S45      | `sidebar.spec.ts`、`app-shell-layout.test.tsx`                                                                | 通過           |
| app-shell-sidebar           | 手機沒有快捷鍵總覽入口                   | 07-01-S46      | `sidebar.spec.ts`                                                                                             | 通過           |
| app-shell-sidebar           | 手機按問號不開啟快捷鍵總覽               | 07-01-S47      | `sidebar.spec.ts`、`shortcut-registry.test.tsx`                                                               | 通過           |
| app-shell-sidebar           | 快捷鍵總覽只列目前頁面可用的             | 07-01-S52      | `sidebar.spec.ts`、`app-shell-layout.test.tsx`、`shortcut-registry.test.tsx`                                  | 通過           |
| app-shell-sidebar           | 快捷鍵總覽有頁籤那一組                   | 07-01-S53      | `sidebar.spec.ts`、`app-shell-layout.test.tsx`                                                                | 通過           |
| app-shell-sidebar           | 快捷鍵總覽不合併動作                     | 07-01-S50      | `annotation-workspace-page.shortcuts.test.tsx`；瀏覽器實測                                                    | 通過           |
| backend-code-boundaries     | 工作區的三種越界都被擋下                 | 無             | `test_annotation_list_readers.py`                                                                             | 通過           |
| ci-quality-gates            | 認證項低於門檻時 CI 失敗                 | 無             | `scripts/tests/check-critical-coverage.test.mjs`                                                              | 通過           |
| ci-quality-gates            | 答案隔離低於門檻時 CI 失敗               | 無             | `scripts/tests/check-critical-coverage.test.mjs`                                                              | 通過           |
| ci-quality-gates            | 三項都達標時通過                         | 無             | `scripts/tests/check-critical-coverage.test.mjs`；CI 的 `coverage`                                            | 通過           |
| ci-quality-gates            | 清單列到不存在的檔案時失敗               | 無             | `scripts/tests/check-critical-coverage.test.mjs`                                                              | 通過           |
| ci-quality-gates            | 漏列讀內容的檔案時失敗                   | 無             | `test_answer_isolation_paths.py`                                                                              | 通過           |
| ci-quality-gates            | 清單只有三項                             | 無             | `scripts/tests/check-critical-coverage.test.mjs`                                                              | 通過           |
| frontend-i18n               | 兩份語言檔的鍵集一致                     | 無             | 既有測試，這次沒有改行為                                                                                      | 通過           |
| frontend-i18n               | 語言檔缺鍵時測試失敗                     | 無             | 既有測試，這次沒有改行為                                                                                      | 通過           |
| frontend-i18n               | 開發頁的語言檔不進正式建置               | 無             | 既有測試，這次沒有改行為                                                                                      | 通過           |
| frontend-i18n               | 開發頁載入後才有該頁的文字               | 無             | 既有測試，這次沒有改行為                                                                                      | 通過           |
| frontend-i18n               | 夾具頁沒有掛載時夾具頁籤的標題仍畫得出來 | 無             | `workspace-tabs.spec.ts`、`router.test.tsx`                                                                   | 通過           |
| frontend-i18n               | 工作頁籤的文字啟動時就在                 | 無             | `index.test.ts`                                                                                               | 通過           |
| frontend-i18n               | 儀表板的語言檔啟動時就在                 | 無             | `locales.test.ts`                                                                                             | 通過           |
| frontend-i18n               | 註冊頁與落地頁的文字在 auth 語言檔       | 無             | `index.test.ts`                                                                                               | 通過           |
| frontend-i18n               | 申請頁與設定密碼頁的文字在 auth 語言檔   | 無             | `index.test.ts`                                                                                               | 通過           |
| frontend-i18n               | 任務列表的語言檔啟動時就在               | 無             | `index.test.ts`                                                                                               | 通過           |
| frontend-i18n               | 輸出類型的名稱不在前端語言檔             | 無             | `task-list-labels.test.ts`                                                                                    | 通過           |
| frontend-i18n               | 新增任務的語言檔啟動時就在               | 無             | `index.test.ts`                                                                                               | 通過           |
| frontend-i18n               | 大分類與輸入類型的名稱不在前端語言檔     | 無             | 既有測試，這次沒有改行為                                                                                      | 通過           |
| frontend-i18n               | 任務詳情的語言檔啟動時就在               | 無             | `index.test.ts`                                                                                               | 通過           |
| frontend-i18n               | 設定分頁的文字在任務詳情語言檔           | 無             | `index.test.ts`                                                                                               | 通過           |
| frontend-i18n               | 設定分頁跟著介面語言切換                 | 無             | `task-detail-page.settings.test.tsx`                                                                          | 通過           |
| frontend-i18n               | 一致性指標的名稱取自平台                 | 無             | 既有測試，這次沒有改行為                                                                                      | 通過           |
| frontend-i18n               | 標記清單的語言檔啟動時就在               | 無             | `index.test.ts`                                                                                               | 通過           |
| frontend-i18n               | 標記階段與角色名稱只有一份               | 無             | `shared-labels.test.ts`                                                                                       | 通過           |
| frontend-i18n               | 標記工作區的語言檔啟動時就在             | 無             | `index.test.ts`                                                                                               | 通過           |
| frontend-routing            | 健康檢查頁的瀏覽器標題                   | 無             | 既有測試，這次沒有改行為                                                                                      | 通過           |
| frontend-routing            | 元件展示頁的瀏覽器標題                   | 無             | 既有測試，這次沒有改行為                                                                                      | 通過           |
| frontend-routing            | 登入頁的瀏覽器標題                       | 無             | `login-page.spec.ts`                                                                                          | 通過           |
| frontend-routing            | 儀表板的瀏覽器標題                       | 無             | `router.test.tsx`、`dashboard-page.test.tsx`                                                                  | 通過           |
| frontend-routing            | 註冊頁的瀏覽器標題                       | 無             | `router.test.tsx`                                                                                             | 通過           |
| frontend-routing            | 驗證連結落地頁的瀏覽器標題               | 無             | `router.test.tsx`                                                                                             | 通過           |
| frontend-routing            | 申請頁的瀏覽器標題                       | 無             | `router.test.tsx`、`forgot-password-view.test.tsx`                                                            | 通過           |
| frontend-routing            | 設定密碼頁的瀏覽器標題                   | 無             | `router.test.tsx`、`reset-password-view.test.tsx`、`set-password-variant.test.ts`                             | 通過           |
| frontend-routing            | 個人設定頁的瀏覽器標題                   | 無             | `profile-page.test.tsx`                                                                                       | 通過           |
| frontend-routing            | 使用者管理頁與角色設定頁的瀏覽器標題     | 無             | 既有測試，這次沒有改行為                                                                                      | 通過           |
| frontend-routing            | 任務列表的瀏覽器標題                     | 無             | `task-list-page.test.tsx`                                                                                     | 通過           |
| frontend-routing            | 新增任務的瀏覽器標題                     | 無             | `task-new-page.test.tsx`                                                                                      | 通過           |
| frontend-routing            | 任務詳情的瀏覽器標題                     | 無             | `task-detail-tabs.spec.ts`、`router.test.tsx`                                                                 | 通過           |
| frontend-routing            | 標記清單的瀏覽器標題                     | 無             | `annotation-list.spec.ts`                                                                                     | 通過           |
| frontend-routing            | 標記工作區的瀏覽器標題                   | 無             | `annotation-workspace-page.test.tsx`                                                                          | 通過           |
| frontend-routing            | 正式建置剪除開發頁                       | 無             | 既有測試；這次的正式建置裡找不到開發頁的字                                                                    | 通過           |
| frontend-routing            | 正式建置開啟根路徑依登入狀態導向         | 無             | 既有測試，這次沒有改行為                                                                                      | 通過           |
| frontend-routing            | 正式建置在開發頁路徑也不顯示開發頁       | 無             | 既有測試，這次沒有改行為                                                                                      | 通過           |
| frontend-routing            | 正式建置沒有頁籤夾具頁                   | 無             | `router.test.tsx`                                                                                             | 通過           |
| frontend-routing            | 正式建置含儀表板的文字                   | 無             | 既有測試，這次沒有改行為                                                                                      | 通過           |
| frontend-routing            | 正式建置含註冊頁與驗證連結落地頁         | 無             | `router.test.tsx`                                                                                             | 通過           |
| frontend-routing            | 正式建置含申請頁與設定密碼頁             | 無             | `router.test.tsx`                                                                                             | 通過           |
| frontend-routing            | 正式建置含已上線的登入後頁面             | 無             | 既有測試，這次沒有改行為                                                                                      | 通過           |
| frontend-routing            | 正式建置含新增任務                       | 無             | `router.test.tsx`                                                                                             | 通過           |
| frontend-routing            | 正式建置含任務詳情                       | 無             | `router.test.tsx`                                                                                             | 通過           |
| frontend-routing            | 正式建置含標記清單                       | 無             | `router.test.tsx`                                                                                             | 通過           |
| frontend-routing            | 正式建置含標記工作區                     | 無             | `router.test.tsx`                                                                                             | 通過           |
| task-role-summary           | 任務詳情頁的目前任務是審核員             | 無             | `sidebar-task-roles.spec.ts`                                                                                  | 通過           |
| task-role-summary           | 離開任務詳情就沒有目前任務               | 無             | `app-shell-layout.sidebar-roles.test.tsx`                                                                     | 通過           |
| task-role-summary           | 標記清單取網址上的作用角色               | 無             | `app-shell-layout.sidebar-roles.test.tsx`                                                                     | 通過           |
| task-role-summary           | 標記清單看不到任務時沒有目前任務         | 無             | `app-shell-layout.sidebar-roles.test.tsx`                                                                     | 通過           |
| task-role-summary           | 標記工作區取網址上的作用角色             | 無             | `app-shell-layout.sidebar-roles.test.tsx`                                                                     | 通過           |

### 規格頁驗收標準覆蓋

52 條：43 條已驗證、9 條部分驗證。另記兩條只有一段屬於本單：04-02-S378 的文字、03-02-S254 的標記員摘要與項目內容。`open`、`move`、`return`、`tabs` 是 `e2e/annotation/annotation-workspace-*.spec.ts`。

| 原規格頁 | 驗收標準                                                      | 去處             | 本次驗到哪裡、證據                                                                                                                            |
| :------- | :------------------------------------------------------------ | :--------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| 04-02    | S01 桌機三欄就位                                              | 部分驗證 → #778  | 三欄並排、沒有頁首（`open`）；剩下：中欄的作答                                                                                                |
| 04-02    | S02 網址帶的那一筆就是作用中的那一筆                          | 已驗證           | `open`，60 筆的第 55 筆                                                                                                                       |
| 04-02    | S03 任務設定查不到就不給進                                    | 已驗證           | `open`，不存在、封存、沒發布三種。封存由測試工具寫入                                                                                          |
| 04-02    | S04 沒帶那一筆就不給進                                        | 已驗證           | `open`，沒有送出工作區的請求                                                                                                                  |
| 04-02    | S05 輸出類型是空的要擋                                        | 部分驗證 → #1317 | 那一句與沒有控制項（`question-card.test.tsx`、瀏覽器實測）；剩下：按下送出被擋                                                                |
| 04-02    | S06 標記階段缺值回退成試標                                    | 已驗證           | 沒帶與空值（`open`，驗收補）；不認得的值（`annotation-workspace-page.test.tsx`）                                                              |
| 04-02    | S07 左欄標題不帶回合                                          | 已驗證           | `sample-column.test.tsx`；第 2 回合的真畫面（`open` 的 S08，驗收補）                                                                          |
| 04-02    | S08 筆數仍按回合顯示                                          | 已驗證           | `open`。分給他 4 筆由測試工具寫入                                                                                                             |
| 04-02    | S09 列的三態標籤                                              | 已驗證           | `sample-row.test.tsx`、`test_annotation_workspace_items.py`；瀏覽器實測                                                                       |
| 04-02    | S11 進度摘要（標記員）                                        | 已驗證           | `open`，進度條量到 30%。送出由測試工具寫入                                                                                                    |
| 04-02    | S13 首末筆按鈕停用                                            | 已驗證           | `sample-navigation.test.tsx`；瀏覽器實測第 1 筆與最後一筆                                                                                     |
| 04-02    | S16 第 3 層（標記員）                                         | 已驗證           | `open`，中英文                                                                                                                                |
| 04-02    | S20 返回網址帶回身分                                          | 已驗證           | `annotation-address.test.ts`；真的點由 04-01-S52 驗                                                                                           |
| 04-02    | S21 沒帶身分就不補                                            | 已驗證           | `annotation-address.test.ts`；真的點由 04-01-S18 驗                                                                                           |
| 04-02    | S22 身分與檢視狀態併存                                        | 已驗證           | `annotation-address.test.ts`；真的點由 04-01-S52 驗                                                                                           |
| 04-02    | S23 翻筆同步網址                                              | 已驗證           | `move`；正式建置也通過                                                                                                                        |
| 04-02    | S24 翻筆不新增身分參數                                        | 已驗證           | `annotation-address.test.ts`；`move` 的 S23 比對整條網址                                                                                      |
| 04-02    | S27 查不到那一筆時網址正規化                                  | 已驗證           | `move`，三種畫面的文字完全相同。改派由測試工具寫入                                                                                            |
| 04-02    | S28 其餘參數不被丟掉                                          | 已驗證           | `annotation-address.test.ts`、`annotation-workspace-page.test.tsx`                                                                            |
| 04-02    | S29 四個快捷鍵真的有效                                        | 部分驗證 → #1317 | `Alt` 加左右方向鍵（`use-sample-shortcuts.test.tsx`、`move`）；另外兩組只攔下。剩下：儲存與送出                                               |
| 04-02    | S30 首筆的方向鍵無作用                                        | 已驗證           | `use-sample-shortcuts.test.tsx`、`move`                                                                                                       |
| 04-02    | S34 翻筆後說明還在                                            | 已驗證           | `annotation-workspace-page.test.tsx`；瀏覽器實測捲到 300 之後換筆仍是 300                                                                     |
| 04-02    | S35 翻筆不自行改變收合狀態                                    | 已驗證           | `annotation-workspace-page.test.tsx`                                                                                                          |
| 04-02    | S36 手動收起後翻筆維持收起                                    | 已驗證           | `annotation-workspace-page.test.tsx`；瀏覽器實測                                                                                              |
| 04-02    | S43 手機抽屜維持開合                                          | 已驗證           | `move`，375 寬                                                                                                                                |
| 04-02    | S44 手機抽屜不含操作紀錄                                      | 已驗證           | `guideline.test.tsx`；375 與 390 的畫面看過                                                                                                   |
| 04-02    | S45 中欄沒有任務標題卡                                        | 部分驗證 → #1228 | 標記員（`annotation-workspace-page.test.tsx`）；剩下：審核員                                                                                  |
| 04-02    | S46 任務名稱在右欄                                            | 已驗證           | `guideline.test.tsx`、`open` 的 S01                                                                                                           |
| 04-02    | S70 樣本切分不重算                                            | 已驗證           | `test_annotation_workspace_items.py`，真的發布；API 實測三處筆數相同                                                                          |
| 04-02    | S313 哪一個角色都看不出測試集                                 | 部分驗證 → #1350 | (1)、(4)（`test_annotation_workspace_isolation.py`、API 實測）；(2)、(3) 在這三個端點是 `404`。剩下：審核員 #1228，處置例外的專案負責人 #1350 |
| 04-02    | S374 自己一筆都沒有就導回清單                                 | 已驗證           | `open`。全部改派由測試工具寫入                                                                                                                |
| 04-02    | S375 沒有網址上的角色就不給進                                 | 已驗證           | `open`；不留頁籤，見 `tabs`                                                                                                                   |
| 04-02    | S376 開著時失去角色就顯示找不到                               | 已驗證           | `move`；正式建置也通過                                                                                                                        |
| 04-02    | S377 標記員的摘要不顯示 id                                    | 已驗證           | `test_annotation_workspace_item.py`；API 實測四種，資料經真的匯入                                                                             |
| 04-02    | S378 標記員只看得到標記員那一組說明                           | 部分驗證 → #1280 | 文字那一半（`test_annotation_workspace_frame.py`、API 實測）；剩下：檔案。整條由 #1280 結清                                                   |
| 04-01    | S04 清單上的快速繼續同行為                                    | 已驗證           | `return`；接手自 #773                                                                                                                         |
| 04-01    | S18 麵包屑第二層回帶上下文                                    | 已驗證           | `return`，用正式標記；接手自 #773                                                                                                             |
| 04-01    | S22 檢視狀態帶進工作區                                        | 部分驗證 → #1338 | `return`，四個值、一個頁籤、三處都是剛點的；接手自 #1287。剩下：用控制項篩選與搜尋                                                            |
| 04-01    | S23 從工作區返回還原                                          | 已驗證           | `return`；接手自 #773                                                                                                                         |
| 04-01    | S24 三條返回路徑都還原                                        | 已驗證           | `return`，側欄、麵包屑、轉址；接手自 #773                                                                                                     |
| 04-01    | S37 最新未完成有優先序                                        | 已驗證           | `return`；接手自 #773。作業狀態由測試工具寫入，S38、S39、S213 相同                                                                            |
| 04-01    | S38 沒有待處理就取已儲存                                      | 已驗證           | `return`；接手自 #773                                                                                                                         |
| 04-01    | S39 全部做完就回退最後一筆                                    | 已驗證           | `return`；接手自 #773                                                                                                                         |
| 04-01    | S51 返回時保留捲動位置                                        | 已驗證           | `return`；接手自 #773                                                                                                                         |
| 04-01    | S52 返回路徑也轉發身分                                        | 已驗證           | `return`；接手自 #773                                                                                                                         |
| 04-01    | S213 試標的快速繼續只看指定回合                               | 已驗證           | `return`；接手自 #773                                                                                                                         |
| 05-03    | S22 標記員讀不到答案                                          | 部分驗證 → #1317 | 指派與項目（`test_annotation_workspace_isolation.py`、API 實測）；接手自 #1199。剩下：送出的回應                                              |
| 06-02    | S46 網址參數不能建立身分                                      | 已驗證           | `test_annotation_workspace_isolation.py`；API 實測                                                                                            |
| 07-01    | S50 快捷鍵總覽不合併動作                                      | 已驗證           | `annotation-workspace-page.shortcuts.test.tsx`；瀏覽器實測                                                                                    |
| 07-01    | S104 在標記模組裡點標記作業保留目前的任務                     | 部分驗證 → #1228 | (2)（`tabs`）；接手自 #773。剩下：(4) 審核員                                                                                                  |
| 07-02    | S36 全部關閉後焦點落在被跳過的                                | 已驗證           | `tabs`                                                                                                                                        |
| 07-02    | S64 英文介面的小標籤                                          | 部分驗證 → #782  | `Annotate`（`tabs`）；其他由 #782 結清                                                                                                        |
| 07-02    | S86 標記工作區失去網址上的角色顯示找不到                      | 已驗證           | `tabs`，兩種；接手自 #1287                                                                                                                    |
| 03-02    | S254 標記員與審核員拿不到受保護的資料（只有交給本單的那一段） | 已驗證這一段     | 標記員的摘要與項目內容；接手自 #1200。這條的其他部分由 #1200 記錄                                                                             |

### Decision Table

三個端點都驗，結果相同時只寫一次。

| 系統角色                   | 任務成員身分               | 動作                 | 資料狀態                               | 輸入                                                | 結果                          | 怎麼驗   |
| :------------------------- | :------------------------- | :------------------- | :------------------------------------- | :-------------------------------------------------- | :---------------------------- | :------- |
| 標記員                     | 標記員                     | 讀三個端點           | 試標進行中、結束、任務已完成；正式標記 | 有效                                                | `200`                         | API 實測 |
| 標記員                     | 另一位標記員               | 讀不是自己的那一筆   | 同一回合                               | 別人的、改派走的、被排除的、不存在、不是識別碼      | 同一個 `404`                  | API 實測 |
| 標記員                     | 標記員                     | 讀外框，帶上面那幾種 | 同一回合                               | 同上                                                | `200`，自己的第一筆，不說原因 | API 實測 |
| 標記員                     | 同時是審核員               | 以標記員讀           | 已發布                                 | 有效                                                | `200`，和純標記員相同         | API 實測 |
| 標記員                     | 同時是審核員               | 以審核員讀           | 已發布                                 | 有效                                                | `404`                         | API 實測 |
| 標記員                     | 同時是專案負責人           | 以標記員讀           | 已發布                                 | 有效                                                | `200`，相同題目逐字相同       | API 實測 |
| 只有審核員、仲裁者         | 審核員                     | 以標記員、以審核員讀 | 已發布                                 | 有效                                                | `404`                         | API 實測 |
| 專案負責人                 | 專案負責人                 | 以專案負責人讀       | 已發布                                 | 有效                                                | `404`                         | API 實測 |
| 沒有角色、系統管理員       | 無                         | 以標記員讀           | 已發布                                 | 有效；帶別人的識別碼                                | `404`                         | API 實測 |
| 標記員                     | 停用、移除（用產品的端點） | 讀                   | 已發布                                 | 有效                                                | 下一次就是 `404`              | API 實測 |
| 標記員                     | 標記員                     | 讀                   | 平台關掉「產出標記」                   | 有效                                                | `403`；沒發布的任務仍是 `404` | API 實測 |
| 停用的帳號、已登出、沒登入 | —                          | 讀                   | 任何                                   | 有效                                                | `401`                         | API 實測 |
| 標記員                     | 標記員                     | 讀                   | 從沒發布、封存、不存在、代碼不是識別碼 | 有效                                                | 同一個 `404`                  | API 實測 |
| 標記員                     | 標記員                     | 讀                   | 退回草稿、正式標記還沒開始             | 有效                                                | 外框與左欄是空的；題目 `404`  | API 實測 |
| 標記員                     | 標記員                     | 讀左欄               | 已發布                                 | 沒有或錯的 `runType`、`limit` 0 與 101、`offset` -1 | `422`；沒有角色的人是 `404`   | API 實測 |
| 標記員                     | 標記員                     | 讀左欄               | 10 筆                                  | `offset` 500                                        | `200`、空的、總數照給         | API 實測 |

**所有的 `404` 逐字相同**：沒有角色、別的作用角色、沒發布、封存、不存在、停用、移除、不是自己的那一筆，換掉追蹤編號與時間之後，本文與標頭只有一種。

### 畫面對照

| 區塊                 | 來源                                   | 視窗寬度                  | 畫面狀態             | 預期                                             | 實際                                                                                                            | 結果                                   |
| :------------------- | :------------------------------------- | :------------------------ | :------------------- | :----------------------------------------------- | :-------------------------------------------------------------------------------------------------------------- | :------------------------------------- |
| 三欄                 | `#role-annotator`                      | 1440                      | 已載入               | 左 256、右 316，中間用剩下的，沒有頁首           | 左 240 到 496、中 496 到 1124、右 1124 到 1440；原型相同                                                        | 相符                                   |
| 排法                 | `#role-annotator`                      | 1024、768                 | 已載入               | 清單左上、說明左下、題目在右，不左右滑           | 1024：左欄 256；768：左欄 200、題目卡 456 到 752；原型相同。多出的寬度 0                                        | 相符                                   |
| 排法                 | `#role-annotator`                      | 390、375                  | 已載入               | 沒有左右欄，麵包屑在品牌列下                     | 麵包屑上緣 64，原型 64                                                                                          | 相符                                   |
| 題目區的左右留白     | `#role-annotator`                      | 1440、768、390、375       | 已載入               | 390：左右各 24、間隔 16、進度寬 146              | 四種寬度、淺色與深色都和原型相同：390 是 24、16、146；375 是 24、16、131；768 是 16、8、76；1440 是 24、54、260 | 相符（缺陷 2 已修）                    |
| 麵包屑               | `#role-annotator`                      | 1440、1024、768、390、375 | 任務名稱很長         | 一列，只截任務名稱                               | 390：第幾筆在 308 到 374，完整                                                                                  | 相符；E1、E2、E6                       |
| 左欄標題與列         | `#role-annotator`                      | 1440、768                 | 已載入               | 標題左、筆數右；摘要最多兩行；一列有底色         | 相符                                                                                                            | 相符；E1、E2                           |
| 導覽列               | `#role-annotator`                      | 1440、1024、768           | 已載入               | 四個在同一列、不重疊                             | 每一種寬度都不重疊，點得到的就是那顆按鈕                                                                        | 相符；E1、E4                           |
| 導覽列               | 同上                                   | 1440                      | 最後一筆             | 「下一筆」停用而焦點還在，再按沒有動             | 按 `Enter` 與 `Alt` 加右方向鍵，網址不變                                                                        | 已核可例外 W6（維護者 2026-12-24）     |
| 進度                 | 同上                                   | 1440、390                 | 已載入               | 字在上、條在下                                   | 3 / 10 是 30%                                                                                                   | 相符；E1                               |
| 題目卡               | 同上                                   | 1440、768、390            | 已載入               | 小標在上、全文在下，沒有「…」                    | 30 萬字全文相同；很長的字在卡片內折行                                                                           | 相符                                   |
| 題目小標到全文的距離 | 同上                                   | 1440、768、390、375       | 只有一個輸入欄位     | 6px                                              | 6px，淺色與深色                                                                                                 | 相符（缺陷 3 已修）                    |
| 還不能作答           | 原型是標記卡                           | 1440、768、390            | 已載入               | 題目卡正下方，同寬                               | 1440：兩個都是 520 到 1100                                                                                      | 已核可例外 W11（維護者 2026-12-24）    |
| 任務設定不完整       | `sim_state=task_incomplete`            | 1440                      | 輸出類型是空的       | 只有一則錯誤，仍可換筆                           | 相符                                                                                                            | 相符                                   |
| 右欄                 | `#tab-guideline`                       | 1440                      | 已載入               | 只有「說明與檔案」，沒有任務目標                 | 相符                                                                                                            | 已核可例外 W9（維護者 2026-12-24）；E1 |
| 右欄                 | `#role-annotator`                      | 1440                      | 已收起               | 換筆仍收起                                       | 相符                                                                                                            | 相符                                   |
| 手機抽屜             | `#modal-mobile-drawer`                 | 390、375                  | 收合、打開           | 貼在底部導覽上緣，最高半個畫面，不蓋住「下一筆」 | 390：把手 709 到 761，打開後上緣 511；375 高 667：打開後上緣 334，「下一筆」下緣 157                            | 相符                                   |
| 導覽列               | `#role-annotator`                      | 五種                      | 很長的題目，捲到最後 | 仍在麵包屑下、按得到                             | 相符，最後一行沒有被抽屜蓋住                                                                                    | 相符                                   |
| 換筆，題目載入中     | 原型沒有                               | 1440                      | 載入中               | 位置已換，沒有舊題目                             | 連按五次，每一次都是新的位置加骨架                                                                              | 相符                                   |
| 找不到、無權限       | `annotation-list#state-task-not-found` | 1440                      | 失去角色、權限關掉   | 只有標題、說明與「回儀表板」                     | 相符                                                                                                            | 相符                                   |
| 按住 `Alt` 加方向鍵  | 同上                                   | 1440                      | 按住                 | 只換一筆                                         | 樣本 59 → 58                                                                                                    | 已核可例外 W8（維護者 2026-12-24）     |

數字是距離畫面左上角的像素，用 Playwright 的 `getBoundingClientRect` 在同一個寬度量原型與前端。淺色與深色的位置相同。英文在五種寬度都不左右滑、按鈕不重疊；768 的進度換到按鈕下面自己一列。

`node scripts/compare-prototype-impl.mjs openspec/changes/annotation-workspace-open/style-map.json --frontend http://localhost:5283`：

```text
EXCEPTION E6 標記員 試標 1470 › 麵包屑連結 [light, dark] border-radius: 0px -> 4px
EXCEPTION E2 標記員 試標 1470 › 麵包屑分隔 [light, dark] font-size: 11px -> 12px
EXCEPTION E1 標記員 試標 1470 › 麵包屑目前層級 [light] color: no difference
EXCEPTION E1 標記員 試標 1470 › 麵包屑目前層級 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E1 標記員 試標 1470 › 左欄標題 [light] color: no difference
EXCEPTION E1 標記員 試標 1470 › 左欄標題 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E2 標記員 試標 1470 › 目前那一列的序號 [light, dark] font-size: 11px -> 12px
EXCEPTION E2 標記員 試標 1470 › 其他列的序號 [light, dark] font-size: 11px -> 12px
EXCEPTION E1 標記員 試標 1470 › 其他列的序號 [light] color: no difference
EXCEPTION E1 標記員 試標 1470 › 其他列的序號 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E4 標記員 試標 1470 › 下一筆按鈕 [light, dark] padding: 6px 12px -> 0px 12px
EXCEPTION E1 標記員 試標 1470 › 進度文字 [light] color: no difference
EXCEPTION E1 標記員 試標 1470 › 進度文字 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E1 標記員 試標 1470 › 說明區收合按鈕 [light] color: no difference
EXCEPTION E1 標記員 試標 1470 › 說明區收合按鈕 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E4 標記員 試標 1470 › 說明區收合按鈕 [light, dark] font-size: 16px -> 14px
EXCEPTION E4 標記員 試標 1470 › 說明區收合按鈕 [light, dark] font-weight: 400 -> 500
EXCEPTION E1 標記員 試標 1470 › 操作指引小標 [light] color: no difference
EXCEPTION E1 標記員 試標 1470 › 操作指引小標 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E2 已送出的列與摘要標籤 1470 › 已送出的序號 [light, dark] font-size: 11px -> 12px
EXCEPTION E1 對話串的摘要標籤 1470 › 摘要標籤 [light] color: no difference
EXCEPTION E1 對話串的摘要標籤 1470 › 摘要標籤 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E2 對話串的摘要標籤 1470 › 摘要標籤 [light, dark] font-size: 11px -> 12px
TOTAL: 35 element(s), 0 difference(s), 0 data colour(s), 23 exception(s), 0 error(s)
EXIT 0
```

腳本不量距離、行高與陰影，所以缺陷 2、3 是另外量到的，修好之後也另外重量。

其他瀏覽器實測：

- **連按五次「下一筆」**，每一筆的回應都延遲，而且先送的最慢：停在第 6 筆，之後 1.5 秒不變，只讀出「樣本 6 / 10」
- **重新整理**：停在同一筆。**上一頁**：從清單進來換過九筆，第一次畫面不變，第二次離開工作區；沒有逐筆退回
- **第二個瀏覽器分頁**：各自停在自己的那一筆；失去角色之後兩個都是「找不到這個任務」
- **中途換語言**，新語言的回應延遲：題目、清單、說明都還在，沒有骨架，題目沒有重讀，焦點還在語言按鈕
- **只用鍵盤**：麵包屑、目前那一列、上一筆、下一筆、收合鈕各一個停留點；方向鍵只移動焦點，`Enter` 才換；`End` 會載入後面的列；總覽開著時不換筆。目前那一列看得到 3px 的焦點環
- **輸入法**：組字中按 `Alt` 加右方向鍵不換筆、不攔下；選字之後再按才換。頁面還沒有輸入框，所以臨時放了一個
- **四種快捷鍵**：`Ctrl/Cmd + S`、`Ctrl/Cmd + Enter` 都攔下，畫面不變
- **失敗**：外框、清單、題目分別回 `500`，各有自己的訊息與「重試」，按了就恢復。清單失敗時兩顆按鈕停用
- **瀏覽器儲存**：只有工作頁籤；`localStorage` 沒有憑證
- **正式建置**：12 則旅程通過，換筆與換語言的實測結果相同；建置的檔案裡沒有開發頁與受保護欄位的名稱

### 待維護者確認

都不擋結論。維護者已於 2026-12-24 接受這四筆，畫面維持現狀，見[裁定](https://github.com/label-suite/label-suite/issues/1387#issuecomment-8013324566)；先前是主 session 依維護者 2026-12-23 的授權[接受](https://github.com/label-suite/label-suite/issues/1279#issuecomment-7994437096)。W9、W11 是過渡的差異：#1351 加上「操作紀錄」頁籤、#778 換掉題目下方那一句之後，前端與原型相同。確認單是 [#1387](https://github.com/label-suite/label-suite/issues/1387)。

| 編號 | 區塊                       | 與原型的差異                                                 | 看到的結果                                   | 狀態                                                 |
| :--- | :------------------------- | :----------------------------------------------------------- | :------------------------------------------- | :--------------------------------------------------- |
| W6   | 停用的「上一筆」「下一筆」 | 仍停得到焦點；原型停不到                                     | 到最後一筆時焦點還在「下一筆」，再按沒有反應 | 已核可例外（維護者 2026-12-24）                      |
| W8   | 按住 `Alt` 加方向鍵        | 只換一筆；原型一直換                                         | 樣本 59 → 58                                 | 已核可例外（維護者 2026-12-24）                      |
| W9   | 右欄標題                   | 只有「說明與檔案」；原型另有「操作紀錄」頁籤                 | 和登記相同，由 #1351 加                      | 已核可例外（維護者 2026-12-24）；過渡，由 #1351 取代 |
| W11  | 題目下方                   | 一句「目前只能閱讀題目，還不能作答。」；原型是標記卡與操作列 | 和登記相同，由 #778 換掉                     | 已核可例外（維護者 2026-12-24）；過渡，由 #778 取代  |

W1 到 W5、W7 已由 #1286 解決，W10 由維護者定案，不再是差異。同一則留言也記了一個已知的限制：被帶回清單之後，第一次按瀏覽器的上一頁畫面不會變。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                            | 結果 |
| :----------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | 單一標籤、多標籤加自由文字、配對、對話串四種任務，走同一組端點                                                                                                                      | 通過 |
| 6 測試集答案不外露 | 匯入帶答案、切分與其他受保護欄位的資料，名稱與值都有記號；別人的作答、姓名、審核員的說明、檔名也有。各種角色與四種錯誤共 281 個回應的本文與標頭，加上伺服器的紀錄檔，找不到任何記號 | 通過 |

只差測試集的兩個任務：

- **題目**：公開內容相同的 15 筆，左欄那一列與題目逐字相同
- **順序**：兩邊的順序都只由種子與樣本識別碼決定，重新計算後完全相同，和切分無關
- **固定種子與識別碼的逐字比對**：`test_annotation_workspace_isolation.py`，比對前不排序，附兩個會失敗的反例

03-02-S254 交給本單的那一段：標記員試了 11 種端點，摘要與項目內容都沒有受保護欄位的名稱、內容與審查依據。受保護的欄位也不能設成輸入或清單標題，建立任務時就被拒絕。

### DoD

| 項目                             | 結果   | 證據                                                                                       |
| :------------------------------- | :----- | :----------------------------------------------------------------------------------------- |
| Scenario、覆蓋表、Decision Table | 通過   | 見上                                                                                       |
| 畫面對照                         | 通過   | 樣式腳本結束碼 0；每一列都是相符或已核可例外（W6、W8、W9、W11 於 2026-12-24 經維護者接受） |
| 後端整套，SQLite                 | 通過   | CI `backend-sqlite`，四段                                                                  |
| 後端整套，PostgreSQL             | 通過   | CI `backend-postgres`，四段共 7,999 個，0 個略過                                           |
| 前端測試、型別、lint、建置       | 通過   | CI `frontend`，6,894 個                                                                    |
| E2E 整套                         | 通過   | CI `e2e (1)` 到 `(4)` 與 `(matrix)`，1,106 個，沒有重試才過的                              |
| E2E，標記工作區                  | 通過   | `49282fa3d` 加驗收補的一則，42 則各一次                                                    |
| 覆蓋率三項                       | 通過   | CI `coverage`，見下                                                                        |
| migration                        | 不適用 | 沒有資料表異動                                                                             |
| 契約零差異                       | 通過   | CI `api-contract`                                                                          |
| 規格、文件站、格式               | 通過   | CI `specs`、`docs-site`、`format`；`openspec validate --strict` 本機通過                   |
| 大量資料的讀取時間               | 通過   | 後端開發者量測（`259ae80bb`），驗收沒有重跑，見下                                          |

`f668183b4` 之後的提交，以及和 #1200 合併之後的版本，由主 session 確認 CI。

關鍵路徑的分支覆蓋率，門檻 90%：

| 項目     |  後端 |  前端 |
| :------- | ----: | ----: |
| 認證     | 94.4% | 98.8% |
| 授權     | 98.2% | 96.6% |
| 答案隔離 | 96.0% | 97.3% |

後端限 1 GB、2 顆 CPU，每格是最慢的一次。主機當時不是完全閒置：

| 讀什麼                                                     | SQLite（上限 10 秒） | PostgreSQL（上限 5 秒） |
| :--------------------------------------------------------- | -------------------: | ----------------------: |
| 外框，自己 2,000 筆，200,000 與 600,000 個名額             |                 1.36 |                    0.50 |
| 左欄第一頁與最後一頁，同上                                 |                 1.20 |                    0.42 |
| 一筆普通的題目                                             |                 0.02 |                    0.02 |
| 1 MB 文字、1 MB 而 100 層、縮排剛好 2,097,152 位元組的題目 |                 0.98 |                    0.77 |
| 一頁 50 筆，每筆 1 MB 文字                                 |                 0.14 |                    0.14 |
| 一頁 50 筆，每筆 1 MB 的數字清單                           |                 2.07 |                    2.12 |

一筆題目的回應最大 2,516,851 位元組，上限 5 MiB。

### 帳本與進度欄

歸檔時由 `ops` 改 `scenario-ledger.json`：

- **刪除 22 筆**（完整驗證）：07-02-S36、06-02-S46、07-01-S50、04-01-S213、04-02-S08、04-02-S11、04-02-S16、04-02-S27、04-02-S374、04-02-S375、04-02-S376、04-02-S377、07-02-S86、04-01-S04、04-01-S18、04-01-S23、04-01-S24、04-01-S37、04-01-S38、04-01-S39、04-01-S51、04-01-S52
- **改或新增 9 筆**，`status` 都是 `partial`：

| 編號              | `issue` | 還沒驗的                              |
| :---------------- | :------ | :------------------------------------ |
| 04-02-S01（新增） | 778     | 中欄的作答                            |
| 04-02-S05         | 1317    | 按下送出被擋                          |
| 04-02-S29         | 1317    | 儲存與送出兩個快捷鍵                  |
| 04-02-S45         | 1228    | 審核員                                |
| 04-02-S313        | 1350    | 審核員（#1228）、處置例外的專案負責人 |
| 05-03-S22         | 1317    | 送出的回應                            |
| 04-01-S22         | 1338    | 篩選與搜尋的控制項                    |
| 07-01-S104        | 1228    | (4) 審核員                            |
| 07-02-S64         | 782     | 其他小標籤                            |

- **04-02-S378** 維持指向 #1280，註明文字已驗
- **03-02-S254** 由 #1200 的歸檔更新；標記員的摘要與項目內容已驗，不要再指向本單

模組索引的實作進度，六列：

| 頁    | 本單增加                                                                                                            |
| :---- | :------------------------------------------------------------------------------------------------------------------ |
| 04-01 | 完整：S04、S18、S23、S24、S37、S38、S39、S51、S52、S213；一部分：S22                                                |
| 04-02 | 由「尚未盤點」改成部分交付：開啟工作區、挑一筆與翻筆、右欄的文字。完整 29 條，一部分 S01、S05、S29、S45、S313、S378 |
| 05-03 | 一部分：S22                                                                                                         |
| 06-02 | 完整：S46                                                                                                           |
| 07-01 | 完整：S50；一部分：S104                                                                                             |
| 07-02 | 完整：S36、S86；一部分：S64                                                                                         |

### 移交

每一張都查過還開著。`tasks.md` 寫的 #775 與 #781 已經關閉，改成 #1338 與 #1350、#1351。

| 接手  | 要做的                                                                          |
| :---- | :------------------------------------------------------------------------------ |
| #778  | S01 的作答；換掉「目前只能閱讀題目，還不能作答。」；判斷設定缺少的必要內容      |
| #1317 | S05、S29、05-03-S22；用真的提交重跑由測試工具準備的那幾條；有沒存的作答時的換筆 |
| #1280 | S378 的檔案                                                                     |
| #1318 | 對話串一則一則的版面；沒有設定對話串時的摺疊區塊                                |
| #1319 | 試標結束或任務已完成時能不能寫                                                  |
| #1258 | 沿用 `summarise` 與 `SUMMARY_MAX_LENGTH`                                        |
| #1338 | 04-01-S22 的控制項                                                              |
| #1228 | S45、07-01-S104 的 (4)、S313 的審核員                                           |
| #1350 | S313 的專案負責人                                                               |
| #1351 | 右欄標題換成兩個頁籤，連操作紀錄一起加                                          |
| #782  | 07-02-S64                                                                       |

### 人工驗收步驟（留作紀錄）

1. **啟動**：在 `backend/` 依序執行 `uv sync`、`uv run alembic upgrade head`，設 `CORS_ALLOWED_ORIGINS=http://localhost:5173`、`CELERY_TASK_ALWAYS_EAGER=true`、`IAA_STAND_IN_ENABLED=true`，再執行 `uv run uvicorn app.main:create_app --factory --port 8000`。不設 `DATABASE_URL`，用 SQLite。另一個終端機在根目錄執行 `VITE_API_BASE_URL=http://localhost:8000 pnpm --filter frontend dev`，打開 `http://localhost:5173`
2. **用什麼身分登入**：用 `e2e/shared/account_db.py add --email <Email> --name <姓名>` 建一位負責人、兩位標記員與一位審核員，密碼由標準輸入給。指令在 `backend/` 執行，帶 `PYTHONPATH=.` 與同一個 SQLite 檔
3. **準備任務**：負責人建立一個有資料集的任務，填「標記說明內容」，加入另外三個人，在任務詳情的「概覽」按「新增試標回合」
4. **標記員**：
   - 點側欄「標記作業」→ 進入那個任務 → 按第 3 列的「編輯」→ 左邊是「標記清單」，中間是題目，右邊是「說明與檔案」；麵包屑最後是「樣本 3 / N」，左欄第 3 列有底色
   - 題目下面是「目前只能閱讀題目，還不能作答。」，沒有「儲存草稿」與「送出標記」
   - 按「下一筆」→ 題目、麵包屑、左欄與網址的 `sample_id` 一起換。重新整理 → 停在同一筆
   - 按到最後一筆 →「下一筆」變淡，再按沒有反應
   - 按 `Alt` 加左方向鍵 → 回到前一筆，瀏覽器沒有回上一頁
   - 按「收合說明區」再換一筆 → 右欄仍是收起的
   - 切成英文 → 仍是同一筆，麵包屑是 `Sample … of …`，任務名稱不變
   - 點麵包屑的任務名稱 → 回到這個任務的標記清單
   - 把視窗縮到 375 寬 → 只剩題目，下面有「說明與檔案」；打開之後仍按得到「下一筆」
5. **刻意要試的失敗路徑**：
   - 審核員打開標記員的網址 → 到標記清單，顯示「找不到這個任務」
   - 把網址的 `sample_id` 改成亂數 → 顯示自己的第一筆，網址跟著改，沒有說明
   - 拿掉 `run_type` → 仍是試標，網址補上 `run_type=dry_run`
   - 標記員開著工作區，負責人在任務詳情移除他，他按「下一筆」→ 留在原地，變成「找不到這個任務」
   - 標記員開著工作區，在另一台改密碼讓這一台失效，再按「下一筆」→ 回到登入頁，題目不在畫面上
6. **收尾**：停掉兩個程式，刪掉 `backend/` 裡的 SQLite 檔

### 缺陷

都已修好，沒有還開著的。

| 編號 | 嚴重度 | 缺陷                                                                 | 負責角色                   | 修正                                       | 重驗（`380704fac`）                                                                                                  |
| :--- | :----- | :------------------------------------------------------------------- | :------------------------- | :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------- |
| 1    | Medium | 登入結束之後，工作區一直停在載入中，不回登入頁。標記清單也停在原畫面 | `frontend-developer`       | `f00bc7e83`；E2E `380704fac`               | 登入被撤銷、超過絕對上限兩種，各試工作區（「下一筆」與左欄的列）、清單換頁、挑任務，8 次都回到登入頁，題目不在畫面上 |
| 2    | Low    | 手機上題目區的左右留白 16、間隔 8、進度寬 178；原型 24、16、146      | `frontend-developer`       | `1daf34457`，附 E2E                        | 四種寬度、淺色與深色都和原型相同                                                                                     |
| 3    | Low    | 題目小標到全文 16px，原型 6px                                        | `frontend-developer`       | `1daf34457`，附 E2E                        | 同上，都是 6px                                                                                                       |
| 4    | Low    | S06 的單元測試標題寫「沒帶」，實際只打開不認得的值                   | 驗收、`frontend-developer` | `2fe017dc1` 補 E2E，`f00bc7e83` 改單元測試 | 通過                                                                                                                 |
| 5    | Low    | S07 的主責測試傳不進第 2 回合                                        | 驗收                       | `2fe017dc1`，在 S08 的 E2E 補標題          | 通過                                                                                                                 |

重現缺陷 1：標記員打開第 2 筆，用 `account_db.py set --email <Email> --revoke-sessions` 撤銷他的登入，或用 `age` 把登入往前移 90 天，再按「下一筆」。

### 觀察

- **登入結束後，登入頁少了「登入已過期，請重新登入」**：共用登入部分的既有問題，不屬於本單，由 [#1385](https://github.com/label-suite/label-suite/issues/1385) 處理。規格 01-05 §不能通行的登入狀態不說明原因 第 4 條要求這一句。頁面自己的讀取先拿到原因、憑證跟著清掉，之後守門再問時已經沒有原因。沒有改過的任務列表在頁面裡搜尋時也一樣；換到儀表板時看得到，因為守門那次一起問
- **任務詳情在登入結束後切到「設定」**，停在「任務詳情載入失敗」，沒有回登入頁。同樣不屬於本單，也由 #1385 處理
- **題目卡有陰影，原型沒有**：來自共用的 `components/ui/card.tsx`，每一頁都一樣，`design/system/components/card.md` 已經寫到。本單沒有改它
- **外殼與清單列比原型矮幾像素**（例如麵包屑列 40.5，原型 44.4）：前端內文的行高是 1.5，原型是 1.8，全站相同
- 換筆很快時，被略過的題目請求會取消，瀏覽器的網路面板看得到；沒有錯誤訊息

### 待處理

無。每一條剩下的範圍都有還開著的接手單。
