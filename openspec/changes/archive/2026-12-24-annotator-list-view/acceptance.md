## 驗收：annotator-list-view

結論：**通過**（4 筆畫面差異 W1 到 W4 已由維護者於 2026-12-24 接受，見[該節](#待維護者確認)）。合併後的版本由 CI 證明，合併前要全綠

167 個情境都有證據，沒有一個失敗。規格頁的 61 條有 59 條完整、2 條一部分；接手的 03-02-S254 驗完清單那一半。Hard Rule 5 與 6 成立。

功能驗的版本是 `7550f2c83`；升版說明在 `b2ba7029a` 核對。之後併入的 `main`（#1414）沒有再重驗，由 CI 證明。證據有五種：自動測試（主責的逐則讀過斷言）、規則破壞、API 實測（自己的服務，SQLite 與 PostgreSQL 16 各一次，每個人以 Email 與密碼登入）、瀏覽器實測（自己的前後端，Chromium），與 CI。

### Scenario 結果

| 規格                   | Scenario                                | 規格頁驗收標準 | 證據                                                                               | 結果                                 |
| :--------------------- | :-------------------------------------- | :------------- | :--------------------------------------------------------------------------------- | :----------------------------------- |
| annotation-list        | 清單沒有排序控制項                      | 04-01-S26      | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`；瀏覽器實測  | 通過                                 |
| annotation-list        | 標記員清單的六個欄位                    | 04-01-S57      | `annotation-table.test.tsx`；瀏覽器實測                                            | 通過                                 |
| annotation-list        | 標記員清單沒有標記者欄                  | 04-01-S58      | `annotation-table.test.tsx`；瀏覽器實測                                            | 通過                                 |
| annotation-list        | 表格不加區塊標題                        | 04-01-S100     | `annotation-table.test.tsx`                                                        | 通過                                 |
| annotation-list        | 點資料列進工作區                        | 04-01-S61      | `annotation-list.spec.ts`                                                          | 通過                                 |
| annotation-list        | 點編輯進工作區                          | 04-01-S62      | `annotation-list.spec.ts`；瀏覽器實測                                              | 通過                                 |
| annotation-list        | 每一列的內容                            | 無             | `annotation-list-card.test.tsx`                                                    | 通過                                 |
| annotation-list        | 整列與編輯去同一個地方                  | 無             | `annotation-list-card.test.tsx`                                                    | 通過                                 |
| annotation-list        | 讀取中顯示載入中                        | 04-01-S29      | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`              | 通過                                 |
| annotation-list        | 載入中與空狀態分得出來                  | 04-01-S30      | `annotation-list-page.list.test.tsx`                                               | 通過                                 |
| annotation-list        | 篩選後沒有結果的文案                    | 04-01-S27      | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`；瀏覽器實測  | 通過                                 |
| annotation-list        | 本來就沒有資料的文案                    | 04-01-S28      | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`              | 通過                                 |
| annotation-list        | 兩種空不混用                            | 04-01-S31      | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`              | 通過                                 |
| annotation-list        | 任務資訊卡或清單讀取失敗                | 無             | `annotation-list-page.test.tsx`、`annotation-list-card.test.tsx`                   | 通過                                 |
| annotation-list        | 換頁時保留目前的列                      | 無             | `list-pages-stay.test.tsx`                                                         | 通過                                 |
| annotation-list        | 原來是空的時換條件顯示載入中            | 無             | `use-annotation-list.test.tsx`                                                     | 通過                                 |
| annotation-list        | 換任務時顯示載入中                      | 無             | `list-pages-stay.test.tsx`                                                         | 通過                                 |
| annotation-list        | 用控制項換條件時舊的列留著              | 無             | `annotation-list-page.list.test.tsx`                                               | 通過                                 |
| annotation-list        | 原來是讀取失敗時換條件顯示載入中        | 無             | `annotation-list-page.list.test.tsx`                                               | 通過                                 |
| annotation-list        | 窄螢幕不撐高                            | 04-01-S33      | `annotation-list-layout.spec.ts`；瀏覽器實測                                       | 通過                                 |
| annotation-list        | 中等寬度的卡片                          | 無             | `annotation-list-layout.spec.ts`                                                   | 通過                                 |
| annotation-list        | 行動版列高緊湊                          | 04-01-S101     | `annotation-list-layout.spec.ts`；瀏覽器實測                                       | 通過                                 |
| annotation-list        | 摘要不會窄到一行一兩個字                | 無             | `annotation-list-layout.spec.ts`；瀏覽器實測                                       | 通過                                 |
| annotation-list        | 完成狀態篩選的選項                      | 04-01-S65      | `annotation-toolbar.test.tsx`                                                      | 通過                                 |
| annotation-list        | 篩選即時反映                            | 04-01-S66      | `annotation-list-search.spec.ts`；瀏覽器實測                                       | 通過                                 |
| annotation-list        | 清除篩選還原完整列表                    | 04-01-S67      | `annotation-list-search.spec.ts`；瀏覽器實測                                       | 通過                                 |
| annotation-list        | 篩選後分頁回第一頁                      | 04-01-S72      | `annotation-list-search.spec.ts`                                                   | 通過                                 |
| annotation-list        | 搜尋後分頁回第一頁                      | 04-01-S73      | `annotation-list-search.spec.ts`                                                   | 通過                                 |
| annotation-list        | 結果為空時可隱藏分頁                    | 04-01-S74      | `annotation-list-search.spec.ts`；瀏覽器實測                                       | 通過                                 |
| annotation-list        | 選字時不搜尋                            | 無             | `annotation-list-page.list.test.tsx`；瀏覽器實測                                   | 通過                                 |
| annotation-list        | 還沒選定的英文字照樣搜尋                | 無             | `use-keyword-box.test.ts`、`use-annotation-list-params.test.tsx`；瀏覽器實測       | 通過                                 |
| annotation-list        | 停頓之後可以接著打                      | 無             | `annotation-list-page.list.test.tsx`、`annotation-list-search.spec.ts`；瀏覽器實測 | 通過                                 |
| annotation-list        | 只畫最後一次的結果                      | 無             | `use-annotation-list.test.tsx`                                                     | 通過                                 |
| annotation-list        | 讀螢幕聽得到結果                        | 無             | `annotation-list-view.test.tsx`；瀏覽器實測                                        | 通過                                 |
| annotation-list        | 摘要是單一欄位                          | 04-01-S75      | `test_annotation_item_summaries.py`                                                | 通過                                 |
| annotation-list        | 指定輸出欄位當清單標題視同沒指定        | 04-01-S76      | `test_annotation_item_summaries.py`                                                | 通過                                 |
| annotation-list        | 指定欄位是空的就補位                    | 04-01-S77      | `test_annotation_item_summaries.py`                                                | 通過                                 |
| annotation-list        | 物件陣列顯示筆數                        | 04-01-S80      | `test_annotation_item_summaries.py`                                                | 通過                                 |
| annotation-list        | 純物件顯示欄位數                        | 04-01-S81      | `test_annotation_item_summaries.py`                                                | 通過                                 |
| annotation-list        | 對話串取第一則文字                      | 04-01-S82      | `test_annotation_item_summaries.py`                                                | 通過                                 |
| annotation-list        | 有發言者就加前綴                        | 04-01-S83      | `test_annotation_item_summaries.py`                                                | 通過                                 |
| annotation-list        | 沒設發言者就不加前綴                    | 04-01-S84      | `test_annotation_item_summaries.py`                                                | 通過                                 |
| annotation-list        | 沒設對話串欄位不硬取 text               | 04-01-S85      | `test_annotation_item_summaries.py`                                                | 通過                                 |
| annotation-list        | 摘要標籤只在工作區顯示                  | 04-01-S86      | `test_annotation_item_summaries.py`                                                | 通過                                 |
| annotation-list        | 前綴與標籤不靠猜                        | 04-01-S114     | `test_annotation_item_summaries.py`                                                | 通過                                 |
| annotation-list        | 都產不出文字就退回 id                   | 04-01-S78      | `test_annotation_item_summaries.py`                                                | 通過                                 |
| annotation-list        | 連 id 都沒有就顯示列號                  | 04-01-S79      | `test_annotation_item_summaries.py`                                                | 通過                                 |
| annotation-list        | 受保護的 id 不出現在摘要                | 04-01-S194     | `test_annotation_item_summaries.py`                                                | 通過                                 |
| annotation-list        | 長文本預設截斷                          | 04-01-S88      | `annotation-list-layout.spec.ts`；瀏覽器實測                                       | 通過                                 |
| annotation-list        | 展開全文不觸發導頁                      | 04-01-S89      | `annotation-list-layout.spec.ts`；瀏覽器實測                                       | 通過                                 |
| annotation-list        | 換條件後展開的列                        | 無             | `annotation-list-page.list.test.tsx`、`summary-cell.test.tsx`                      | 通過                                 |
| annotation-list        | 短文本沒有展開按鈕                      | 04-01-S90      | `annotation-list-layout.spec.ts`；瀏覽器實測                                       | 通過                                 |
| annotation-list        | 標記員看不到累計耗時                    | 04-01-S91      | `test_annotation_item_activity.py`                                                 | 通過                                 |
| annotation-list        | 處理狀況由歷程推導                      | 04-01-S92      | `test_annotation_item_activity.py`；瀏覽器實測                                     | 通過                                 |
| annotation-list        | 同時戳取最後寫入                        | 04-01-S93      | `test_annotation_item_activity.py`                                                 | 通過                                 |
| annotation-list        | 沒有事件就空狀態                        | 04-01-S94      | `last-activity.test.tsx`；瀏覽器實測                                               | 通過                                 |
| annotation-list        | 最後動作是中文標籤                      | 04-01-S95      | `annotation-list.spec.ts`、`last-activity.test.tsx`；瀏覽器實測                    | 通過                                 |
| annotation-list        | 試標未揭露時只看得到自己的事件          | 04-01-S105     | `test_annotation_item_activity.py`                                                 | 通過                                 |
| annotation-list        | 看不到別的標記員的事件                  | 04-01-S106     | `test_annotation_item_activity.py`；API 實測                                       | 通過                                 |
| annotation-list        | 揭露後與正式標記也只看得到自己的動作    | 04-01-S107     | `test_annotation_item_activity.py`                                                 | 通過                                 |
| annotation-list        | 只存過草稿                              | 04-01-S111     | `test_annotation_item_activity.py`；瀏覽器實測                                     | 通過                                 |
| annotation-list        | 還沒被動過的那一列                      | 04-01-S112     | `test_annotation_item_activity.py`；瀏覽器實測                                     | 通過                                 |
| annotation-list        | 退場的舊動作原樣顯示                    | 04-01-S108     | `history-action-pill.test.tsx`                                                     | 通過                                 |
| annotation-list        | 退場但有標籤的兩個仍顯示中文            | 04-01-S109     | `history-action-pill.test.tsx`                                                     | 通過（規格頁那一列還有審核員的一半） |
| annotation-list        | 無法裁決的文案同源                      | 04-01-S110     | `history-actions.test.ts`                                                          | 通過（規格頁那一列還有審核員的一半） |
| annotation-list        | 語言切換重新套用文字                    | 04-01-S102     | `annotation-list-view.test.tsx`；瀏覽器實測                                        | 通過                                 |
| annotation-list        | 切換語言後搜尋照新的字                  | 無             | `annotation-list-view.test.tsx`；瀏覽器實測                                        | 通過                                 |
| annotation-list-search | 搜尋比對輸入欄位                        | 04-01-S68      | `test_annotation_item_search.py`；API 實測                                         | 通過                                 |
| annotation-list-search | 搜尋不比對背景欄位                      | 04-01-S70      | `test_annotation_item_search.py`；API 實測                                         | 通過                                 |
| annotation-list-search | 用樣本 ID 搜尋                          | 04-01-S103     | `test_annotation_item_search.py`；API 實測                                         | 通過                                 |
| annotation-list-search | 搜尋照畫面上的字、不分大小寫            | 04-01-S223     | `test_annotation_item_search.py`、`test_item_search_entry.py`；API 實測            | 通過                                 |
| annotation-list-search | 萬用字元與引號照字面比對                | 無             | `test_annotation_item_search.py`；API 實測                                         | 通過                                 |
| annotation-list-search | 用發言者名稱搜得到                      | 04-01-S71      | `test_annotation_item_search.py`、`test_item_search_entry.py`                      | 通過                                 |
| annotation-list-search | 摘要不出現佔位字串                      | 04-01-S87      | `test_annotation_item_search.py`、`test_item_search_entry.py`                      | 通過                                 |
| annotation-list-search | 摘要與搜尋同一份規則                    | 04-01-S115     | `test_annotation_item_search.py`                                                   | 通過                                 |
| annotation-list-search | 不會跨欄位湊出一個詞                    | 無             | `test_item_search_entry.py`                                                        | 通過                                 |
| annotation-list-search | 用完成時間搜尋                          | 04-01-S104     | `test_annotation_item_search.py`、`test_search_rules.py`；API 實測                 | 通過                                 |
| annotation-list-search | 日光節約前後照當時的時間                | 無             | `test_search_rules.py`                                                             | 通過                                 |
| annotation-list-search | 瀏覽器回報的舊時區名稱也認得            | 無             | `test_annotation_item_search.py`、`ci.yml`；API 實測                               | 通過                                 |
| annotation-list-search | 搜尋不比對輸出欄位                      | 04-01-S69      | `test_annotation_item_search.py`、`test_item_search_entry.py`；API 實測            | 通過                                 |
| annotation-list-search | 五種不能搜尋的內容和不存在的詞逐字相同  | 無             | `test_annotation_item_isolation.py`；API 實測                                      | 通過                                 |
| annotation-list-search | 只差答案與切分的資料集搜尋相同          | 無             | `test_annotation_list_isolation.py`                                                | 通過                                 |
| annotation-list-search | 備妥的字裡沒有不能搜尋的內容            | 無             | `test_annotation_item_isolation.py`；API 實測                                      | 通過                                 |
| annotation-list-search | 搜尋加篩選翻完每一頁                    | 無             | `test_annotation_item_search.py`；API 實測                                         | 通過                                 |
| annotation-list-search | 兩種資料庫的結果相同                    | 無             | `test_annotation_item_search.py`                                                   | 通過                                 |
| annotation-list-search | 搜尋字串最多 200 個字                   | 04-01-S224     | `annotation-list-search.spec.ts`                                                   | 通過                                 |
| annotation-list-search | 平台先去空白再算長度                    | 無             | `test_annotation_item_search_params.py`；API 實測                                  | 通過                                 |
| annotation-list-search | 發布之後立刻搜得到                      | 無             | `test_annotation_item_search.py`；API 實測                                         | 通過                                 |
| annotation-list-search | 用列號的清單搜得到列號                  | 無             | `test_annotation_item_search.py`                                                   | 通過                                 |
| annotation-list-search | 備妥的字不齊時不少找                    | 無             | `test_annotation_item_search.py`；API 實測                                         | 通過                                 |
| annotation-list-search | 沒有備妥的可以補回來                    | 無             | `test_fill_search_texts.py`；API 實測                                              | 通過                                 |
| annotation-list-search | 一個任務的資料有問題不擋住其他的        | 無             | `test_fill_search_texts.py`                                                        | 通過                                 |
| annotation-list-search | 最大的資料量在上限內                    | 無             | 量測，見[數字](#數字)；這次沒有重量                                                | 通過                                 |
| annotation-list-search | 搜尋的句數固定                          | 無             | `test_annotation_item_volume.py`                                                   | 通過                                 |
| annotation-list-access | 挑任務拿得到的                          | 無             | `test_annotation_tasks.py`                                                         | 通過                                 |
| annotation-list-access | 任務資訊卡拿得到的                      | 無             | `test_annotation_tasks.py`                                                         | 通過                                 |
| annotation-list-access | 清單的一列拿得到的                      | 無             | `test_annotation_items.py`；API 實測                                               | 通過                                 |
| annotation-list-access | 請求帶別人的身分                        | 無             | `test_annotation_items.py`；API 實測                                               | 通過                                 |
| annotation-list-access | 篩選只在自己那一份裡                    | 無             | `test_annotation_items.py`；API 實測                                               | 通過                                 |
| annotation-list-access | 標記員只看得到自己的                    | 04-01-S36      | `test_annotation_items.py`、`test_history_reader_annotator.py`；API 實測           | 通過                                 |
| annotation-list-access | 試標只顯示指定回合                      | 04-01-S63      | `test_annotation_items.py`                                                         | 通過                                 |
| annotation-list-access | 正式標記是扣掉試標的剩餘                | 04-01-S64      | `test_annotation_items.py`                                                         | 通過                                 |
| annotation-list-access | 哪一個角色都看不出測試集                | 04-01-S195     | `test_annotation_list_isolation.py`                                                | 通過                                 |
| annotation-list-access | 每一種不提供的內容都帶記號              | 無             | `test_annotation_list_isolation.py`                                                | 通過                                 |
| annotation-list-access | 沒有標記員人數的欄位                    | 無             | `test_annotation_list_isolation.py`                                                | 通過                                 |
| annotation-list-access | 還沒開始的標記階段                      | 無             | `test_annotation_items.py`、`test_annotation_tasks.py`；API 實測                   | 通過                                 |
| annotation-list-access | 較早的回合與已關閉的那一輪              | 無             | `test_annotation_task_cycles.py`                                                   | 通過                                 |
| annotation-list-access | 標記員看不到標準答案                    | 04-01-S35      | `test_annotation_item_isolation.py`；API 實測                                      | 通過                                 |
| annotation-list-access | 標記員與審核員拿不到受保護的資料        | 03-02-S254     | `test_annotation_item_isolation.py`、`test_dataset_leak_scan.py`；API 實測         | 通過                                 |
| annotation-list-access | 形狀不對與超過最後一頁                  | 無             | `test_annotation_items.py`、`test_annotation_list_authz.py`；API 實測              | 通過                                 |
| annotation-list-access | 看不到的任務先於形狀                    | 無             | `test_annotation_list_authz.py`；API 實測                                          | 通過                                 |
| annotation-list-access | 搜尋的參數不對                          | 無             | `test_annotation_item_search_params.py`；API 實測                                  | 通過                                 |
| annotation-navigation  | 預設值不寫進網址                        | 04-01-S25      | `annotation-list-page.test.tsx`；瀏覽器實測                                        | 通過                                 |
| annotation-navigation  | 深連結可帶頁次                          | 04-01-S56      | `annotation-list.spec.ts`                                                          | 通過                                 |
| annotation-navigation  | 頁次無效或超過最後一頁時回到第一頁      | 04-01-S208     | `annotation-list.spec.ts`                                                          | 通過                                 |
| annotation-navigation  | 審核員的完成狀態先保留                  | 無             | `annotation-address.test.ts`、`annotation-list-page.test.tsx`                      | 通過                                 |
| annotation-navigation  | 檢視狀態帶進工作區                      | 04-01-S22      | `annotation-address.test.ts`、`annotation-list-search.spec.ts`                     | 通過                                 |
| annotation-navigation  | 打字不堆瀏覽紀錄                        | 無             | `annotation-list-search.spec.ts`；瀏覽器實測                                       | 通過                                 |
| page-url-params        | 無效的篩選與頁次一次整理完              | 無             | `list-pagination-acceptance.spec.ts`                                               | 通過                                 |
| page-url-params        | 頁面自己退役的參數跟著同一次整理拿掉    | 無             | `list-pagination-acceptance.spec.ts`                                               | 通過                                 |
| page-url-params        | 換頁時一併寫入還沒套用的關鍵字          | 無             | `list-pagination-acceptance.spec.ts`                                               | 通過                                 |
| page-url-params        | 改每頁筆數時篩選與頁次一起更新          | 無             | `list-pagination-acceptance.spec.ts`                                               | 通過                                 |
| page-url-params        | 接連兩次更新都保留                      | 無             | `list-pagination-acceptance.spec.ts`                                               | 通過                                 |
| page-url-params        | 沒有自己參數的列表只改頁次與每頁筆數    | 無             | `list-pagination-acceptance.spec.ts`                                               | 通過                                 |
| page-url-params        | 任務列表的網址帶太長的關鍵字            | 無             | `use-task-list-params.test.tsx`                                                    | 通過                                 |
| page-url-params        | 選字途中不寫進網址                      | 無             | `use-annotation-list-params.test.tsx`、`use-task-list-params.test.tsx`；瀏覽器實測 | 通過                                 |
| page-url-params        | 鍵盤一直不選定的英文字照樣寫進網址      | 無             | `use-annotation-list-params.test.tsx`；瀏覽器實測                                  | 通過                                 |
| task-publication       | 同一輪只備妥一次                        | 無             | `test_task_publication_search_texts.py`                                            | 通過                                 |
| task-publication       | 重送與被擋下的發布不備妥                | 無             | `test_task_publication_search_texts.py`                                            | 通過                                 |
| task-publication       | 備妥之後發布失敗可以再發布              | 無             | `test_task_publication_search_texts.py`                                            | 通過                                 |
| task-publication       | 備妥期間存了設定                        | 無             | `test_task_publication_search_texts.py`                                            | 通過                                 |
| task-publication       | 兩位負責人同時發布而且都要備妥          | 無             | `test_search_texts.py`、`test_task_publication_search_texts.py`                    | 通過                                 |
| task-publication       | 備妥到一半中斷                          | 無             | `test_search_texts.py`、`test_task_publication_search_texts.py`                    | 通過                                 |
| task-publication       | 備妥期間別人照常工作                    | 無             | 量測，見[數字](#數字)                                                              | 通過                                 |
| task-publication       | 沒有人用的字每天清掉                    | 無             | `test_search_text_cleanup.py`                                                      | 通過                                 |
| task-publication       | 超過一分鐘的發布不會被當成失敗          | 無             | `nginx-task-limits.test.mjs`、`use-publish-task.test.tsx`；真的入口設定等 90 秒    | 通過                                 |
| task-publication       | 其他請求照原本的上限                    | 無             | `nginx-task-limits.test.mjs`；真的入口設定在 60 秒回 `504`                         | 通過                                 |
| task-creation          | 清單標題只列得出輸入與背景              | 03-02-S38      | `list-title-dialogue.test.tsx`、`list-title.test.ts`                               | 通過                                 |
| task-creation          | 清單標題預覽顯示前三筆                  | 03-02-S39      | `list-title-dialogue.test.tsx`、`list-title.test.ts`                               | 通過                                 |
| task-creation          | 清單標題的欄位失效後回到自動            | 03-02-S40      | `list-title-dialogue.test.tsx`、`list-title.test.ts`                               | 通過                                 |
| task-creation          | id 改成輸出時清單標題回到自動           | 03-02-S41      | `list-title-dialogue.test.tsx`、`list-title.test.ts`                               | 通過                                 |
| task-creation          | 失效提示會一直留著                      | 03-02-S42      | `list-title.test.ts`                                                               | 通過                                 |
| task-creation          | id 改成不使用時清單標題不變             | 03-02-S43      | `list-title-dialogue.test.tsx`、`list-title.test.ts`                               | 通過                                 |
| task-creation          | 選定欄位的標題截斷與空白                | 無             | `list-title-dialogue.test.tsx`、`list-title.test.ts`                               | 通過                                 |
| task-creation          | 自動標題有發言者前綴                    | 03-02-S271     | `list-title-dialogue.test.tsx`                                                     | 通過                                 |
| task-creation          | 預覽和標記清單的摘要相同                | 無             | `list-title.test.ts`、`test_item_summary.py`                                       | 通過                                 |
| database-migration     | 升到最新後有一張空的搜尋文字表          | 無             | `test_item_search_text_migration.py`                                               | 通過                                 |
| database-migration     | 升降版中斷後可以重跑                    | 無             | `test_item_search_text_migration.py`                                               | 通過                                 |
| database-migration     | 搜尋用的字擋下不合法的列                | 無             | `test_item_search_text_migration.py`                                               | 通過                                 |
| database-migration     | 資料刪除時搜尋用的字一起刪              | 無             | `test_item_search_text_migration.py`                                               | 通過                                 |
| container-runtime      | 遷移失敗時後端不啟動                    | 無             | CI 的 `compose`                                                                    | 通過                                 |
| container-runtime      | 升版之後接著補齊搜尋的字                | 無             | CI 的 `compose`；指令另以真的伺服器試過                                            | 通過                                 |
| component-gallery      | 每個宣告的 variant 都在頁面上           | 無             | `overlay-sections.test.tsx`                                                        | 通過                                 |
| component-gallery      | 新原語各有一個區塊                      | 無             | `completeness.test.tsx`、`overlay-sections.test.tsx`                               | 通過                                 |
| component-gallery      | Metric 區塊展示標籤在上數值在下         | 無             | `completeness.test.tsx`                                                            | 通過                                 |
| component-gallery      | 元件展示頁的完整性測試擋下漏寫的variant | 無             | `completeness.test.tsx`                                                            | 通過                                 |
| component-gallery      | 新增原語卻沒放進展示頁時測試失敗        | 無             | `completeness.test.tsx`                                                            | 通過                                 |
| component-gallery      | 原語的測試檔不算原語                    | 無             | `completeness.test.tsx`                                                            | 通過                                 |
| component-gallery      | 展示頁不顯示測試示意                    | 無             | `completeness.test.tsx`                                                            | 通過                                 |
| component-gallery      | Content Tabs 區塊展示連結型與按鈕型     | 無             | `completeness.test.tsx`                                                            | 通過                                 |
| component-gallery      | Empty 區塊有表格儲存格樣本              | 無             | `dev-gallery-page.test.tsx`                                                        | 通過                                 |
| component-gallery      | Chip 與 Progress 區塊                   | 無             | `dev-gallery-page.test.tsx`                                                        | 通過                                 |
| component-gallery      | Breadcrumb 區塊                         | 無             | `navigation-sections.test.tsx`                                                     | 通過                                 |
| component-gallery      | Content Tabs 區塊展示方向鍵巡覽         | 無             | `completeness.test.tsx`                                                            | 通過                                 |
| component-gallery      | Dialog 區塊展示每個尺寸與有線的按鈕列   | 無             | `completeness.test.tsx`                                                            | 通過                                 |
| component-gallery      | Empty 區塊有整頁樣本                    | 無             | `completeness.test.tsx`、`dev-gallery-page.test.tsx`                               | 通過                                 |
| component-gallery      | Status Pill 區塊展示每一種色調          | 無             | `dev-gallery-page.test.tsx`                                                        | 通過                                 |

### 規格頁驗收標準覆蓋

| 原規格頁 | 驗收標準                                  | 去處                    | 本次驗到哪裡、證據與移交來源                                                                                                                |
| :------- | :---------------------------------------- | :---------------------- | :------------------------------------------------------------------------------------------------------------------------------------------ |
| 04-01    | S22 檢視狀態帶進工作區                    | 已驗證                  | `annotation-list-search.spec.ts`；瀏覽器實測。#773、#1279 移交的一半                                                                        |
| 04-01    | S33 窄螢幕不撐高                          | 已驗證                  | `annotation-list-layout.spec.ts`；瀏覽器實測。#773 移交的一半                                                                               |
| 04-01    | S35 標記員看不到標準答案                  | 已驗證                  | `test_annotation_item_isolation.py`；API 實測                                                                                               |
| 04-01    | S36 標記員只看得到自己的                  | 已驗證                  | `test_annotation_items.py`；API 實測                                                                                                        |
| 04-01    | S57 標記員清單的六個欄位                  | 已驗證                  | `annotation-table.test.tsx`；瀏覽器實測                                                                                                     |
| 04-01    | S58 標記員清單沒有標記者欄                | 已驗證                  | `annotation-table.test.tsx`                                                                                                                 |
| 04-01    | S61 點資料列進工作區                      | 已驗證                  | `annotation-list.spec.ts`                                                                                                                   |
| 04-01    | S62 點編輯進工作區                        | 已驗證                  | `annotation-list.spec.ts`                                                                                                                   |
| 04-01    | S63 試標只顯示指定回合                    | 已驗證                  | `test_annotation_items.py`                                                                                                                  |
| 04-01    | S64 正式標記是扣掉試標的剩餘              | 已驗證                  | `test_annotation_items.py`                                                                                                                  |
| 04-01    | S65 完成狀態篩選的選項                    | 已驗證                  | `annotation-toolbar.test.tsx`                                                                                                               |
| 04-01    | S66 篩選即時反映                          | 已驗證                  | `annotation-list-search.spec.ts`；瀏覽器實測                                                                                                |
| 04-01    | S67 清除篩選還原完整列表                  | 已驗證                  | `annotation-list-search.spec.ts`；瀏覽器實測                                                                                                |
| 04-01    | S68 搜尋比對輸入欄位                      | 已驗證                  | `test_annotation_item_search.py`；API 實測                                                                                                  |
| 04-01    | S69 搜尋不比對輸出欄位                    | 已驗證                  | `test_annotation_item_search.py`；API 實測                                                                                                  |
| 04-01    | S70 搜尋不比對背景欄位                    | 已驗證                  | `test_annotation_item_search.py`；API 實測                                                                                                  |
| 04-01    | S71 用發言者名稱搜得到                    | 已驗證                  | `test_annotation_item_search.py`                                                                                                            |
| 04-01    | S72 篩選後分頁回第一頁                    | 已驗證                  | `annotation-list-search.spec.ts`                                                                                                            |
| 04-01    | S73 搜尋後分頁回第一頁                    | 已驗證                  | `annotation-list-search.spec.ts`                                                                                                            |
| 04-01    | S74 結果為空時可隱藏分頁                  | 已驗證                  | `annotation-list-search.spec.ts`；瀏覽器實測                                                                                                |
| 04-01    | S75 摘要是單一欄位                        | 已驗證                  | `test_annotation_item_summaries.py`                                                                                                         |
| 04-01    | S76 指定輸出欄位當清單標題視同沒指定      | 已驗證                  | `test_annotation_item_summaries.py`                                                                                                         |
| 04-01    | S77 指定欄位是空的就補位                  | 已驗證                  | `test_annotation_item_summaries.py`                                                                                                         |
| 04-01    | S78 都產不出文字就退回 id                 | 已驗證                  | `test_annotation_item_summaries.py`                                                                                                         |
| 04-01    | S79 連 id 都沒有就顯示列號                | 已驗證                  | `test_annotation_item_summaries.py`                                                                                                         |
| 04-01    | S80 物件陣列顯示筆數                      | 已驗證                  | `test_annotation_item_summaries.py`                                                                                                         |
| 04-01    | S81 純物件顯示欄位數                      | 已驗證                  | `test_annotation_item_summaries.py`                                                                                                         |
| 04-01    | S82 對話串取第一則文字                    | 已驗證                  | `test_annotation_item_summaries.py`                                                                                                         |
| 04-01    | S83 有發言者就加前綴                      | 已驗證                  | `test_annotation_item_summaries.py`                                                                                                         |
| 04-01    | S84 沒設發言者就不加前綴                  | 已驗證                  | `test_annotation_item_summaries.py`                                                                                                         |
| 04-01    | S85 沒設對話串欄位不硬取 text             | 已驗證                  | `test_annotation_item_summaries.py`                                                                                                         |
| 04-01    | S86 摘要標籤只在工作區顯示                | 已驗證                  | `test_annotation_item_summaries.py`                                                                                                         |
| 04-01    | S87 摘要不出現佔位字串                    | 已驗證                  | `test_annotation_item_search.py`                                                                                                            |
| 04-01    | S88 長文本預設截斷                        | 已驗證                  | `annotation-list-layout.spec.ts`；瀏覽器實測                                                                                                |
| 04-01    | S89 展開全文不觸發導頁                    | 已驗證                  | `annotation-list-layout.spec.ts`；瀏覽器實測                                                                                                |
| 04-01    | S90 短文本沒有展開按鈕                    | 已驗證                  | `annotation-list-layout.spec.ts`；瀏覽器實測                                                                                                |
| 04-01    | S91 標記員看不到累計耗時                  | 已驗證                  | `test_annotation_item_activity.py`                                                                                                          |
| 04-01    | S92 處理狀況由歷程推導                    | 已驗證                  | `test_annotation_item_activity.py`；瀏覽器實測                                                                                              |
| 04-01    | S93 同時戳取最後寫入                      | 已驗證                  | `test_annotation_item_activity.py`                                                                                                          |
| 04-01    | S94 沒有事件就空狀態                      | 已驗證                  | `last-activity.test.tsx`；瀏覽器實測                                                                                                        |
| 04-01    | S95 最後動作是中文標籤                    | 已驗證                  | `last-activity.test.tsx`；瀏覽器實測                                                                                                        |
| 04-01    | S100 表格不加區塊標題                     | 已驗證                  | `annotation-table.test.tsx`                                                                                                                 |
| 04-01    | S101 行動版列高緊湊                       | 已驗證                  | `annotation-list-layout.spec.ts`；瀏覽器實測。#773 移交，整條                                                                               |
| 04-01    | S102 語言切換重新套用文字                 | 已驗證                  | `annotation-list-view.test.tsx`；瀏覽器實測                                                                                                 |
| 04-01    | S103 用樣本 ID 搜尋                       | 已驗證                  | `test_annotation_item_search.py`；API 實測                                                                                                  |
| 04-01    | S104 用完成時間搜尋                       | 已驗證                  | `test_annotation_item_search.py`；API 實測                                                                                                  |
| 04-01    | S105 試標未揭露時只看得到自己的事件       | 已驗證                  | `test_annotation_item_activity.py`                                                                                                          |
| 04-01    | S106 看不到別的標記員的事件               | 已驗證                  | `test_annotation_item_activity.py`；API 實測                                                                                                |
| 04-01    | S107 揭露後與正式標記也只看得到自己的動作 | 已驗證                  | `test_annotation_item_activity.py`                                                                                                          |
| 04-01    | S108 退場的舊動作原樣顯示                 | 已驗證                  | `history-action-pill.test.tsx`                                                                                                              |
| 04-01    | S109 退場但有標籤的兩個仍顯示中文         | 部分驗證 → #776         | `history-action-pill.test.tsx`。剩下：審核員在清單上看到「審核退回」                                                                        |
| 04-01    | S110 無法裁決的文案同源                   | 部分驗證 → #776         | `history-actions.test.ts`。剩下：審核員在清單上看到這個字                                                                                   |
| 04-01    | S111 只存過草稿                           | 已驗證                  | `test_annotation_item_activity.py`；瀏覽器實測                                                                                              |
| 04-01    | S112 還沒被動過的那一列                   | 已驗證                  | `test_annotation_item_activity.py`；瀏覽器實測                                                                                              |
| 04-01    | S114 前綴與標籤不靠猜                     | 已驗證                  | `test_annotation_item_summaries.py`                                                                                                         |
| 04-01    | S115 摘要與搜尋同一份規則                 | 已驗證                  | `test_annotation_item_search.py`                                                                                                            |
| 04-01    | S194 受保護的 id 不出現在摘要             | 已驗證                  | `test_annotation_item_summaries.py`                                                                                                         |
| 04-01    | S195 哪一個角色都看不出測試集             | 已驗證                  | `test_annotation_list_isolation.py`。#773 移交的一半；三種人的搜尋與新欄位                                                                  |
| 04-01    | S223 搜尋照畫面上的字、不分大小寫         | 已驗證                  | `test_annotation_item_search.py`；API 實測                                                                                                  |
| 04-01    | S224 搜尋字串最多 200 個字                | 已驗證                  | `annotation-list-search.spec.ts`                                                                                                            |
| 03-02    | S271 自動標題有發言者前綴                 | 已驗證                  | `list-title-dialogue.test.tsx`；和清單的摘要跑同一份案例檔                                                                                  |
| 03-02    | S254 標記員與審核員拿不到受保護的資料     | 部分驗證 → #1228、#1258 | `test_annotation_item_isolation.py`；API 實測。#1200、#778 移交：這次驗清單的標題與摘要。剩下：審核員的項目內容（#1228）、標記結果（#1258） |

### Decision Table

任務有 41 筆，兩個輸入欄位，另有背景、沒有用途、輸出、個資、標準答案與切分六種欄位，每一種的名稱與值都是認得出來的記號。兩位標記員與兼任標記員的負責人各分到 26 到 27 筆。兩種資料庫各 1,054 項比對，全部符合。

| 系統角色 | 任務成員身分       | 動作       | 資料狀態／輸入                                                                           | 預期                                              | 實際                                       |
| :------- | :----------------- | :--------- | :--------------------------------------------------------------------------------------- | :------------------------------------------------ | :----------------------------------------- |
| 一般     | 標記員             | 讀清單     | 自己的                                                                                   | `200`，恰好七個欄位，筆數只算自己的               | 相同                                       |
| 一般     | 標記員             | 搜尋       | 摘要、第二個輸入欄位、編號（大小寫都行）、狀態的字、完成時間；`%`、`_`、`'`、反斜線      | 只找到真的有的；不同語言的狀態字找不到            | 相同                                       |
| 一般     | 標記員             | 搜尋       | 個資、答案、切分、輸出、沒有用途、背景的值與欄位名稱；作答的理由與標籤；檔名；別人的姓名 | 和不存在的詞相同                                  | 本文與每一個標頭都相同，兩種語言、四種狀態 |
| 一般     | 標記員             | 搜尋       | 被拿走的那一筆的字與編號                                                                 | 和不存在的詞相同                                  | 相同；總數少 1                             |
| 一般     | 標記員             | 篩選、翻頁 | 已送出、已儲存、待處理；每頁 7 筆翻完                                                    | 筆數正確；順序和沒有搜尋時相同                    | 相同                                       |
| 一般     | 另一位標記員       | 搜尋       | 同一組不能搜尋的詞                                                                       | 同上，只算他自己的                                | 相同                                       |
| 一般     | 專案負責人兼標記員 | 讀、搜尋   | 同一組                                                                                   | 和標記員一樣，不放寬                              | 相同                                       |
| 一般     | 審核員             | 讀、搜尋   | 審核員的清單；標記員的清單                                                               | 空的一頁；`404`                                   | 相同                                       |
| 一般     | 沒有角色           | 讀         | 正常與不合法的參數                                                                       | 都是 `404`                                        | 相同                                       |
| 一般     | 剛失去標記員角色   | 讀、搜尋   | —                                                                                        | `404`，和沒有角色的人逐字相同                     | 相同                                       |
| 未登入   | —                  | 搜尋       | —                                                                                        | `401`                                             | 相同                                       |
| 一般     | 標記員             | 搜尋       | 200 個字、前後加空白、200 個表情符號；201 個字；沒帶或不認得的時區；只有空白             | `200`；`422`，不帶送來的值；`422`；和沒有搜尋相同 | 相同                                       |
| 一般     | 標記員             | 讀         | `status=draft`、`limit=0`、`limit=101`、`offset=-1`、不認得的階段                        | `422`                                             | 相同                                       |
| 一般     | 標記員             | 讀         | 請求帶別人的識別碼                                                                       | 和沒有帶時相同                                    | 相同                                       |

伺服器的紀錄檔裡找不到任何一個記號，也沒有搜尋的字。

### 舊的任務與新的任務

- **新的**：發布之後立刻搜得到，41 筆各一份搜尋的字
- **舊的**：把那些字刪掉，像升版前發布的任務。搜尋是 `500 INTERNAL_ERROR`，不說少了什麼；不搜尋的清單照常，編號改顯示列號。紀錄檔寫出設定版本、缺幾筆與要跑的指令。跑 `python -m app.scripts.fill_search_texts` 印出一行「41 筆」，再跑一次什麼都沒做；之後搜尋與清單的回應和發布之後逐字相同。兩種資料庫相同

### 瀏覽器實測

- **注音**：以瀏覽器的輸入法事件打「ㄊ、ㄊㄞ、ㄊㄞˊ、台、台ㄅ、台北」，每個停 0.45 秒：網址與清單都沒有變，沒有送出請求；選定後只問一次，29 筆
- **手機鍵盤的英文**：`apple` 一直算還沒選定，停下後照樣搜尋。接著打一個空白、停一下、再打 `pie 1`：框裡是 `apple pie 1`，焦點一直在
- **條件與網址**：狀態與搜尋一起算；重新整理、把網址貼到新的分頁，都還原。兩顆「清除篩選」都回到全部 51 筆，焦點在表格。按上一頁直接回到挑任務的畫面，打字沒有堆紀錄
- **鍵盤**：順序是快速繼續、狀態、搜尋框、表格、每一列的「編輯」；沒有條件時停不到「清除篩選」。「展開全文」按 `Enter` 展開，網址不變，焦點留在變成「收合」的那一顆
- **朗讀**：「找到 29 筆」「找不到符合條件的資料。」；焦點留在搜尋框
- **語言**：換成英文，表頭、狀態與句子都換；搜尋「已送出」中文有 3 筆，英文 0 筆，搜尋的字留著
- **最後動作**：在工作區真的儲存 → 「已儲存」「已存草稿 14:36」，沒有完成時間；送出 → 「已送出」與完成時間 14:36；一分鐘後改了再送 → 完成時間仍是 14:36，最後動作 14:37
- **長的摘要**：最多三行加「展開全文」；1,400 個字的只送 1,000 個加「…」；短的沒有按鈕
- **寬度與外觀**：375、390、768、1024、1440，兩種語言、淺色與深色：整頁沒有左右捲動；列高只有 76 與 120 兩種（有沒有「展開全文」）；摘要的內容最窄 208px
- 沒有 JavaScript 錯誤，也沒有失敗的請求

**發布等五分鐘**：以這一版的 `nginx.conf` 起一個真的入口，後面的服務每一題都等 90 秒：發布是 90.0 秒後的 `201`，清單在 60.1 秒是 `504`。

### 畫面對照

原型是 `annotation/annotation-list`，`?task_id=T014`。數字是像素，左、上、右、下。

| 區塊     | 視窗寬度  | 畫面狀態         | 預期                                             | 實際（原型／前端）                                               | 結果                               |
| :------- | :-------- | :--------------- | :----------------------------------------------- | :--------------------------------------------------------------- | :--------------------------------- |
| 篩選列   | 1440      | 沒有條件         | 狀態、空的位置、搜尋框，一列靠左                 | 狀態 264–444 兩邊相同；搜尋框 557–837／567–847；沒有「清除篩選」 | 相符；W4                           |
| 篩選列   | 1440      | 選了已送出       | 「清除篩選」出現在中間，搜尋框不動               | 452–549／452–559；搜尋框仍是 567                                 | 已核可例外 W1（維護者 2026-12-24） |
| 篩選列   | 768       | 沒有條件         | 搜尋框換到下一列                                 | 兩邊都是 264–544，在狀態下面                                     | 相符                               |
| 篩選列   | 390、375  | 沒有條件、有條件 | 上下排、佔滿寬度；有條件時「清除篩選」在中間靠左 | 390：16–374 兩邊相同；「清除篩選」16–123                         | 相符                               |
| 表格     | 1440      | 已載入           | 六欄，不必左右捲；摘要最寬                       | 摘要 418／398；處理狀況 190／176                                 | 相符                               |
| 表格     | 1024、768 | 已載入           | 摘要至少 200，表格在框內捲                       | 87／248（內容 208）                                              | 已核可例外 W2（維護者 2026-12-24） |
| 表格     | 390、375  | 已載入           | 整頁不左右滑；摘要 200 到 240、三行              | 200／248（內容 208）；整頁多出的寬度 0                           | 相符                               |
| 摘要     | 1440、375 | 長的             | 三行加「…」與「展開全文」                        | 相符                                                             | 相符                               |
| 處理狀況 | 1440      | 有動作           | 徽章在上、時間在下                               | 樣式腳本                                                         | 相符；E1、E2                       |
| 處理狀況 | 1440      | 沒有動作         | 整格空白，列高相同                               | 兩行 `-`／空白；76                                               | 已核可例外 W3（維護者 2026-12-24） |
| 換條件   | 1440      | 讀取中           | 舊的列還在，篩選列不動                           | `annotation-list-search.spec.ts`                                 | 相符                               |
| 篩不到   | 1440      | empty            | 一句與「清除篩選」，沒有分頁列                   | 相符                                                             | 相符                               |

`node scripts/compare-prototype-impl.mjs openspec/changes/annotator-list-view/style-map.json --frontend http://localhost:5438`：

```text
compare-prototype-impl: openspec/changes/annotator-list-view/style-map.json, design/prototype -> http://localhost:5438
EXCEPTION W4 清單 1440 › 狀態篩選 [light, dark] padding: 9px 32px 9px 12px -> 0px 32px 0px 12px
EXCEPTION W4 清單 1440 › 搜尋框 [light, dark] padding: 9px 12px 9px 36px -> 0px 12px 0px 36px
EXCEPTION E1 清單 1440 › 最後活動時間 [light] color: no difference
EXCEPTION E1 清單 1440 › 最後活動時間 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E2 清單 1440 › 最後活動時間 [light, dark] font-family: no difference
EXCEPTION W4 清單 375 › 狀態篩選（手機） [light, dark] padding: 9px 32px 9px 12px -> 0px 32px 0px 12px
EXCEPTION W4 清單 375 › 搜尋框（手機） [light, dark] padding: 9px 12px 9px 36px -> 0px 12px 0px 36px
EXCEPTION E1 清單 375 › 最後活動時間（手機） [light] color: no difference
EXCEPTION E1 清單 375 › 最後活動時間（手機） [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E2 清單 375 › 最後活動時間（手機） [light, dark] font-family: no difference
refused, not on this machine: https://fonts.googleapis.com
not compared: text content, DATA (colours that come with the task), EXCEPTION (rows of ui-design.md)
TOTAL: 11 element(s), 0 difference(s), 0 data colour(s), 10 exception(s), 0 error(s)
exit 0
```

### 待維護者確認

| 出處與編號   | 區塊                 | 與原型的差異                                            | 量測值（原型／前端）                                 |
| :----------- | :------------------- | :------------------------------------------------------ | :--------------------------------------------------- |
| ui-design W1 | 篩選列的「清除篩選」 | 主色的字與框；原型是灰的                                | 前端字 `rgb(79 70 229)`、框 `rgb(199 210 254)`、白底 |
| ui-design W2 | 摘要的寬度           | 所有寬度都至少 200px，所以 768 與 1024 要在表格裡左右捲 | 欄寬 87／248                                         |
| ui-design W3 | 沒有動作的處理狀況   | 空白；原型寫兩個 `-`                                    | 不適用                                               |
| ui-design W4 | 狀態篩選、搜尋框     | 上下內距不同，看起來相同                                | 9px／0px                                             |

待確認單是 #1461；維護者 2026-12-24 全部接受，見[裁定](https://github.com/label-suite/label-suite/issues/1461#issuecomment-8024971022)。

補寫的字（規格與原型都沒有），都只給讀螢幕：

- 標記清單搜尋與篩選／`Annotation list search and filters`（中文是原型的）
- 依完成狀態篩選／`Filter by status`
- 搜尋 ID、完成狀態、完成時間與資料內容／`Search by ID, status, completion time or content`
- 展開全文：{id}、收合：{id}／`Show full text: {id}`、`Collapse: {id}`
- 找到 {n} 筆／`{n} items found`

另有七個動作的英文名稱，標記員看得到的是 `Draft saved` 與 `Submitted`。主 session 依授權決定的規則在 `clarification.md` 的 Q1 到 Q16，維護者可覆核。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                                                              | 結果 |
| :----------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | 哪些欄位當摘要、可以搜尋，只看任務設定的用途；換成項目對的兩個輸入欄位照樣走得通。數字、清單、物件與對話串各有測試，不看輸出類型                                                                                                                      | 通過 |
| 6 測試集答案不外露 | 上面 33 個不能搜尋的詞，三個人、兩種語言、四種狀態，回應和不存在的詞逐字相同；五種人、四種作用角色、兩個端點的回應與標頭找不到記號；備妥的字與紀錄檔也沒有。只差測試集的兩個任務，三種人的回應逐字相同，不排序（`test_annotation_list_isolation.py`） | 通過 |
| 9 輸入             | 萬用字元、引號、反斜線與 NUL 都照字面，沒有 `500`                                                                                                                                                                                                     | 通過 |

### 刻意打破規則

一次一條，看負責的測試變紅，再放回去；做完工作區乾淨。

| #   | 改壞什麼                 | 紅了幾則 | 其中一則                                                                                  |
| :-- | :----------------------- | -------: | :---------------------------------------------------------------------------------------- |
| B1  | 少一筆字時照樣回少幾筆   |        1 | `test_a_text_that_is_not_there_is_a_fault_and_not_a_shorter_list`                         |
| B2  | 用途是輸出的欄位也備妥   |       16 | `test_nothing_hidden_is_prepared_or_passed_on`                                            |
| B3  | 時間不看裝置的時區       |        2 | `test_the_old_names_a_browser_reports_are_known`                                          |
| B4  | 欄位之間沒有分隔         |        7 | `test_a_blank_first_turn_does_not_hide_the_others`                                        |
| B5  | 完成狀態兩種語言都算     |        2 | `test_both_databases_find_the_same`                                                       |
| F1  | 選字途中也搜尋           |       16 | `選字超過停頓的時間也不套用: neither the open letters nor the pause that ran before them` |
| F2  | 換狀態時不回第 1 頁      |        1 | `applies a status at once, from the first page, and keeps the page size`                  |
| F3  | 清除篩選留著還沒套用的字 |        3 | `換條件後展開的列: one that is still there stays open, one that left comes back closed`   |
| F4  | 超過 200 個字的網址照送  |        2 | `q: longer than 200 characters after the blanks are taken off counts as none`             |

### 數字

這次沒有重量，取自 `system-design.md` §花多少 與 issue #1338：以完成的程式與正式映像檔（1 GB、2 顆 CPU），200,000 筆、400 MB，量兩次。

| 項目                     | SQLite        | PostgreSQL   | 上限        |
| :----------------------- | :------------ | :----------- | :---------- |
| 搜尋，全部符合，最慢     | 3.1 秒        | 3.3 秒       | 10 秒；5 秒 |
| 搜尋，一筆或沒有，最慢   | 3.1 秒        | 1.8 秒       | 同上        |
| 一頁 100 筆，每筆 1 MB   | 0.8 秒        | 3.0 秒       | 同上        |
| 整個發布請求             | 59 到 118 秒  | 64 到 106 秒 | 240 秒      |
| 補齊 800 MB              | 103 到 116 秒 | 同一次量測   | 沒有定      |
| 備妥期間別人讀清單，最慢 | 0.7 秒        | 0.7 秒       | —           |

發布鎖住任務超過 40 秒是原本就有的，主 session 2026-12-24 裁定接受：搜尋的字最多讓它多 5 秒。

### DoD

| 項目                       | 結果                                                                                                                                                                           |
| :------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 情境、規格頁的列、畫面對照 | 通過                                                                                                                                                                           |
| 本單的 10 個整合測試檔     | SQLite、PostgreSQL 各 106 passed                                                                                                                                               |
| CI（`b5673e5ef`）          | 還在跑。`compose`、契約、`backend-redis`、`scenario-coverage` 通過；`frontend` 失敗：9,232 passed，1 則逾時，見[觀察](#觀察)。之後三個提交還沒推上去，最後的版本要全綠才能合併 |
| Alembic 升、降、再升       | `test_item_search_text_migration.py`，兩種資料庫                                                                                                                               |
| 樣式腳本                   | 結束碼 0                                                                                                                                                                       |
| 受影響文件同步             | 通過，升版說明已補（`66f36d904`、`b2ba7029a`）                                                                                                                                 |

### 帳本與進度欄

`scenario-ledger.json` 已由 `2dd308dcc` 改好，和這份報告相符：結清 17 條；04-01-S109、S110 是 `partial` #776；03-02-S254 是 `partial` #1228。

| 頁    | 本單增加                                                                                                                                                                                                                                          |
| :---- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 04-01 | 標記員的清單：摘要、最後動作、狀態篩選與搜尋。完整 58 條：S22、S33、S35、S36、S57、S58、S61～S95、S100～S108、S111、S112、S114、S115、S194、S195、S223、S224。部分 2 條：S109、S110 待 #776。拿掉 S22、S33、S195、S101 與「標記員的清單」待 #1338 |
| 03-02 | S271 完整；S254 清單的標題與摘要已驗，剩下 #1228、#1258                                                                                                                                                                                           |

### 移交

2026-12-24 查過都還開著。

| 接手  | 要做的                                                                                                                                                                                                                            |
| :---- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #776  | S109、S110 審核員那一半。**它的本文還沒有這兩條，歸檔時由 `ops` 補**；`AnnotationToolbar`、`SummaryCell`、`HistoryActionPill`、`LastActivity` 直接用；`SearchTextRepository` 換「哪些是我的」條件；`SummaryCell` 的最小寬度可以改 |
| #1228 | 03-02-S254 審核員的項目內容；`common` 的「無法裁決」那一組字加上另外兩個                                                                                                                                                          |
| #1258 | 03-02-S254 的標記結果；`nginx.conf` 的發布只有一段，300 秒要留著                                                                                                                                                                  |
| #1351 | 操作紀錄用 `history-actions.ts` 與 `HistoryActionPill`                                                                                                                                                                            |
| #1339 | 回饋放在篩選列的上面                                                                                                                                                                                                              |
| #771  | 清單的「平均速度」仍是未知                                                                                                                                                                                                        |

### 人工驗收步驟（留作紀錄）

1. **啟動**：不設 `DATABASE_URL`，用 SQLite。`cd backend && uv run alembic upgrade head && uv run python -m app.scripts.fill_search_texts`，再 `CORS_ALLOWED_ORIGINS=http://localhost:5438 uv run uvicorn app.main:create_app --factory --host localhost --port 8438`。另一個終端機：`cd frontend && VITE_API_BASE_URL=http://localhost:8438 pnpm exec vite --host localhost --port 5438 --strictPort`
2. **帳號**：系統管理員在 `/admin/user-management` 建立專案負責人甲、標記員乙與丙、審核員丁，密碼從設定密碼的連結自己設
3. **準備**：甲建立任務，匯入 30 筆以上的中文，一個欄位用途是輸入、一個是輸出，其中一筆很長；加入乙、丙、丁，發布試標
4. **看清單**：乙從「標記作業」點那個任務。六欄；很長的那一筆三行加「展開全文」，按了只有那一列變高；沒做過的「處理狀況」是空白
5. **搜尋**：用注音打資料裡的詞。選字時清單不動；選定後約半秒，筆數跟著變，焦點還在框裡
6. **篩選**：選「已儲存」 → 「找不到符合條件的資料。」；按「清除篩選」回到全部
7. **最後動作**：進一筆存草稿，回清單 → 「已儲存」「已存草稿」與時間，沒有完成時間；再送出 → 「已送出」與完成時間
8. **網址**：帶著搜尋與篩選重新整理 → 條件都在；按上一頁 → 回到挑任務的畫面
9. **失敗路徑**：搜尋輸出欄位的字、輸出欄位的名稱、丙才有的那一筆的字 → 都是找不到，和亂打的字一樣。以丁打開乙的網址 → 「找不到這個任務」
10. **收尾**：停掉兩個程式，刪掉 `backend/` 裡的 SQLite 檔

### 缺陷

1. **[Medium] 升版說明沒有寫**（已修）
   - 對應：`tasks.md` 7.2；`clarification.md` R3「升版說明照寫」
   - 當時：`CHANGELOG.md` 與 `local-development.mdx` 都沒有提到 `fill_search_texts`，自己升版的人漏跑時不知道怎麼辦
   - 負責角色：`technical-writer`
   - 重驗：通過（`66f36d904`、`b2ba7029a`）。逐句和程式、編排檔與演練的輸出對過：
     - 指令：`migrate` 容器先遷移再補齊，後端等它完成；單獨跑、在執行中的後端裡跑、沒有容器時自己跑，三種都對。`run` 不會重建映像，演練也遇到了
     - 紀錄：每一份印 `searchTexts=… items=…`，沒有缺就不印；忘了補齊時後端那一行的格式與結尾的指令，和程式相同
     - 時間：說明寫每 400 MB 一到兩分鐘；量測是 800 MB 用 103 到 116 秒，忙碌的機器 400 MB 用 118 到 178 秒，後者略超過
     - 忘了補齊：演練是清單 `200`、搜尋 `500`；服務開著時補，之後搜得到。中途砍掉再跑，只補剩下的 199,500 筆
   - 演練在 Lite 層做，正式層的指令只核對編排檔

### 觀察

- **CI 的 `frontend`**：`build/eslint-config.test.ts` 的一則在慢的機器上超過 30 秒，其他 9,232 則通過。主 session 說別的分支以前也紅過，另外開單修，和本單無關
- **「待處理」徽章**淺色時對比是 4.38，略低於 4.5。顏色和原型相同，不是本單新增的
- 少了備妥的字時，編號整頁換成列號，補齊後就回來。契約有寫，升版說明沒有提
- 升版說明的表把帶 `excType=` 的一行都說成某一份資料讀不出來；資料庫連不上時也會印 `the database failed, excType=…`，那時結束碼是 1、後端不會啟動

### 沒有查到的

- 真的注音輸入法、真的手機與它的鍵盤：以瀏覽器的輸入法事件代替
- 真的讀螢幕軟體、Safari 與 Firefox
- 大量資料沒有重量；從上一版升版由 CI 的 `compose` 與開發者的演練驗，這裡是刪掉備妥的字來代替
- 改派沒有畫面，由測試工具寫進資料庫；審核之後的樣子也是，審核還沒做

### 待處理

無。
