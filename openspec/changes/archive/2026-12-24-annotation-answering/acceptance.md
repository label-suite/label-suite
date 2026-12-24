## 驗收：annotation-answering

結論：**通過**（15 筆畫面差異已由維護者於 2026-12-24 接受，見[該節](#待維護者確認)）。有一個 Low 的缺陷還開著，不擋合併，見[缺陷](#缺陷)

194 個情境都有證據。規格頁的 75 條有 62 條完整、13 條一部分。頁面清楚說了作答還沒有儲存，作答時也沒有送出任何東西。

驗收的提交是 `5a0318000`，程式的最後一次修改是 `a7ba43774`。各項是在哪個版本驗的：

- **`48daff6eb`**：平台那一半的 API 實測與規則破壞；畫面那一半逐則讀測試與規則破壞。之後後端的程式沒有再改
- **`5a0318000`**：全部的瀏覽器實測、樣式腳本
- **`a2731b5bc`**：CI [51432621685](https://github.com/label-suite/label-suite/actions/runs/51432621685)，35 個 job 全部成功。之後只有三則後端測試、一份案例檔與 spec 的一句話，合併前由主 session 確認最後版本的 CI

證據有五種：

- **自動測試**：每一條的主責測試逐則讀過斷言
- **規則破壞**：一次改壞一條規則，看測試變紅，再放回去
- **API 實測**：自己的服務，SQLite 與 PostgreSQL 各一次，每個人以 Email 與密碼登入
- **瀏覽器實測**：自己的前後端（SQLite，`localhost:5279` 與 `8279`），Chromium；圈選另外用 WebKit
- **CI**

### Scenario 結果

「一部分」是剩下的由別張單驗，見下一節。「瀏覽器實測」是測試之外，另外在真的瀏覽器操作過。平台那一半的 `PF` 是 `backend/tests/integration/task/test_workspace_prefill`，「規則破壞 N」見[平台的規則](#平台的規則)。

| 規格                        | Scenario                                                                   | 規格頁驗收標準      | 證據                                                                                                                              | 結果           |
| :-------------------------- | :------------------------------------------------------------------------- | :------------------ | :-------------------------------------------------------------------------------------------------------------------------------- | :------------- |
| annotation-answer-controls  | 區塊依設定順序排                                                           | 04-02-S71           | `annotation-card.test.tsx`；瀏覽器實測                                                                                            | 通過           |
| annotation-answer-controls  | 區塊互不干擾                                                               | 04-02-S72           | `annotation-card.test.tsx`；瀏覽器實測                                                                                            | 通過           |
| annotation-answer-controls  | 多一種輸出類型不必改程式                                                   | 無                  | `annotation-card.test.tsx`                                                                                                        | 通過           |
| annotation-answer-controls  | 四個區塊標題是中文                                                         | 04-02-S37           | `annotation-card.test.tsx`；瀏覽器實測                                                                                            | 通過           |
| annotation-answer-controls  | 沒有位置的一端不算用到                                                     | 無                  | `relation-answering.test.tsx`                                                                                                     | 通過           |
| annotation-answer-controls  | 再圈一次時選定的類型不變                                                   | 無                  | `relation-answering.test.tsx`；瀏覽器實測                                                                                         | 通過           |
| annotation-answer-controls  | 單選是互斥的                                                               | 04-02-S81           | `single-choice-control.test.tsx`；瀏覽器實測                                                                                      | 通過           |
| annotation-answer-controls  | 多選的已選標籤只顯示節點名                                                 | 04-02-S82           | `taxonomy-selector.test.tsx`；瀏覽器實測                                                                                          | 通過           |
| annotation-answer-controls  | 選擇器完整遮蓋後方                                                         | 04-02-S83           | `annotation-answering-controls.spec.ts`                                                                                           | 通過           |
| annotation-answer-controls  | 四種關閉途徑                                                               | 04-02-S84           | `annotation-answering-controls.spec.ts`                                                                                           | 通過           |
| annotation-answer-controls  | 超過選取上限                                                               | 04-02-S85           | `taxonomy-selector.test.tsx`；瀏覽器實測                                                                                          | 通過           |
| annotation-answer-controls  | 評分三者同步                                                               | 04-02-S86           | `annotation-answering-controls.spec.ts`                                                                                           | 通過           |
| annotation-answer-controls  | 手動鍵入非級距小數要接受                                                   | 04-02-S87           | `score-control.test.tsx`；瀏覽器實測                                                                                              | 通過           |
| annotation-answer-controls  | 手動鍵入超出範圍會校正                                                     | 04-02-S88           | `score-control.test.tsx`；瀏覽器實測                                                                                              | 通過           |
| annotation-answer-controls  | 評分標籤不用佔位符號                                                       | 04-02-S90           | `score-control.test.tsx`；瀏覽器實測                                                                                              | 通過           |
| annotation-answer-controls  | 勾了無法判定才顯示未評分                                                   | 04-02-S91           | `score-control.test.tsx`；瀏覽器實測                                                                                              | 通過           |
| annotation-answer-controls  | 中點不算作答                                                               | 04-02-S92           | `score-control.test.tsx`                                                                                                          | 通過（一部分） |
| annotation-answer-controls  | 親自輸入中點也算作答                                                       | 04-02-S316          | `score-control.test.tsx`                                                                                                          | 通過           |
| annotation-answer-controls  | 多維度各自獨立                                                             | 04-02-S93           | `score-control.test.tsx`；瀏覽器實測                                                                                              | 通過           |
| annotation-answer-controls  | 多維度不只靠顏色區分                                                       | 04-02-S94           | `score-control.test.tsx`                                                                                                          | 通過           |
| annotation-answer-controls  | 序列標註記字元位置                                                         | 04-02-S95           | `annotation-answering-spans.spec.ts`；瀏覽器實測                                                                                  | 通過           |
| annotation-answer-controls  | 範圍相交被拒                                                               | 04-02-S96           | `sequence-control.test.tsx`；瀏覽器實測                                                                                           | 通過           |
| annotation-answer-controls  | 相鄰不相交可以                                                             | 04-02-S97           | `sequence-control.test.tsx`；瀏覽器實測                                                                                           | 通過           |
| annotation-answer-controls  | 畫面沒有預先切格的版面                                                     | 04-02-S98           | `sequence-control.test.tsx`                                                                                                       | 通過           |
| annotation-answer-controls  | 位置把組合的表情符號照組成的部分計算                                       | 04-02-S373          | `annotation-answering-spans.spec.ts`；瀏覽器實測                                                                                  | 通過           |
| annotation-answer-controls  | 配對任務可以在第二段標序列範圍                                             | 04-02-S290          | `annotation-answering-spans.spec.ts`；瀏覽器實測                                                                                  | 通過           |
| annotation-answer-controls  | 配對任務兩段同起訖不算相交                                                 | 04-02-S292          | `sequence-control.test.tsx`；瀏覽器實測                                                                                           | 通過           |
| annotation-answer-controls  | 配對任務的兩段上下排、各帶小標                                             | 04-02-S306          | `sequence-control.test.tsx`；瀏覽器實測                                                                                           | 通過           |
| annotation-answer-controls  | 配對任務跨塊拖曳不建立範圍                                                 | 04-02-S307          | `annotation-answering-spans.spec.ts`；瀏覽器實測                                                                                  | 通過           |
| annotation-answer-controls  | 吸附不改資料                                                               | 04-02-S99           | `sequence-control.test.tsx`                                                                                                       | 通過           |
| annotation-answer-controls  | 降級環境的提示只講手感                                                     | 04-02-S100          | `sequence-control.test.tsx`                                                                                                       | 通過           |
| annotation-answer-controls  | 降級者的答案照常納入計算                                                   | 04-02-S101          | `sequence-control.test.tsx`                                                                                                       | 通過（一部分） |
| annotation-answer-controls  | 實體兩種順序都行                                                           | 04-02-S104          | `annotation-answering-spans.spec.ts`；瀏覽器實測                                                                                  | 通過           |
| annotation-answer-controls  | 沒圈選就點類型只是先選類型                                                 | 04-02-S105          | `entity-control.test.tsx`                                                                                                         | 通過           |
| annotation-answer-controls  | 配對任務可以在第二段建立實體                                               | 04-02-S298          | `annotation-answering-spans.spec.ts`；瀏覽器實測                                                                                  | 通過           |
| annotation-answer-controls  | 不允許重疊時實體相交被拒                                                   | 04-02-S318          | `relation-answering.test.tsx`；瀏覽器實測                                                                                         | 通過           |
| annotation-answer-controls  | 不允許重疊時實體相鄰可以                                                   | 04-02-S319          | `entity-control.test.tsx`                                                                                                         | 通過           |
| annotation-answer-controls  | 允許重疊時實體可以相交                                                     | 04-02-S320          | `entity-control.test.tsx`；瀏覽器實測                                                                                             | 通過           |
| annotation-answer-controls  | 純模式不給編實體                                                           | 04-02-S106          | `annotation-answering-prefill.spec.ts`；瀏覽器實測                                                                                | 通過           |
| annotation-answer-controls  | 循序建構器的順序                                                           | 04-02-S107          | `annotation-answering-relations.spec.ts`；瀏覽器實測                                                                              | 通過           |
| annotation-answer-controls  | 選取不是既有實體                                                           | 無                  | `relation-answering.test.tsx`                                                                                                     | 通過           |
| annotation-answer-controls  | 三格未填妥不能新增                                                         | 04-02-S108          | `relation-answering.test.tsx`；瀏覽器實測                                                                                         | 通過           |
| annotation-answer-controls  | 退回只動草稿，刪除實體連帶刪三元組                                         | 04-02-S109          | `relation-answering.test.tsx`（「退回只動草稿」與「刪除實體連帶刪三元組」）、`annotation-answering-relations.spec.ts`；瀏覽器實測 | 通過           |
| annotation-answer-controls  | 關係類型是選填                                                             | 04-02-S110          | `relation-answering.test.tsx`                                                                                                     | 通過（一部分） |
| annotation-answer-controls  | 類型清單為空就沒有選單                                                     | 04-02-S111          | `relation-answering.test.tsx`                                                                                                     | 通過           |
| annotation-answer-controls  | 位置缺失時差異照常呈現                                                     | 04-02-S113          | `relation-answering.test.tsx`                                                                                                     | 通過（一部分） |
| annotation-answer-controls  | 自由文本的順序與計數                                                       | 04-02-S114          | `free-text-control.test.tsx`；瀏覽器實測                                                                                          | 通過           |
| annotation-answer-controls  | 超過字數上限                                                               | 04-02-S115          | `free-text-control.test.tsx`；瀏覽器實測                                                                                          | 通過           |
| annotation-answer-controls  | 勾了只清空那一塊                                                           | 無                  | `annotation-card.test.tsx`；瀏覽器實測                                                                                            | 通過           |
| annotation-answer-controls  | 整合時兩個勾選                                                             | 無                  | `entity-relation-control.test.tsx`、`annotation-card.test.tsx`；瀏覽器實測                                                        | 通過           |
| annotation-answer-controls  | 哪些任務有這個選項                                                         | 無                  | `annotation-card.test.tsx`                                                                                                        | 通過           |
| annotation-answer-controls  | 沒標任何範圍要擋                                                           | 04-02-S103          | `answer-check.test.ts`                                                                                                            | 通過（一部分） |
| annotation-answer-controls  | 範圍起訖不合法要擋                                                         | 04-02-S102          | `answer-check.test.ts`                                                                                                            | 通過（一部分） |
| annotation-answer-controls  | 每一種怎樣算已作答                                                         | 無                  | `answer-check.test.ts`                                                                                                            | 通過           |
| annotation-answer-controls  | 會清掉的                                                                   | 無                  | `annotation-workspace-page.answering.test.tsx`；瀏覽器實測                                                                        | 通過           |
| annotation-answer-controls  | 設定改了就重新開始                                                         | 無                  | `annotation-workspace-page.answering.test.tsx`                                                                                    | 通過           |
| annotation-answer-controls  | 不會清掉的                                                                 | 無                  | `annotation-workspace-page.answering.test.tsx`；瀏覽器實測                                                                        | 通過           |
| annotation-answer-controls  | 沒有任何寫入                                                               | 無                  | `annotation-workspace-page.answering.test.tsx`；瀏覽器實測                                                                        | 通過           |
| annotation-answer-controls  | 鍵盤的取消與換筆                                                           | 無                  | `span-keyboard.test.tsx`；瀏覽器實測                                                                                              | 通過           |
| annotation-answer-controls  | 折成好幾行的文字                                                           | 無                  | `annotation-answering-spans.spec.ts`                                                                                              | 通過           |
| annotation-answer-controls  | 手指停住就算選好                                                           | 無                  | `span-touch.test.tsx`；瀏覽器實測                                                                                                 | 通過           |
| annotation-answer-controls  | 手指還按著不算停住                                                         | 無                  | `span-touch.test.tsx`；瀏覽器實測                                                                                                 | 通過           |
| annotation-answer-controls  | 選好之後再調整就換掉那一筆                                                 | 無                  | `span-touch.test.tsx`、`use-entity-marks.test.tsx`；瀏覽器實測                                                                    | 通過           |
| annotation-answer-controls  | 選取結束之後是新的一筆                                                     | 無                  | `annotation-answering-spans.spec.ts`、`span-touch.test.tsx`；瀏覽器實測                                                           | 通過           |
| annotation-answer-controls  | 滑鼠不必等                                                                 | 無                  | `span-touch.test.tsx`；瀏覽器實測                                                                                                 | 通過           |
| annotation-answer-controls  | 焦點與朗讀                                                                 | 無                  | `relation-answering.test.tsx`；瀏覽器實測                                                                                         | 通過           |
| annotation-answer-controls  | 對話串的任務                                                               | 無                  | `annotation-workspace-page.answering.test.tsx`、`annotation-card.test.tsx`；瀏覽器實測                                            | 通過           |
| annotation-answer-controls  | 很長的名稱在手機                                                           | 無                  | `annotation-answering-layout.spec.ts`；瀏覽器實測                                                                                 | 通過           |
| annotation-prefill          | 沒有預填就全部空白                                                         | 04-02-S145          | `test_workspace_prefill.py`、`annotation-card.test.tsx`；瀏覽器實測                                                               | 通過           |
| annotation-prefill          | 有預填就以實際值初始化                                                     | 04-02-S146          | `annotation-answering-prefill.spec.ts`；瀏覽器實測                                                                                | 通過（一部分） |
| annotation-prefill          | 八種形狀都帶得進                                                           | 無                  | `test_workspace_prefill.py`                                                                                                       | 通過           |
| annotation-prefill          | 對不準就不帶入                                                             | 無                  | `test_workspace_prefill.py`、`prefill-position.test.ts`                                                                           | 通過           |
| annotation-prefill          | 和新增任務的對應相同                                                       | 無                  | `test_prefill_source_cases.py`、`prefill-source-cases.test.ts`                                                                    | 通過           |
| annotation-prefill          | 少一筆就整欄不預填                                                         | 04-02-S385          | `annotation-answering-prefill.spec.ts`                                                                                            | 通過           |
| annotation-prefill          | 空清單怎樣算                                                               | 無                  | `test_workspace_prefill.py`；瀏覽器實測                                                                                           | 通過           |
| annotation-prefill          | 以前匯入的資料集                                                           | 無                  | `test_workspace_prefill.py`                                                                                                       | 通過           |
| annotation-prefill          | 舊檔案和新檔案在同一個版本                                                 | 無                  | `test_workspace_prefill.py`                                                                                                       | 通過           |
| annotation-prefill          | 預填只讀宣告的欄位                                                         | 04-02-S133          | `test_workspace_prefill_declared.py`                                                                                              | 通過（一部分） |
| annotation-prefill          | 宣告欄位用途是輸出就不預填                                                 | 04-02-S134          | `test_workspace_prefill_declared.py`                                                                                              | 通過           |
| annotation-prefill          | 宣告欄位沒有用途也不預填                                                   | 04-02-S135          | `test_workspace_prefill_declared.py`                                                                                              | 通過（一部分） |
| annotation-prefill          | 宣告欄位用途是背景參考就載入                                               | 04-02-S136          | `test_workspace_prefill_declared.py`、`annotation-answering-prefill.spec.ts`                                                      | 通過           |
| annotation-prefill          | 關係類型候選也受守門                                                       | 04-02-S137          | `test_workspace_prefill_declared.py`                                                                                              | 通過           |
| annotation-prefill          | 有宣告預填欄位就不看輸出欄位                                               | 04-02-S366          | `test_workspace_prefill_declared.py`                                                                                              | 通過           |
| annotation-prefill          | 沒有預填的回應都相同                                                       | 無                  | `test_workspace_prefill_isolation.py`                                                                                             | 通過           |
| annotation-prefill          | 每一筆的幾種預填相同                                                       | 無                  | `test_workspace_prefill_isolation.py`                                                                                             | 通過           |
| annotation-prefill          | 非輸出用途的欄位被剝除                                                     | 04-02-S147          | `test_workspace_prefill_isolation.py`                                                                                             | 通過           |
| annotation-prefill          | 只差受保護內容的兩份資料集                                                 | 無                  | `test_workspace_prefill_isolation.py`                                                                                             | 通過           |
| annotation-prefill          | 比對真的抓得到                                                             | 無                  | `test_annotation_workspace_isolation.py`、`test_workspace_prefill_isolation.py`                                                   | 通過           |
| annotation-prefill          | 受保護的資料不在預填裡                                                     | 03-02-S254（預填）  | `test_workspace_prefill_isolation.py`、`annotation-answering-prefill.spec.ts`                                                     | 通過           |
| annotation-prefill          | 不猜三元組的位置                                                           | 04-02-S112          | `read-prefill.test.ts`；瀏覽器實測                                                                                                | 通過           |
| annotation-prefill          | 配對任務不帶位置的三元組也沒有段落                                         | 04-02-S300          | `read-prefill.test.ts`                                                                                                            | 通過           |
| annotation-prefill          | 配對任務的預填範圍落在它記的那一段                                         | 04-02-S301          | `output-block.prefill.test.tsx`                                                                                                   | 通過           |
| annotation-prefill          | 配對任務的預填三元組可以跨段                                               | 04-02-S302          | `output-block.prefill.test.tsx`                                                                                                   | 通過           |
| annotation-prefill          | 預填的非級距小數照樣接受                                                   | 04-02-S317          | `test_workspace_prefill.py`、`output-block.prefill.test.tsx`                                                                      | 通過（一部分） |
| annotation-prefill          | 只給列出的內容                                                             | 無                  | `test_workspace_prefill_content.py`                                                                                               | 通過           |
| annotation-prefill          | 存著的資料壞了                                                             | 無                  | `test_workspace_prefill_content.py`                                                                                               | 通過           |
| annotation-prefill          | 不合法的預填不帶入                                                         | 04-02-S321          | `output-block.prefill.test.tsx`；瀏覽器實測                                                                                       | 通過（一部分） |
| annotation-prefill          | 不允許相交時預填只留前面那一筆                                             | 04-02-S323          | `output-block.prefill.test.tsx`；瀏覽器實測                                                                                       | 通過           |
| annotation-prefill          | 配對任務的預填沒記段落時不帶入                                             | 04-02-S310          | `output-block.prefill.test.tsx`；瀏覽器實測                                                                                       | 通過           |
| annotation-prefill          | 配對任務的預填記了不存在的段落時不帶入                                     | 04-02-S312          | `output-block.prefill.test.tsx`；瀏覽器實測                                                                                       | 通過           |
| annotation-prefill          | 起訖顛倒與小於 0                                                           | 無                  | `read-prefill.test.ts`；瀏覽器實測                                                                                                | 通過           |
| annotation-prefill          | 兩種輸出類型合成一句                                                       | 無                  | `read-prefill.test.ts`；瀏覽器實測                                                                                                | 通過           |
| annotation-prefill          | 不認得的關係類型                                                           | 無                  | `read-prefill.test.ts`；瀏覽器實測                                                                                                | 通過           |
| annotation-prefill          | 選得太多                                                                   | 無                  | `output-block.prefill.test.tsx`、`read-prefill.test.ts`；瀏覽器實測                                                               | 通過           |
| annotation-prefill          | 預填值不合法要擋                                                           | 04-02-S89           | `output-block.prefill.test.tsx`；瀏覽器實測                                                                                       | 通過（一部分） |
| annotation-prefill          | 重新讀取不蓋掉已改的                                                       | 無                  | `use-item-answer.test.tsx`                                                                                                        | 通過           |
| annotation-prefill          | 一筆 1 MiB 的預填                                                          | 無                  | `test_workspace_prefill_content.py`（句數）；量測，見[數字](#數字)                                                                | 通過           |
| annotation-workspace        | 桌機三欄就位                                                               | 04-02-S01           | `annotation-answering-layout.spec.ts`                                                                                             | 通過           |
| annotation-workspace        | 桌面較窄時題目仍然看得到                                                   | 無                  | `annotation-workspace-layout.spec.ts`；瀏覽器實測                                                                                 | 通過           |
| annotation-workspace        | 手機抽屜不含操作紀錄                                                       | 04-02-S44           | `guideline.test.tsx`                                                                                                              | 通過           |
| annotation-workspace        | 中欄沒有任務標題卡                                                         | 04-02-S45           | `annotation-workspace-page.test.tsx`                                                                                              | 通過（一部分） |
| annotation-workspace        | 任務名稱在右欄                                                             | 04-02-S46           | `guideline.test.tsx`                                                                                                              | 通過           |
| annotation-workspace        | 單筆任務不出現雙欄                                                         | 04-02-S73           | `question-card.test.tsx`                                                                                                          | 通過           |
| annotation-workspace        | 配對任務的小標                                                             | 04-02-S74           | `annotation-answering-layout.spec.ts`、`question-card.test.tsx`；瀏覽器實測                                                       | 通過           |
| annotation-workspace        | 配對任務缺一邊要擋                                                         | 04-02-S75           | `question-card.test.tsx`；瀏覽器實測                                                                                              | 通過（一部分） |
| annotation-workspace        | 項目對名稱缺值時回退                                                       | 04-02-S76           | `question-card.test.tsx`；瀏覽器實測                                                                                              | 通過           |
| annotation-workspace        | 自由文本的背景參考在它自己的預覽裡                                         | 04-02-S77           | `annotation-card.test.tsx`；瀏覽器實測                                                                                            | 通過           |
| annotation-workspace        | 其餘七種由通用卡呈現                                                       | 04-02-S78           | `question-card.test.tsx`                                                                                                          | 通過           |
| annotation-workspace        | 不重複顯示兩張背景參考                                                     | 04-02-S79           | `question-card.test.tsx`                                                                                                          | 通過           |
| annotation-workspace        | 沒指定就不顯示空區塊                                                       | 04-02-S80           | `question-card.test.tsx`                                                                                                          | 通過           |
| annotation-workspace        | 題目與背景參考全文呈現                                                     | 04-02-S322          | `annotation-card.test.tsx`、`question-card.test.tsx`                                                                              | 通過           |
| annotation-workspace        | 題目的順序與全文                                                           | 無                  | `question-card.test.tsx`                                                                                                          | 通過           |
| annotation-workspace        | 內容只當文字                                                               | 無                  | `sample-content.test.tsx`、`question-card.test.tsx`；瀏覽器實測                                                                   | 通過           |
| annotation-workspace        | 不是文字與沒有內容的欄位                                                   | 無                  | `sample-content.test.tsx`、`question-card.test.tsx`                                                                               | 通過           |
| annotation-workspace        | 還不能作答的說明                                                           | 無                  | `annotation-workspace-page.answering.test.tsx`；瀏覽器實測                                                                        | 通過           |
| annotation-workspace        | 輸出類型是空的要擋                                                         | 04-02-S05           | `test_workspace_settings.py`、`annotation-workspace-page.answering.test.tsx`                                                      | 通過（一部分） |
| annotation-workspace        | 缺少必要的設定                                                             | 無                  | `test_workspace_settings.py`                                                                                                      | 通過           |
| annotation-workspace        | 選填的缺了照常                                                             | 無                  | `test_workspace_settings.py`                                                                                                      | 通過           |
| task-label-config           | 四十個字母的標籤                                                           | 無                  | `task-new-preview-look.spec.ts`                                                                                                   | 通過           |
| task-label-config           | 一般長度的標籤不變                                                         | 無                  | `task-new-preview-look.spec.ts`                                                                                                   | 通過           |
| frontend-i18n               | 兩份語言檔的鍵集一致                                                       | 無                  | `locales.test.ts`                                                                                                                 | 通過           |
| frontend-i18n               | 語言檔缺鍵時測試失敗                                                       | 無                  | `locales.test.ts`                                                                                                                 | 通過           |
| frontend-i18n               | 開發頁的語言檔不進正式建置                                                 | 無                  | 既有測試，這次沒有改行為；CI                                                                                                      | 通過           |
| frontend-i18n               | 開發頁載入後才有該頁的文字                                                 | 無                  | 既有測試，這次沒有改行為；CI                                                                                                      | 通過           |
| frontend-i18n               | 夾具頁沒有掛載時夾具頁籤的標題仍畫得出來                                   | 無                  | `workspace-tabs.spec.ts`、`router.test.tsx`                                                                                       | 通過           |
| frontend-i18n               | 工作頁籤的文字啟動時就在                                                   | 無                  | `index.test.ts`                                                                                                                   | 通過           |
| frontend-i18n               | 儀表板的語言檔啟動時就在                                                   | 無                  | `locales.test.ts`                                                                                                                 | 通過           |
| frontend-i18n               | 註冊頁與落地頁的文字在 auth 語言檔                                         | 無                  | `index.test.ts`                                                                                                                   | 通過           |
| frontend-i18n               | 申請頁與設定密碼頁的文字在 auth 語言檔                                     | 無                  | `index.test.ts`                                                                                                                   | 通過           |
| frontend-i18n               | 任務列表的語言檔啟動時就在                                                 | 無                  | `index.test.ts`                                                                                                                   | 通過           |
| frontend-i18n               | 輸出類型的名稱不在前端語言檔                                               | 無                  | `task-list-labels.test.ts`                                                                                                        | 通過           |
| frontend-i18n               | 新增任務的語言檔啟動時就在                                                 | 無                  | `index.test.ts`                                                                                                                   | 通過           |
| frontend-i18n               | 大分類與輸入類型的名稱不在前端語言檔                                       | 無                  | 既有測試，這次沒有改行為；CI                                                                                                      | 通過           |
| frontend-i18n               | 任務詳情的語言檔啟動時就在                                                 | 無                  | `index.test.ts`                                                                                                                   | 通過           |
| frontend-i18n               | 設定分頁的文字在任務詳情語言檔                                             | 無                  | `index.test.ts`                                                                                                                   | 通過           |
| frontend-i18n               | 設定分頁跟著介面語言切換                                                   | 無                  | `task-detail-page.settings.test.tsx`                                                                                              | 通過           |
| frontend-i18n               | 一致性指標的名稱取自平台                                                   | 無                  | 既有測試，這次沒有改行為；CI                                                                                                      | 通過           |
| frontend-i18n               | 標記清單的語言檔啟動時就在                                                 | 無                  | `index.test.ts`                                                                                                                   | 通過           |
| frontend-i18n               | 標記階段與角色名稱只有一份                                                 | 無                  | `shared-labels.test.ts`                                                                                                           | 通過           |
| frontend-i18n               | 標記工作區的語言檔啟動時就在                                               | 無                  | `index.test.ts`                                                                                                                   | 通過           |
| frontend-i18n               | 作答控制項的文字只有一份                                                   | 無                  | `index.test.ts`                                                                                                                   | 通過           |
| dataset-ingestion           | 每個可公開欄位都有紀錄                                                     | 無                  | `dataset/test_column_facts_stored.py`；HTTP                                                                                       | 通過           |
| dataset-ingestion           | 紀錄裡沒有受保護的欄位                                                     | 無                  | `dataset/test_column_facts_stored.py`；規則破壞 1、2；HTTP 三種受保護內容                                                         | 通過           |
| dataset-ingestion           | 缺值與形狀的規則和瀏覽器相同                                               | 無                  | `unit/dataset/test_column_facts.py` 跑共用案例檔（66 例）；前端 `prefill-source-cases.test.ts` 跑同一份                           | 通過           |
| dataset-ingestion           | 二十萬筆的匯入仍在上限內                                                   | 無                  | 量測，見[數字](#數字)                                                                                                             | 通過           |
| dataset-ingestion           | 二十萬筆的匯入在時限內完成                                                 | 無                  | 量測，見[數字](#數字)（每次 `201`）                                                                                               | 通過           |
| dataset-ingestion           | 匯入時別人照常用                                                           | 無                  | 量測：匯入期間任務列表 25 到 78 次讀取都成功，最慢 0.7 秒                                                                         | 通過           |
| dataset-ingestion           | 第三個匯入排隊                                                             | 無                  | `unit/dataset/test_import_queue.py`；量測記下同時在讀的是 2 個                                                                    | 通過           |
| dataset-version             | 分類不完整／分類重疊／個資審查未完成／快照不完整不得定版（4 條）           | 05-03-S08、S09、S10 | `dataset/test_sealing.py`                                                                                                         | 通過           |
| dataset-version             | 整欄紀錄和分類不同不得定版                                                 | 無                  | `dataset/test_column_facts_stored.py`；規則破壞 27                                                                                | 通過           |
| dataset-version             | 改內容要建後繼版本／父版本只記錄版本來源／既有版本不因後繼版本改變（3 條） | 05-03-S07、S38、S40 | `dataset/test_drafts.py`                                                                                                          | 通過           |
| dataset-version             | 保留的批次帶著整欄的紀錄                                                   | 無                  | `dataset/test_column_facts_stored.py`；規則破壞 28；HTTP 換檔保留一檔                                                             | 通過           |
| dataset-version             | 草稿改分類只允許一個方向                                                   | 05-03-S28           | `dataset/test_drafts.py`、`dataset/test_column_facts_stored.py`；規則破壞 26                                                      | 通過           |
| dataset-version             | 受保護改公開／未分類欄位新增分類被拒絕；不新增可讀答案的角色（3 條）       | 05-03-S29、S30、S31 | `dataset/test_drafts.py`                                                                                                          | 通過           |
| annotation-workspace-access | 外框拿得到的                                                               | 無                  | `task/test_annotation_workspace_frame.py`；HTTP                                                                                   | 通過           |
| annotation-workspace-access | 外框裡完全沒有的                                                           | 無                  | 同上；HTTP 找記號                                                                                                                 | 通過           |
| annotation-workspace-access | 帶來的那一筆不能用／一筆都沒有（2 條）                                     | 無                  | 同上                                                                                                                              | 通過           |
| annotation-workspace-access | 每一種輸出類型只給登錄的設定                                               | 無                  | 同上與 `unit/task/test_workspace_settings.py`；規則破壞 11、12；HTTP 八種                                                         | 通過           |
| annotation-workspace-access | 設定不完整時的外框                                                         | 無                  | 同上與 `PF_content.py`                                                                                                            | 通過           |
| annotation-workspace-access | 題目拿得到的／題目裡完全沒有的（2 條）                                     | 無                  | `task/test_annotation_workspace_item.py`、`PF_content.py`；HTTP                                                                   | 通過           |
| annotation-workspace-access | 沒有值的欄位／文字與數字照檔案的寫法／欄位的順序（3 條）                   | 無                  | `task/test_annotation_workspace_item.py`                                                                                          | 通過           |
| task-settings               | 儲存之後還在                                                               | 無                  | `task/test_prefill_fields_kept.py`；規則破壞 30、38、39                                                                           | 通過           |
| task-settings               | 沒有宣告的不會多出來／讀取設定看不到宣告（2 條）                           | 無                  | 同一檔；上傳的設定檔寫了它會被拒絕                                                                                                | 通過           |
| database-migration          | 有已定版的資料也能升級                                                     | 無                  | `dataset/test_column_facts_migration.py`；規則破壞 36；由 `59fcb380b` 的版本真的升級                                              | 通過           |
| database-migration          | 整欄紀錄的欄位可以還原再升級                                               | 無                  | 同上；兩種資料庫帶著資料降版再升版，十張表的內容三次相同                                                                          | 通過           |
| database-migration          | 升降之後保護還在                                                           | 無                  | 同上；觸發器 SQLite 23 個、PostgreSQL 14 個都還在，已定版的列改不動也刪不掉                                                       | 通過           |
| ci-quality-gates            | 漏列讀內容的檔案時失敗                                                     | 無                  | `lint/test_answer_isolation_paths.py`；規則破壞 35                                                                                | 通過           |
| ci-quality-gates            | 其餘 5 條（覆蓋率門檻與清單）                                              | 無                  | `scripts/tests/check-critical-coverage.test.mjs`。CI 的 `coverage`，見 [DoD](#dod)                                                | 通過           |

### 規格頁驗收標準覆蓋

75 條：62 條已驗證、13 條部分驗證。

| 原規格頁 | 驗收標準                                    | 去處             | 本次驗到哪裡、證據                                                                                                                |
| :------- | :------------------------------------------ | :--------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| 04-02    | S37 四個區塊標題是中文                      | 已驗證           | `annotation-card.test.tsx`；瀏覽器實測                                                                                            |
| 04-02    | S71 區塊依設定順序排                        | 已驗證           | `annotation-card.test.tsx`；瀏覽器實測                                                                                            |
| 04-02    | S72 區塊互不干擾                            | 已驗證           | `annotation-card.test.tsx`；瀏覽器實測                                                                                            |
| 04-02    | S73 單筆任務不出現雙欄                      | 已驗證           | `question-card.test.tsx`                                                                                                          |
| 04-02    | S74 配對任務的小標                          | 已驗證           | `annotation-answering-layout.spec.ts`、`question-card.test.tsx`；瀏覽器實測                                                       |
| 04-02    | S75 配對任務缺一邊要擋                      | 部分驗證 → #1317 | `question-card.test.tsx`；瀏覽器實測。剩下：按下送出被擋                                                                          |
| 04-02    | S76 項目對名稱缺值時回退                    | 已驗證           | `question-card.test.tsx`；瀏覽器實測                                                                                              |
| 04-02    | S77 自由文本的背景參考在它自己的預覽裡      | 已驗證           | `annotation-card.test.tsx`；瀏覽器實測                                                                                            |
| 04-02    | S78 其餘七種由通用卡呈現                    | 已驗證           | `question-card.test.tsx`                                                                                                          |
| 04-02    | S79 不重複顯示兩張背景參考                  | 已驗證           | `question-card.test.tsx`                                                                                                          |
| 04-02    | S80 沒指定就不顯示空區塊                    | 已驗證           | `question-card.test.tsx`                                                                                                          |
| 04-02    | S81 單選是互斥的                            | 已驗證           | `single-choice-control.test.tsx`；瀏覽器實測                                                                                      |
| 04-02    | S82 多選的已選標籤只顯示節點名              | 已驗證           | `taxonomy-selector.test.tsx`；瀏覽器實測                                                                                          |
| 04-02    | S83 選擇器完整遮蓋後方                      | 已驗證           | `annotation-answering-controls.spec.ts`                                                                                           |
| 04-02    | S84 四種關閉途徑                            | 已驗證           | `annotation-answering-controls.spec.ts`                                                                                           |
| 04-02    | S85 超過選取上限                            | 已驗證           | `taxonomy-selector.test.tsx`；瀏覽器實測                                                                                          |
| 04-02    | S86 評分三者同步                            | 已驗證           | `annotation-answering-controls.spec.ts`                                                                                           |
| 04-02    | S87 手動鍵入非級距小數要接受                | 已驗證           | `score-control.test.tsx`；瀏覽器實測                                                                                              |
| 04-02    | S88 手動鍵入超出範圍會校正                  | 已驗證           | `score-control.test.tsx`；瀏覽器實測                                                                                              |
| 04-02    | S89 預填值不合法要擋                        | 部分驗證 → #1317 | `output-block.prefill.test.tsx`；瀏覽器實測。剩下：按下送出被擋                                                                   |
| 04-02    | S90 評分標籤不用佔位符號                    | 已驗證           | `score-control.test.tsx`；瀏覽器實測                                                                                              |
| 04-02    | S91 勾了無法判定才顯示未評分                | 已驗證           | `score-control.test.tsx`；瀏覽器實測                                                                                              |
| 04-02    | S92 中點不算作答                            | 部分驗證 → #1317 | `score-control.test.tsx`。剩下：按下送出被擋                                                                                      |
| 04-02    | S93 多維度各自獨立                          | 已驗證           | `score-control.test.tsx`；瀏覽器實測                                                                                              |
| 04-02    | S94 多維度不只靠顏色區分                    | 已驗證           | `score-control.test.tsx`                                                                                                          |
| 04-02    | S95 序列標註記字元位置                      | 已驗證           | `annotation-answering-spans.spec.ts`；瀏覽器實測                                                                                  |
| 04-02    | S96 範圍相交被拒                            | 已驗證           | `sequence-control.test.tsx`；瀏覽器實測                                                                                           |
| 04-02    | S97 相鄰不相交可以                          | 已驗證           | `sequence-control.test.tsx`；瀏覽器實測                                                                                           |
| 04-02    | S98 畫面沒有預先切格的版面                  | 已驗證           | `sequence-control.test.tsx`                                                                                                       |
| 04-02    | S99 吸附不改資料                            | 已驗證           | `sequence-control.test.tsx`                                                                                                       |
| 04-02    | S100 降級環境的提示只講手感                 | 已驗證           | `sequence-control.test.tsx`                                                                                                       |
| 04-02    | S101 降級者的答案照常納入計算               | 部分驗證 → #784  | `sequence-control.test.tsx`。剩下：一致性計算；差異比對由 #1229 驗                                                                |
| 04-02    | S102 範圍起訖不合法要擋                     | 部分驗證 → #1317 | `answer-check.test.ts`。剩下：讀回草稿、按下送出被擋                                                                              |
| 04-02    | S103 沒標任何範圍要擋                       | 部分驗證 → #1317 | `answer-check.test.ts`。剩下：按下送出被擋                                                                                        |
| 04-02    | S104 實體兩種順序都行                       | 已驗證           | `annotation-answering-spans.spec.ts`；瀏覽器實測                                                                                  |
| 04-02    | S105 沒圈選就點類型只是先選類型             | 已驗證           | `entity-control.test.tsx`                                                                                                         |
| 04-02    | S106 純模式不給編實體                       | 已驗證           | `annotation-answering-prefill.spec.ts`；瀏覽器實測                                                                                |
| 04-02    | S107 循序建構器的順序                       | 已驗證           | `annotation-answering-relations.spec.ts`；瀏覽器實測                                                                              |
| 04-02    | S108 三格未填妥不能新增                     | 已驗證           | `relation-answering.test.tsx`；瀏覽器實測                                                                                         |
| 04-02    | S109 退回只動草稿，刪除實體連帶刪三元組     | 已驗證           | `relation-answering.test.tsx`（「退回只動草稿」與「刪除實體連帶刪三元組」）、`annotation-answering-relations.spec.ts`；瀏覽器實測 |
| 04-02    | S110 關係類型是選填                         | 部分驗證 → #1317 | `relation-answering.test.tsx`。剩下：送得出去，存下的類型是空的                                                                   |
| 04-02    | S111 類型清單為空就沒有選單                 | 已驗證           | `relation-answering.test.tsx`                                                                                                     |
| 04-02    | S112 不猜三元組的位置                       | 已驗證           | `read-prefill.test.ts`；瀏覽器實測                                                                                                |
| 04-02    | S113 位置缺失時差異照常呈現                 | 部分驗證 → #1351 | `relation-answering.test.tsx`。剩下：前後兩筆的差異                                                                               |
| 04-02    | S114 自由文本的順序與計數                   | 已驗證           | `free-text-control.test.tsx`；瀏覽器實測                                                                                          |
| 04-02    | S115 超過字數上限                           | 已驗證           | `free-text-control.test.tsx`；瀏覽器實測                                                                                          |
| 04-02    | S133 預填只讀宣告的欄位                     | 部分驗證 → #1318 | `test_workspace_prefill_declared.py`。剩下：輸入是對話串的畫面                                                                    |
| 04-02    | S134 宣告欄位用途是輸出就不預填             | 已驗證           | `test_workspace_prefill_declared.py`                                                                                              |
| 04-02    | S135 宣告欄位沒有用途也不預填               | 部分驗證 → #1318 | `test_workspace_prefill_declared.py`。剩下：輸入是對話串的畫面                                                                    |
| 04-02    | S136 宣告欄位用途是背景參考就載入           | 已驗證           | `test_workspace_prefill_declared.py`、`annotation-answering-prefill.spec.ts`                                                      |
| 04-02    | S137 關係類型候選也受守門                   | 已驗證           | `test_workspace_prefill_declared.py`                                                                                              |
| 04-02    | S145 沒有預填就全部空白                     | 已驗證           | `test_workspace_prefill.py`、`annotation-card.test.tsx`；瀏覽器實測                                                               |
| 04-02    | S146 有預填就以實際值初始化                 | 部分驗證 → #1317 | `annotation-answering-prefill.spec.ts`；瀏覽器實測。剩下：(1) 直接送出、(4) 按下送出被擋                                          |
| 04-02    | S147 非輸出用途的欄位被剝除                 | 已驗證           | `test_workspace_prefill_isolation.py`                                                                                             |
| 04-02    | S290 配對任務可以在第二段標序列範圍         | 已驗證           | `annotation-answering-spans.spec.ts`；瀏覽器實測                                                                                  |
| 04-02    | S292 配對任務兩段同起訖不算相交             | 已驗證           | `sequence-control.test.tsx`；瀏覽器實測                                                                                           |
| 04-02    | S298 配對任務可以在第二段建立實體           | 已驗證           | `annotation-answering-spans.spec.ts`；瀏覽器實測                                                                                  |
| 04-02    | S300 配對任務不帶位置的三元組也沒有段落     | 已驗證           | `read-prefill.test.ts`                                                                                                            |
| 04-02    | S301 配對任務的預填範圍落在它記的那一段     | 已驗證           | `output-block.prefill.test.tsx`                                                                                                   |
| 04-02    | S302 配對任務的預填三元組可以跨段           | 已驗證           | `output-block.prefill.test.tsx`                                                                                                   |
| 04-02    | S306 配對任務的兩段上下排、各帶小標         | 已驗證           | `sequence-control.test.tsx`；瀏覽器實測                                                                                           |
| 04-02    | S307 配對任務跨塊拖曳不建立範圍             | 已驗證           | `annotation-answering-spans.spec.ts`；瀏覽器實測                                                                                  |
| 04-02    | S310 配對任務的預填沒記段落時不帶入         | 已驗證           | `output-block.prefill.test.tsx`；瀏覽器實測                                                                                       |
| 04-02    | S312 配對任務的預填記了不存在的段落時不帶入 | 已驗證           | `output-block.prefill.test.tsx`；瀏覽器實測                                                                                       |
| 04-02    | S316 親自輸入中點也算作答                   | 已驗證           | `score-control.test.tsx`                                                                                                          |
| 04-02    | S317 預填的非級距小數照樣接受               | 部分驗證 → #1317 | `test_workspace_prefill.py`、`output-block.prefill.test.tsx`。剩下：送得出去，存下 3.4                                            |
| 04-02    | S318 不允許重疊時實體相交被拒               | 已驗證           | `relation-answering.test.tsx`；瀏覽器實測                                                                                         |
| 04-02    | S319 不允許重疊時實體相鄰可以               | 已驗證           | `entity-control.test.tsx`                                                                                                         |
| 04-02    | S320 允許重疊時實體可以相交                 | 已驗證           | `entity-control.test.tsx`；瀏覽器實測                                                                                             |
| 04-02    | S321 不合法的預填不帶入                     | 部分驗證 → #1317 | `output-block.prefill.test.tsx`；瀏覽器實測。剩下：真的送得出去                                                                   |
| 04-02    | S322 題目與背景參考全文呈現                 | 已驗證           | `annotation-card.test.tsx`、`question-card.test.tsx`                                                                              |
| 04-02    | S323 不允許相交時預填只留前面那一筆         | 已驗證           | `output-block.prefill.test.tsx`；瀏覽器實測                                                                                       |
| 04-02    | S366 有宣告預填欄位就不看輸出欄位           | 已驗證           | `test_workspace_prefill_declared.py`                                                                                              |
| 04-02    | S373 位置把組合的表情符號照組成的部分計算   | 已驗證           | `annotation-answering-spans.spec.ts`；瀏覽器實測                                                                                  |
| 04-02    | S385 少一筆就整欄不預填                     | 已驗證           | `annotation-answering-prefill.spec.ts`                                                                                            |

另外接手的，不計入 75 條：

| 原規格頁 | 驗收標準                              | 去處             | 本次驗到哪裡、證據                                                                                                                                                                                                 |
| :------- | :------------------------------------ | :--------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 04-02    | S01 桌機三欄就位                      | 已驗證           | 中欄的作答（`annotation-answering-layout.spec.ts`）；接手自 #1279，三欄並排已由 #1279 驗                                                                                                                           |
| 04-02    | S05 輸出類型是空的要擋                | 部分驗證 → #1317 | 缺少必要設定時也是同一句、沒有控制項（`test_workspace_settings.py`、`annotation-workspace-page.answering.test.tsx`）。剩下：按下送出被擋                                                                           |
| 03-02    | S254 標記員與審核員拿不到受保護的資料 | 部分驗證 → #1338 | 預填的標記（`test_workspace_prefill_isolation.py`、`test_dataset_leak_scan.py`、API 實測、`annotation-answering-prefill.spec.ts`）；接手自 #1200。剩下：清單的標題與摘要 #1338、審核員的內容 #1228、標記結果 #1258 |

別的單交給本單的：

| 從哪裡來      | 項目                                                                          | 證據                                                                                                               | 結果                   |
| :------------ | :---------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------- | :--------------------- |
| #1200         | 03-02-S254 的預填：沒有受保護欄位的內容與名稱，也沒有審查結果、依據與證明文件 | `test_dataset_leak_scan.py`（受派標記員的任務有預填）、`PF_isolation.py`；HTTP                                     | 通過                   |
| #1200         | 換檔之後預標記和保留的設定對不上                                              | HTTP：照資料給、`200`；略過與說明在畫面                                                                            | 通過，畫面見上面的情境 |
| #1279         | 設定缺少必要內容時要擋（04-02 §進不來的時候 第 5 條）                         | `unit/task/test_workspace_settings.py`；`outputTypes` 是空陣列                                                     | 通過，畫面見上面的情境 |
| #1279         | 題目多一個欄位，就改允許的欄位名單與隔離測試                                  | `unit/task/test_annotation_workspace_schemas.py`、`task/test_annotation_workspace_isolation.py`、`PF_isolation.py` | 通過                   |
| #1159         | 每一筆都有值才預填，空清單算有值                                              | 共用案例檔；`PF.py`                                                                                                | 通過                   |
| #1159         | 凍結的設定經 `keep_always_on` 讀                                              | `unit/task/test_workspace_settings.py`；規則破壞 12                                                                | 通過                   |
| #1079（配對） | S300、S301、S302：段落照資料給，沒寫就是 `null`                               | `PF_content.py`；HTTP                                                                                              | 通過，畫面見上面的情境 |
| #1079（配對） | S310、S312：沒記段落、段落不存在                                              | 平台分得出 `null` 與不存在的段落                                                                                   | 通過，畫面見上面的情境 |
| #1258、#774   | 答案的形狀與位置照 `answer_values.py`、字典五種形狀                           | 字典已對過；前端 `answer-values.test.ts` 跑 `answer_value_cases.json`                                              | 通過                   |

S385 的兩種「宣告的預填欄位」從畫面做不出來：產品不收背景參考欄位有一筆沒有值或空清單的任務，也沒有頁面能宣告預填欄位。E2E 由輔助程式直接寫進草稿，而且只用一個檔案；兩個檔案由 `test_workspace_prefill.py` 證明。

### Decision Table

平台：

讀外框與一筆題目。任務已發布、有預填，除非另外寫明。HTTP 兩種資料庫結果相同；括號裡只有整合測試的另外註明。

| 系統角色   | 任務成員身分                                   | 動作                               | 資料狀態／輸入                                                      | 預期                                    | 實際             |
| :--------- | :--------------------------------------------- | :--------------------------------- | :------------------------------------------------------------------ | :-------------------------------------- | :--------------- |
| 一般       | 標記員                                         | 外框、自己的一筆                   | 三種預填的任務                                                      | `200`、`200`                            | 相同             |
| 一般       | 標記員與審核員                                 | 外框、自己的一筆，以標記員         | 同上                                                                | `200`，和只有標記員身分的人逐位元組相同 | 相同（86 筆）    |
| 一般       | 標記員與審核員                                 | 以審核員的身分打同兩個端點         | 同上                                                                | `404`                                   | 相同             |
| 一般       | 標記員                                         | 別人的一筆；不存在的；格式不對的   | 同上                                                                | `404`                                   | 相同             |
| 一般       | 標記員                                         | 被排除的一筆；移給別人的一筆       | 同上                                                                | `404`，和不存在的相同                   | 相同             |
| 一般       | 標記員                                         | 自己的一筆，但階段還沒開始         | `runType=official_run`                                              | `404`                                   | 相同             |
| 一般       | 標記員                                         | 外框、一筆                         | 任務還在設定、沒有發布過                                            | `404`、`404`                            | 相同             |
| 一般       | 被停用的標記員                                 | 自己的一筆                         | 同上                                                                | `404`                                   | 相同             |
| 一般       | 審核員                                         | 外框、一筆，以標記員與審核員各一次 | 同上                                                                | `404`                                   | 相同             |
| 一般       | 專案負責人（後來加上標記員身分、沒有分到題目） | 外框、別人的一筆                   | 同上                                                                | `200`（0 筆）、`404`                    | 相同             |
| 一般       | 專案負責人與標記員，有分到題目                 | 外框與每一筆                       | 兩份只差受保護內容的資料集                                          | 和標記員逐字相同                        | 相同（整合測試） |
| 一般       | 沒有                                           | 外框、一筆                         | 同上                                                                | `404`、`404`                            | 相同             |
| 系統管理員 | 沒有                                           | 外框、一筆                         | 同上                                                                | `404`、`404`                            | 相同             |
| 未登入     | —                                              | 外框、一筆                         | 同上                                                                | `401`、`401`                            | 相同             |
| 一般       | 標記員                                         | 一筆                               | 沒帶 `runType`                                                      | `422`                                   | 相同             |
| 一般       | 標記員                                         | 一筆                               | 分數 `1.10`、`20000000000000000000`、300 位整數、整數與小數混在一欄 | 數字                                    | 相同             |
| 一般       | 專案負責人                                     | 匯入                               | `1e400`、5,000 位整數、`NaN`，單獨或在範圍裡                        | `400 unsupported_number`，訊息沒有內容  | 相同             |
| 一般       | 標記員                                         | 一筆                               | `true` 給單一維度                                                   | 沒有預填                                | 相同             |
| 一般       | 標記員                                         | 一筆                               | 標籤裡有 NUL；單獨的代理字元                                        | NUL 原樣；換成 `U+FFFD`                 | 相同             |
| 一般       | 標記員                                         | 一筆                               | 三元組三個都是空字串                                                | 帶入，`position` 是 `null`              | 相同             |
| 一般       | 標記員                                         | 一筆                               | 有一個空路徑；巢狀 60 層                                            | 沒有預填，不是 `500`                    | 相同             |
| 一般       | 標記員                                         | 一筆                               | 範圍多帶 `note`、段落寫成 `"0"`                                     | 沒有 `note`；段落 `-1`                  | 相同             |
| 一般       | 標記員                                         | 一筆                               | 兩個檔案：第二檔有一筆 `null`；一筆空清單；是數字；另有零筆的檔案   | 不預填；預填；不預填；預填              | 相同             |
| 一般       | 標記員                                         | 一筆                               | 換檔：保留一檔，加一檔標籤不在設定裡                                | 兩檔都照資料給，不合的由畫面略過        | 相同             |

畫面，標記員開著自己的一筆：

| 動作                                     | 資料狀態                     | 輸入                                                           | 結果                                                | 怎麼驗             |
| :--------------------------------------- | :--------------------------- | :------------------------------------------------------------- | :-------------------------------------------------- | :----------------- |
| 圈選                                     | 沒有標記                     | 滑鼠由左到右、由右到左、鍵盤、手指                             | 恰好一筆，起訖照字元                                | 瀏覽器實測         |
| 圈選                                     | 已有一筆                     | 部分重疊；同時碰到兩筆；緊鄰；完全相同                         | 拒絕並列出；兩筆都列出；可以；整合區塊只當成選取    | 瀏覽器實測         |
| 圈選                                     | 允許重疊、吸附到詞界         | 重疊；同一段同一類型再一次                                     | 兩筆都在，停在詞的兩端；仍是兩筆                    | 瀏覽器實測         |
| 圈選                                     | 配對                         | 只在第二段；跨兩段                                             | 記在第二段；取消，沒有待選                          | 瀏覽器實測         |
| 新增三元組                               | 清單已有相同的；只差類型     | 新增；把類型改成相同                                           | 不新增並說明；類型不變並說明                        | 瀏覽器實測，中英文 |
| 刪除實體                                 | 兩筆三元組用到它，草稿也是它 | 刪除                                                           | 兩筆一起刪、說明筆數、草稿那一格清空                | 瀏覽器實測，中英文 |
| 評分                                     | 還沒評分                     | 拖曳；鍵入 3.4、9                                              | 三處相同；3.4 原樣；變成 5                          | 瀏覽器實測         |
| 自由文本                                 | 上限 20                      | 鍵入 21 個字；用輸入法選字時超過                               | 停在 20；選字途中不截，選完才截                     | 瀏覽器實測         |
| 勾「無法判定」                           | 已作答                       | 實體；關係；評分；自由文本                                     | 兩份都清空；只清空三元組；標籤是「—」；只停用作答框 | 瀏覽器實測、測試   |
| 換筆、切頁籤、重新整理                   | 已作答                       | 換到下一筆再回來                                               | 清掉，沒有詢問                                      | 瀏覽器實測         |
| 換語言、改視窗大小、收合右欄、斷線再連線 | 已作答                       | 五種寬度來回；新語言的讀取是 `500`                             | 內容都在，卡片沒有重新掛載                          | 瀏覽器實測         |
| 開啟                                     | 預填不合法                   | 相交、超出、起訖相同、不認得的標籤、太多、太長、超出範圍的分數 | 不帶入並說明，不合設定的整頁一句                    | 瀏覽器實測，中英文 |

### 瀏覽器實測

- **還沒有儲存說得清楚**：題目與標記卡之間（沒有題目卡時在標記卡上面）一直有那一句，中英文都看過；畫面上沒有「儲存草稿」「送出標記」或自動儲存的字
- **沒有送出任何東西**：八種都作答一次，期間沒有任何對平台的請求。網址沒有變，瀏覽器儲存裡只有工作頁籤，沒有作答的內容
- **文字**：由五個部分組成的家庭表情、`e` 加重音符號、膚色、阿拉伯文與希伯來文、3,000 個字母的長字、換行。滑鼠正反兩個方向與鍵盤，每一筆的起訖都和依字元切出來的相同
- **朗讀**：圈選、新增、刪除各一句，例如「已刪除 ORG「台積電」，共 2 筆；已一併刪除用到它的 2 筆三元組」。刪除後焦點在下一列的「刪除」；按「新增」後焦點留在「新增」
- **降級環境**：拿掉 `Intl.Segmenter` 之後有一行手感說明，中英文都對，圈到哪裡就是哪裡，沒有對齊
- **只用鍵盤**：標記卡裡每一個控制項都停得到、都看得到焦點框；方向鍵、`Shift`、`Esc`、`Enter` 照說明；`Alt` 加右方向鍵換筆，標記不會帶過去；選擇器與滑桿也能只用鍵盤，移除最後一個標籤後焦點回到觸發鈕
- **手指**：用瀏覽器裝置模式的長按，由瀏覽器自己選字。長按後停住才算選好；選了類型再長按會直接建立；刪掉之後在同一個位置再長按會再建立一筆（`a7ba43774` 修的）
- **WebKit**：滑鼠兩個方向、鍵盤、三元組、滑桿都正常；手指停住、再調整會換掉、第二段是新的一筆也正常。WebKit 的手指選取由程式設定
- **寬度與外觀**：1440、1024、768、375，淺色與深色，六個任務共 48 種，整頁沒有左右捲動，沒有東西超出卡片；40 個字母的標籤、實體類型、關係類型、維度與項目名稱都折行
- **內容只當文字**：標籤名稱、題目與背景參考是 `<img src=x onerror=alert(1)>` 加網址時逐字顯示，沒有圖片、連結或對話框
- **錯誤**：除了登入前的 `401` 與換頁時取消的請求，沒有失敗的請求，也沒有 JavaScript 錯誤

大量資料（主機忙碌，負載約 17）：

| 做什麼                          |           時間 |
| :------------------------------ | -------------: |
| 打開 200,000 字、5,000 個標記   |         1.9 秒 |
| 在上面圈一段；點類型建立        | 0.5 秒；0.2 秒 |
| 把 5,001 列都捲出來之後刪除一列 |         4.7 秒 |
| 打開 32,000 筆有內容的三元組    |         2.0 秒 |

38,834 筆是只有空字串的極端資料，本次只由平台那一半量過。清單先畫 200 列，捲到底再畫 200 列。

新增任務與任務詳情的標記設定：文字和搬移之前逐字相同（`index.test.ts`），旅程在 CI 通過，樣式見下一節。

### 畫面對照

原型一律是 `annotation/annotation-workspace#role-annotator`，任務照 `ui-design.md` §版面與控制項對照。數字是像素，以 `getBoundingClientRect` 量。

| 區塊         | 原型任務 | 視窗寬度             | 畫面狀態             | 預期                                                 | 實際                                                                                                      | 結果                                       |
| :----------- | :------- | :------------------- | :------------------- | :--------------------------------------------------- | :-------------------------------------------------------------------------------------------------------- | :----------------------------------------- |
| 中欄         | T001     | 1470、390            | 已載入               | 題目卡、那一句、標記卡依序往下、同寬，沒有儲存與送出 | 1470：左右都是 520 到 1130，上緣 154、273、357；390：24 到 366，上緣 181、300、405                        | 已核可例外 W1（維護者 2026-12-24）         |
| 中欄         | T010     | 1470、390            | 已載入               | 沒有題目卡                                           | 0 張                                                                                                      | 相符                                       |
| 中欄         | T009     | 1470、390            | 已載入               | 背景參考在自由文本那一塊，整頁一張                   | 1 張                                                                                                      | 相符                                       |
| 標記卡       | T019     | 1470、390            | 沒有預填             | 塊與塊之間有空隙，沒有橫線，整合預覽沒有框           | 間隔都是 24，橫線 0，框線 0                                                                               | 已核可例外 W12（維護者 2026-12-24）        |
| 題目，配對   | T011     | 1470                 | 已載入               | 兩欄等寬、上緣對齊                                   | `annotation-answering-layout.spec.ts` 量 1440、1024                                                       | 已核可例外 W11（維護者 2026-12-24）        |
| 題目，配對   | T011     | 390、375             | 已載入               | 上下排，不左右滑                                     | 同上，量 768、375                                                                                         | 相符                                       |
| 單選標籤     | T001     | 1470、390            | 已選                 | 三顆靠左、放不下換行；按另一顆，第一顆變回沒選       | 1470 同一列，左緣 545、664、778；390 第三顆換行，左緣 49                                                  | 相符；E1                                   |
| 無法判定     | T001     | 1470、390            | 已勾                 | 靠左；標籤沒有一顆是選的                             | 左緣和標籤鈕相同；選中的只有它自己                                                                        | 相符；E1、E2                               |
| 多選階層標籤 | T002     | 1470、390            | 已選 3 個            | 已選的在上、觸發鈕、上限句依序往下，只寫節點名稱     | 1470 上緣 419、453、497；`joy`、`surprise`、`neutral`                                                     | 已核可例外 W5（維護者 2026-12-24）；E3     |
| 選擇器       | T002     | 1470、390            | 展開                 | 和觸發鈕同寬，蓋住「無法判定」；再按觸發鈕就關       | 1470 都是 545 到 1105，493 到 774 蓋住 527 到 567；390 都是 49 到 341，541 到 882 蓋住 575 到 615；關得掉 | 相符；E3                                   |
| 評分         | T013     | 1470、390            | 尚未評分             | 小標在分數標籤右邊，不碰到數字框；數字框靠右         | 1470：標籤 788 到 818、小標從 824、數字框 1037 到 1105；390：158 到 188、194 到 265、273 到 341           | 已核可例外 W6（維護者 2026-12-24）；E3     |
| 評分         | T004     | 1470、390            | 已評分               | 小標消失，三處同一個數                               | 都是 7                                                                                                    | 相符                                       |
| 序列標註     | T006     | 1470、390            | 有預填               | 徽章與文字在左，位置與「刪除」在右                   | 1470：徽章 555、文字 603、位置 1005、刪除 1056 到 1095；390：59、107、241、292 到 331                     | 已核可例外 W10（維護者 2026-12-24）；E1–E3 |
| 序列標註     | T006     | 1470、390            | 在標記上按兩下       | 原文下方一則紅色說明；那一筆有虛線外框               | 說明在原文下 34（1470）與 52（390），虛線框是「台積電」；中間是手感說明的位置                             | 已核可例外 W8、W14（維護者 2026-12-24）    |
| 關係識別     | T008     | 1470、390            | 有預填               | 沒有實體類型與清單；只有 `E1/Arg1` 可按              | 其他四顆都停用；0 個                                                                                      | 已核可例外 W9（維護者 2026-12-24）；E1–E3  |
| 整合區塊     | T010     | 1470、390            | 已載入               | 兩顆「無法判定」並排，390 上下排                     | 1470 上緣都是 859；390 是 1094 與 1141                                                                    | 相符                                       |
| 整合區塊     | T010     | 1440                 | 刪除用到的實體       | 一起刪並寫出筆數，焦點在下一列的「刪除」             | 相符                                                                                                      | 已核可例外 W13（維護者 2026-12-24）        |
| 自由文本     | T009     | 1470、390            | 有預填               | 作答框和內容同寬；字數在右下                         | 545 到 1105；字數 `6 / 20` 右緣 1105；390 都是 341                                                        | 已核可例外 W7（維護者 2026-12-24）；E3     |
| 很長的標籤   | 原型沒有 | 1440、1024、768、375 | 40 個字母            | 都不超出卡片，不左右滑                               | 超出 0 個，多出的寬度 0                                                                                   | 相符                                       |
| 原文         | T006     | 1440、375            | 用鍵盤               | 焦點框、游標、說明一行；`Enter` 後待選留著           | 相符                                                                                                      | 已核可例外 W14（維護者 2026-12-24）        |
| 沒帶入的清單 | 原型沒有 | 1440、375            | 三種輸出類型都有不符 | 標記卡最上面只有一句，數字加起來                     | 「有 4 個預標記和任務設定不符，未帶入」，一次                                                             | 已核可例外 W3（維護者 2026-12-24）         |

`node scripts/compare-prototype-impl.mjs openspec/changes/annotation-answering/style-map.json --frontend http://localhost:5279`：

```text
compare-prototype-impl: openspec/changes/annotation-answering/style-map.json, design/prototype -> http://localhost:5279
DATA 單選標籤 1470 › 較大標籤鈕 [light, dark] border-color: no difference
DATA 單選標籤 1470 › 較大標籤鈕 [light, dark] color: no difference
DATA 單選標籤 1470 › 較大標籤鈕圓點 [light, dark] border-color: no difference
DATA 單選標籤 1470 › 較大標籤鈕圓點 [light, dark] color: no difference
DATA 單選標籤 1470 › 較大標籤鈕（已選） [light, dark] border-color: no difference
DATA 單選標籤 1470 › 較大標籤鈕（已選） [light, dark] background-color: no difference
DATA 單選標籤 390 › 較大標籤鈕（手機） [light, dark] border-color: no difference
DATA 單選標籤 390 › 較大標籤鈕（手機） [light, dark] color: no difference
DATA 單選標籤 390 › 較大標籤鈕圓點（手機） [light, dark] border-color: no difference
DATA 單選標籤 390 › 較大標籤鈕圓點（手機） [light, dark] color: no difference
DATA 單選標籤 390 › 較大標籤鈕（已選）（手機） [light, dark] border-color: no difference
DATA 單選標籤 390 › 較大標籤鈕（已選）（手機） [light, dark] background-color: no difference
DATA 序列標註 1470 › 標籤鈕 [light, dark] border-color: no difference
DATA 序列標註 1470 › 標籤鈕 [light, dark] color: no difference
DATA 序列標註 1470 › 清單類型徽章 [light] background-color: rgb(14 165 233) -> rgb(236 72 153)
DATA 序列標註 1470 › 清單類型徽章 [dark] background-color: rgb(56 189 248) -> rgb(244 114 182)
EXCEPTION E1 單選標籤 1470 › 較大標籤鈕 [light, dark] font-size: 13.6px -> 14px
EXCEPTION E1 單選標籤 1470 › 較大標籤鈕圓點 [light, dark] font-size: 13.6px -> 14px
EXCEPTION E1 單選標籤 1470 › 較大標籤鈕（已選） [light, dark] font-size: 13.6px -> 14px
EXCEPTION E1 單選標籤 1470 › 無法判定鈕 [light, dark] font-size: 12.8px -> 13px
EXCEPTION E2 單選標籤 1470 › 無法判定方框 [light, dark] border-radius: 3px -> 4px
EXCEPTION E1 單選標籤 1470 › 無法判定方框 [light, dark] font-size: 10px -> 13px
EXCEPTION E1 單選標籤 390 › 較大標籤鈕（手機） [light, dark] font-size: 13.6px -> 14px
EXCEPTION E1 單選標籤 390 › 較大標籤鈕圓點（手機） [light, dark] font-size: 13.6px -> 14px
EXCEPTION E1 單選標籤 390 › 較大標籤鈕（已選）（手機） [light, dark] font-size: 13.6px -> 14px
EXCEPTION E1 單選標籤 390 › 無法判定鈕（手機） [light, dark] font-size: 12.8px -> 13px
EXCEPTION E2 單選標籤 390 › 無法判定方框（手機） [light, dark] border-radius: 3px -> 4px
EXCEPTION E1 單選標籤 390 › 無法判定方框（手機） [light, dark] font-size: 10px -> 13px
EXCEPTION E1 單選標籤 已勾無法判定 1470 › 無法判定鈕（已勾） [light, dark] font-size: 12.8px -> 13px
EXCEPTION E2 單選標籤 已勾無法判定 1470 › 無法判定方框（已勾） [light, dark] border-radius: 3px -> 4px
EXCEPTION E1 單選標籤 已勾無法判定 1470 › 無法判定方框（已勾） [light, dark] font-size: 10px -> 13px
EXCEPTION W5 多選階層標籤 達上限 1470 › 已選標籤 [light, dark] padding: 5px 9px -> 2px 2px 2px 10px
EXCEPTION W5 多選階層標籤 達上限 1470 › 已選標籤 [light] border-color: rgb(169 173 240) -> rgb(99 102 241 / 0.45)
EXCEPTION W5 多選階層標籤 達上限 1470 › 已選標籤 [dark] border-color: rgb(81 86 141) -> rgb(129 140 248 / 0.45)
EXCEPTION W5 多選階層標籤 達上限 1470 › 選擇器觸發鈕 [light, dark] padding: 9px 12px -> 0px 12px
EXCEPTION E3 多選階層標籤 達上限 1470 › 可選數量上限提示 [light] color: no difference
EXCEPTION E3 多選階層標籤 達上限 1470 › 可選數量上限提示 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E3 多選階層標籤 展開 390 › 選擇器裡的上限提示 [light] color: no difference
EXCEPTION E3 多選階層標籤 展開 390 › 選擇器裡的上限提示 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION W6 單一維度評分 1470 › 分數輸入框 [light] background-color: no difference
EXCEPTION W6 單一維度評分 1470 › 分數輸入框 [dark] background-color: rgb(11 11 18) -> rgb(22 22 31)
EXCEPTION E3 多維度評分 尚未評分 1470 › 滑桿的下限 [light] color: no difference
EXCEPTION E3 多維度評分 尚未評分 1470 › 滑桿的下限 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E3 多維度評分 尚未評分 1470 › 「尚未評分」小標 [light] color: no difference
EXCEPTION E3 多維度評分 尚未評分 1470 › 「尚未評分」小標 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E2 序列標註 1470 › 標籤鈕 [light, dark] border-radius: 6px -> 8px
EXCEPTION E2 序列標註 1470 › 清單列 [light, dark] border-radius: 6px -> 8px
EXCEPTION E1 序列標註 1470 › 清單列 [light, dark] font-size: 13.6px -> 14px
EXCEPTION E1 序列標註 1470 › 清單類型徽章 [light, dark] font-size: 11.2px -> 12px
EXCEPTION E3 序列標註 1470 › 清單位置 [light] color: no difference
EXCEPTION E3 序列標註 1470 › 清單位置 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E1 序列標註 1470 › 清單刪除鈕 [light, dark] font-size: 11.2px -> 12px
EXCEPTION W8 序列標註 相交被拒 1470 › 相交的拒絕提示 [light, dark] font-size: 13px -> 14px
EXCEPTION W8 序列標註 相交被拒 1470 › 相交的拒絕提示 [light, dark] padding: 10px 12px -> 12px 16px
EXCEPTION E3 關係識別 1470 › E1 欄位（目前） [light] color: no difference
EXCEPTION E3 關係識別 1470 › E1 欄位（目前） [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E3 關係識別 1470 › Rel 欄位（空的） [light] color: no difference
EXCEPTION E3 關係識別 1470 › Rel 欄位（空的） [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E2 關係識別 1470 › 步驟鈕（可按） [light, dark] border-radius: 6px -> 8px
EXCEPTION E1 關係識別 1470 › 步驟鈕（可按） [light, dark] font-size: 12.8px -> 13px
EXCEPTION E2 關係識別 1470 › 步驟鈕（停用） [light, dark] border-radius: 6px -> 8px
EXCEPTION E1 關係識別 1470 › 步驟鈕（停用） [light, dark] font-size: 12.8px -> 13px
EXCEPTION E3 關係識別 1470 › 步驟鈕（停用） [light] color: no difference
EXCEPTION E3 關係識別 1470 › 步驟鈕（停用） [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E1 關係識別 1470 › 類型鈕 [light, dark] font-size: 11.2px -> 12px
EXCEPTION E1 關係識別 1470 › 三元組刪除鈕 [light, dark] font-size: 11.2px -> 12px
EXCEPTION W7 自由文本 1470 › 作答框 [light, dark] font-size: 16px -> 14px
EXCEPTION W7 自由文本 1470 › 作答框 [light, dark] border-width: 1px -> 1.5px
EXCEPTION W7 自由文本 1470 › 作答框 [light, dark] padding: 12px 16px -> 10px 12px
EXCEPTION W7 自由文本 1470 › 作答框 [light] background-color: rgb(245 243 255) -> rgb(255 255 255)
EXCEPTION W7 自由文本 1470 › 作答框 [dark] background-color: rgb(11 11 18) -> rgb(22 22 31)
EXCEPTION E3 自由文本 1470 › 字數 [light] color: no difference
EXCEPTION E3 自由文本 1470 › 字數 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION W11 配對題目 1470 › 配對小標 [light, dark] font-size: 16px -> 12px
EXCEPTION W11 配對題目 1470 › 配對小標 [light, dark] font-weight: 400 -> 600
EXCEPTION W11 配對題目 1470 › 配對小標 [light] color: rgb(30 27 75) -> rgb(94 107 127)
EXCEPTION W11 配對題目 1470 › 配對小標 [dark] color: rgb(226 232 240) -> rgb(156 163 175)
EXCEPTION W11 配對題目 1470 › 配對文字 [light, dark] font-size: 16px -> 14px
refused, not on this machine: https://fonts.googleapis.com
not compared: text content, DATA (colours that come with the task), EXCEPTION (rows of ui-design.md)
TOTAL: 57 element(s), 0 difference(s), 16 data colour(s), 62 exception(s), 0 error(s)
EXIT 0
```

新增任務與任務詳情的共用控制項，以兩份歸檔的對照檔各重跑一次，都沒有未登記的差異，結束碼 0：

- `2026-12-22-label-preview-prototype-styles`：27 個元素、0 個差異、0 個錯誤。範例任務的單一標籤沒有開放「無法判定」，先在設定頁開啟再量
- `2026-12-23-preview-remaining-styles`：50 個元素、0 個差異、0 個錯誤

### 待維護者確認

W1 到 W15 逐一看過，頁面上的就是登記的樣子，都不擋結論。維護者已於 2026-12-24 全部接受，畫面維持現狀，見[裁定](https://github.com/label-suite/label-suite/issues/1400#issuecomment-8013325330)。W1 是過渡的差異：#1317 做好儲存之後這一句就拿掉。待確認單是 #1400。

| 編號 | 區塊                   | 與原型的差異           | 看到的結果與量測值（原型／實作）                                                                                                                                                    | 狀態                                                 |
| :--- | :--------------------- | :--------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------- |
| W1   | 還不能儲存那一句       | 原型沒有               | 在題目卡與標記卡之間，中英文都對                                                                                                                                                    | 已核可例外（維護者 2026-12-24）；過渡，由 #1317 拿掉 |
| W2   | 沒有可以連的實體       | 原型沒有               | 空清單的那一筆原文上方有那一則；有實體的那一筆沒有                                                                                                                                  | 已核可例外（維護者 2026-12-24）                      |
| W3   | 沒帶入的清單           | 原型照樣帶入           | 標記卡最上面一句，個數算過相同（4 與 2）                                                                                                                                            | 已核可例外（維護者 2026-12-24）                      |
| W4   | 重複的三元組           | 原型可以重複新增       | 不新增，寫「這一筆已經在清單裡」；改類型變成重複時也不改                                                                                                                            | 已核可例外（維護者 2026-12-24）                      |
| W5   | 已選標籤、選擇器觸發鈕 | 內距與框色             | 觸發鈕內距 9px 12px／0 12px，實作高 36；已選標籤 5px 9px／2px 2px 2px 10px，框色淺色 `rgb(169 173 240)`／`rgb(99 102 241 / 0.45)`、深色 `rgb(81 86 141)`／`rgb(129 140 248 / 0.45)` | 已核可例外（維護者 2026-12-24）                      |
| W6   | 分數輸入框             | 深色的底               | 淺色相同；深色 `rgb(11 11 18)`／`rgb(22 22 31)`                                                                                                                                     | 已核可例外（維護者 2026-12-24）                      |
| W7   | 作答框                 | 字級、框、內距與底     | 16px／14px；1px／1.5px；12px 16px／10px 12px；底淺色 `rgb(245 243 255)`／`rgb(255 255 255)`、深色 `rgb(11 11 18)`／`rgb(22 22 31)`                                                  | 已核可例外（維護者 2026-12-24）                      |
| W8   | 相交的拒絕提示         | 字級與內距             | 13px／14px；10px 12px／12px 16px                                                                                                                                                    | 已核可例外（維護者 2026-12-24）                      |
| W9   | 既有實體的高亮         | 原型照類型上色         | 一律主色                                                                                                                                                                            | 已核可例外（維護者 2026-12-24）                      |
| W10  | 已標記清單的順序       | 原型照位置排           | 照加入的先後，剛加的在最後                                                                                                                                                          | 已核可例外（維護者 2026-12-24）                      |
| W11  | 配對小標、配對文字     | 字級、粗細與顏色       | 小標 16px、400／12px、600，顏色淺色 `rgb(30 27 75)`／`rgb(94 107 127)`、深色 `rgb(226 232 240)`／`rgb(156 163 175)`；內容 16px／14px                                                | 已核可例外（維護者 2026-12-24）                      |
| W12  | 塊與塊之間             | 原型沒有空隙           | 24px                                                                                                                                                                                | 已核可例外（維護者 2026-12-24）                      |
| W13  | 刪除實體               | 原型不說明             | 寫出幾筆，也朗讀                                                                                                                                                                    | 已核可例外（維護者 2026-12-24）                      |
| W14  | 原文的鍵盤與手指圈選   | 原型只有滑鼠           | 游標、說明、手指停住與再調整都有；有滑鼠的裝置上，原文下面留著一行的位置                                                                                                            | 已核可例外（維護者 2026-12-24）                      |
| W15  | 再圈一次已標的實體     | 原型在選定類型時會拒絕 | 完全相同時只當成選取，沒有紅字，選定的類型不變                                                                                                                                      | 已核可例外（維護者 2026-12-24）                      |

W5 到 W8、W11 的數值來自上面的樣式腳本。依 F6 補寫的字（中英文見 `ui-design.md` §字面 的 N5、N7、N8、N9）由主 session 合併後給維護者看。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                 | 結果 |
| :----------------- | :--------------------------------------- | :--- |
| 5 任務設定驅動     | 虛構的輸出類型從設定走到作答             | 通過 |
| 6 測試集答案不外露 | 只差受保護內容的任務逐位元組比對；找記號 | 通過 |

**規則 5**

- 另一份後端只改三個設定檔（`output_types.json`、`output_settings.json`、`creation_options.json`），加上虛構的輸出類型 `made_up_marks`，程式一行都沒有改。以 HTTP 走完建立、匯入、設定、發布、讀取：外框描述得出它，題目帶得進預填，順序照任務設定。它和序列標註收同一種形狀，兩種都選時就都不預填
- `task/test_workspace_new_output_type.py`、`lint/test_answering_no_type_names.py` 通過；在 `prefill_sources.py` 寫一個輸出類型的名稱，檢查就會失敗（規則破壞 34）
- 畫面：`annotation-card.test.tsx` 的「多一種輸出類型不必改程式」給一種虛構的類型，照順序排出、帶得進預填、可以作答；用哪一種控制項只有 `output-controls.tsx` 一張表

**規則 6**

| 驗什麼                   | 怎麼驗                                                                                                                                                                                                                     | 結果                                                                                                        |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------- |
| 只差受保護內容，回應相同 | 每一種輸出類型各三個任務，公開內容相同：沒有受保護欄位；有答案、切分、個資；答案換成清單而且有的沒有、切分換一種、個資換成物件。外框與每一筆，中文與英文，只換掉識別碼、時間與追蹤編號，逐位元組比本文與標頭（含內容長度） | 八種都相同                                                                                                  |
| 大的任務也相同           | 260 筆、兩個檔案、五種輸出類型，實體用宣告的背景欄位，三種受保護內容；標記員各 173 筆，三邊都有的那些逐筆比                                                                                                                | 相同（SQLite 比了 81 筆、PostgreSQL 73 筆）；每一筆的幾種預填也相同                                         |
| 沒有預填時看不出原因     | 題目相同的 20 個任務，分四組：單選 10 種原因（沒有輸出欄位、形狀不符、都是空清單、五種缺法、混用、兩欄對一種）、實體 6 種（含宣告的欄位是輸出、沒有用途、不存在、受保護）、兩種輸出 2 種、物件陣列 2 種                    | 同一組的本文、標頭、外框都逐位元組相同                                                                      |
| 送出的 SQL 也相同        | 同上，記下每一句。有預填、沒有預填、每一種原因都是同樣的句子（SQLite 12 句，含開關唯讀的兩句 `PRAGMA`；PostgreSQL 10 句）                                                                                                  | 相同                                                                                                        |
| 不碰受保護的那一半       | 兩種資料庫約 6,200 次工作區讀取的全部 SQL 與參數                                                                                                                                                                           | 沒有一句提到 `dataset_item_private`、`classification_manifest`、受保護或沒有用途的欄位                      |
| 回應、標頭、錯誤         | 標記員與兼任審核員的人收到的全部工作區回應，找答案、切分、個資、沒有用途的欄位（名稱與值）、來源欄位的名稱、審查依據、檔名與審核員的說明                                                                                   | 都沒有。宣告的背景欄位只在 `fields` 出現一次名稱，它本來就是題目                                            |
| 紀錄檔                   | 服務以 `DEBUG` 執行，找同一批記號                                                                                                                                                                                          | 兩種資料庫都是 0 次                                                                                         |
| 升級前的資料集           | 由舊版升級的任務和「沒有輸出欄位」的新任務比                                                                                                                                                                               | 逐位元組相同                                                                                                |
| 產生的 client            | `frontend/src/api/generated/`                                                                                                                                                                                              | 沒有整欄的事實、宣告的預填欄位或受保護欄位的名稱；只有建立任務本來就有的列舉值 `sensitive_fields_protected` |
| 公開的前端程式           | `pnpm --filter frontend build` 的 `dist/`，找測試記號、內部欄位名稱、`faker`、`msw`                                                                                                                                        | 都沒有                                                                                                      |

畫面那一半：`annotation-answering-prefill.spec.ts` 以標記員作答，頁面、網址、瀏覽器儲存與每一個回應都找不到受保護欄位的記號，而且找得到公開的記號。沒帶入的說明只有位置與個數，不寫標籤與文字。

#### 和新增任務的對應

以同一套規則隨機產生 5,997 個案例（1 到 3 個檔案、1 到 3 欄、混入缺值、各種空白字元、壞掉的內容），平台的 Python 算一次，新增任務的 TypeScript 算一次（用 `prefill-source-cases.test.ts` 的同一組函式）：

- 每一欄的形狀、每一筆都有值，兩邊全部相同
- 由哪一欄預填：只有「同一個標籤出現在不同上層之下」的 263 例不同。新增任務當成資料錯誤、擋下一步；平台照樣預填。`system-design.md` §整份資料集的事實 寫了這個不同，但 spec `annotation-prefill` 寫「唯一的例外是沒有位置的三元組」，`5a0318000` 已把 spec 改成寫出兩種

#### 平台的規則

一次改壞一條，看負責的測試變紅，再放回去；做完 `git diff` 是空的。編號是上面表裡用的。

| #   | 改壞什麼                                 | 紅了幾則   | 其中一則                                                                                   |
| :-- | :--------------------------------------- | :--------- | :----------------------------------------------------------------------------------------- |
| 0   | 設定不完整時不讀整欄的事實（少一句查詢） | 1          | `test_without_a_prefill_nothing_says_why`                                                  |
| 1   | 匯入時連受保護的欄位一起算               | 6          | `test_a_file_without_records_has_no_column_in_its_facts`                                   |
| 2   | 受保護的一筆沒有答案，也讓整欄算成缺值   | 1          | `test_nothing_of_a_protected_column_is_in_the_facts`                                       |
| 3   | 宣告的欄位不看用途                       | 5          | `test_a_declared_column_that_may_not_be_used_leaves_nothing[output-facts0]`                |
| 4   | 宣告的欄位不能用時退回輸出欄位           | 8          | `test_a_declared_column_that_may_not_be_used_leaves_nothing[-None]`                        |
| 5   | 物件陣列沒有宣告也用輸出欄位             | 4          | `test_an_input_of_objects_needs_a_declared_column[text]`                                   |
| 6   | 一欄對到兩種時給第一種                   | 3          | `test_every_shared_case_has_the_expected_sources[oneColumnTwoTypes]`                       |
| 7   | 兩欄對到一種時用第一欄                   | 4          | `test_every_shared_case_has_the_expected_sources[twoColumnsOneType]`                       |
| 8   | 少一筆照樣預填                           | 12         |                                                                                            |
| 9   | 設定不完整時留下好的那幾種               | 40         | `test_a_required_setting_that_is_not_there_leaves_nothing[missing-single_dimension-step]`  |
| 10  | 最小值等於最大值也算可以                 | 1          | `test_a_dimension_nobody_can_score_is_a_gap[change0]`                                      |
| 11  | 設定連沒登錄的鍵一起給                   | 9          | `test_only_declared_settings_get_out[single_label]`                                        |
| 12  | 允許無法判定不經 keep_always_on          | 4          | `test_bypass_is_on_where_it_cannot_be_turned_off[sequence_tagging]`                        |
| 13  | 略過沒有算過的舊檔案                     | 3          | `test_one_file_that_was_never_counted_leaves_the_whole_version_without_facts[1]`           |
| 14  | 零筆的檔案也要算                         | 2          | `test_a_file_without_records_does_not_count`                                               |
| 15  | 有一個檔案沒有那一欄也算完整             | 1          | `test_a_column_a_whole_file_lacks_is_not_complete`                                         |
| 16  | 草稿的版本也讀得到事實                   | 1          | `test_only_a_sealed_version_has_facts`                                                     |
| 17  | 只認小數，整數不是分數                   | 29         | `test_every_shared_case_has_the_expected_facts[number]`                                    |
| 18  | 讀回的數字留著文字                       | 7          |                                                                                            |
| 19  | 空清單當成沒有值                         | 10         | `test_every_shared_case_has_the_expected_facts[someEmptyLists]`                            |
| 20  | 空清單的那一筆不給那一種                 | 6          | `test_an_empty_list_is_a_value_with_nothing_in_it`                                         |
| 21  | 三元組裡的空字串不算                     | **沒有紅** |                                                                                            |
| 22  | 文字去掉 NUL                             | **沒有紅** |                                                                                            |
| 23  | 多的子欄位照給                           | 2          | `test_fields_a_shape_does_not_have_are_left_out`                                           |
| 24  | 存著的值不對時當成沒有預填               | 3          | `test_a_value_that_is_not_what_was_counted_is_an_error_without_content["CANARY-value"]`    |
| 25  | 把沒有拿來預填的輸出欄位也點名           | **沒有紅** |                                                                                            |
| 26  | 改成受保護後事實還在                     | 1          | `test_a_column_that_becomes_protected_leaves_the_facts[True]`                              |
| 27  | 定版不核對事實                           | 3          | `test_facts_that_do_not_fit_the_classification_are_not_sealed[a protected one]`            |
| 28  | 保留的檔案沒有帶著事實                   | 1          | `test_a_kept_file_keeps_its_facts[True]`                                                   |
| 30  | 換檔時丟掉宣告                           | 1          | `test_the_declaration_is_there_after_every_save`                                           |
| 31  | 不看那一筆是不是自己的                   | 1          | `test_what_is_not_ones_own_is_the_same_not_found`                                          |
| 32  | 排除的作業也算                           | 2          | `test_what_is_not_ones_own_is_the_same_not_found`                                          |
| 33  | 不看任務角色是不是標記員                 | **沒有紅** |                                                                                            |
| 34  | 題目依輸出類型的名稱判斷                 | 1          | `test_the_back_end_spells_out_no_output_type[backend/app/modules/task/prefill_sources.py]` |
| 35  | 清單漏列 column_facts 的讀取             | 46         | `test_every_file_that_reads_content_is_listed`                                             |
| 36  | 遷移在 SQLite 重建資料表                 | 3          | `test_the_column_goes_and_comes_back_empty`                                                |
| 38  | 存標記設定與抽樣時丟掉宣告               | 1          | `test_the_declaration_is_there_after_every_save`                                           |
| 39  | 存基本資料時丟掉宣告                     | 1          | `test_the_declaration_is_there_after_every_save`                                           |
| 40  | 整欄的事實在 PostgreSQL 存成 jsonb       | 1          | `test_names_that_jsonb_refuses_are_stored`                                                 |

做了 39 條，35 條變紅（29 要改的地方有兩處，拆成 38、39；沒有 37）。沒有紅的四條：21、22、25 由 `5c90090ed` 補了測試，見[缺陷](#缺陷)；33 是因為前面還有一關（`core/authz.py`）擋著，只拿掉其中一關時 77 則都通過，兩關都拿掉就有 2 則變紅。

#### 畫面的規則

在 `48daff6eb` 做的（視窗大小與失去角色兩條在 `5a0318000`），每一條都放回去，做完工作目錄是乾淨的。

| 改壞什麼                             | 紅了幾則 | 其中一則                                      |
| :----------------------------------- | -------: | :-------------------------------------------- |
| 字元改成索引，換算一個位置           |       17 | S114 自由文本的順序與計數                     |
| 字元改成索引，一次換算很多位置       |        4 | `indexesOf gives what positionToIndex gives`  |
| 預填重讀後再帶入一次                 |        2 | 重新讀取的預填不再帶入                        |
| 預填在 `use-item-answer` 裡重讀      |        1 | 重新讀取不蓋掉已改的                          |
| 作答帶到下一筆                       |        2 | 會清掉的：`another item and back`             |
| 作答帶到別的頁籤再回來               |       12 | 會清掉的：`another tab and back`              |
| 設定改了仍留著舊的作答               |        1 | 設定改了就重新開始                            |
| 換語言就清掉                         |        1 | 設定改了就重新開始：只有名稱不同              |
| 新語言的外框讀取失敗就清掉           |        2 | 換語言後外框讀取失敗                          |
| 畫出來的題目重讀失敗就清掉           |        4 | 先讀好的下一筆自己的讀取失敗                  |
| 收合右欄就清掉                       |        1 | 不會清掉的：`hiding the guidelines`           |
| 改變視窗大小就清掉                   |        1 | 不會清掉的：`another window size`             |
| 失去角色後仍留著                     |       20 | 失去角色時整塊換掉                            |
| 允許相交                             |       28 | S318                                          |
| 相鄰也算相交                         |       13 | S319、S97                                     |
| 配對的兩段互相比                     |        3 | S292                                          |
| 刪除實體不刪三元組                   |        2 | S109                                          |
| 同一段還有別的實體時也刪             |        1 | `another entity on the same place keeps them` |
| 輸入法選字途中就截                   |        1 | `cuts nothing while an input method composes` |
| 實體的「無法判定」不清三元組         |        2 | 整合時兩個勾選                                |
| 關係的「無法判定」連實體一起清       |        2 | 整合時兩個勾選                                |
| 手指再調整時多一筆                   |        4 | 選好之後再調整就換掉那一筆                    |
| 手指跨兩段不取消                     |        1 | 手指停住就算選好                              |
| 新增任務拿到工作區的「不允許相交」等 |        1 | 完全相同的實體再圈一次不新增                  |
| 新增任務拿到工作區的上限句與展開方式 |        2 | 階層選擇器 手機 390                           |
| 新增任務拿到工作區的鍵盤與手指圈選   |    **0** | 見[缺陷](#缺陷) T4                            |

### 數字

量的是 `ed45b3757` 前後的程式；匯入與預填那幾個檔案和 `48daff6eb` 相同（逐檔比過），之後只合併了 `main` 的登入與保存期限。後端限 2 顆 CPU、1 GB。每一種三輪，取最高的。**主機不是閒置的**：量的時候負載在 4 到 142 之間，所以時間偏高，不利的一邊仍在上限內。

#### 匯入（`tasks.md` 2.5）

| 案例                          | 部署 | 讀檔（秒）前／後／上限 | 寫入（秒）前／後／上限 | 整個請求（秒）前／後／上限 | 記憶體（MB）前／後／上限 |
| :---------------------------- | :--- | :--------------------- | :--------------------- | :------------------------- | :----------------------- |
| 20 萬筆、371 MB               | Lite | 10.0／9.9／30          | 32.2／32.9／50         | 48.6／45.9／150            | 205／204／256            |
| 20 萬筆、371 MB               | 正式 | 8.7／17.2／30          | 25.2／47.6／60         | 38.0／78.3／150            | 185／186／256            |
| 1,000 欄、400 MB              | Lite | 32.4／41.0／90         | 9.0／15.4／50          | 47.8／69.6／150            | 181／178／256            |
| 1,000 欄、400 MB              | 正式 | 36.4／39.1／90         | 22.5／18.8／60         | 62.7／66.6／150            | 159／160／256            |
| 每筆 1 MiB 都是三元組、200 MB | Lite | 33.8／45.0／90         | 3.6／3.2／50           | 40.3／56.7／150            | 191／192／256            |
| 每筆 1 MiB 都是三元組、200 MB | 正式 | 81.0／37.3／90         | 6.1／5.0／60           | 94.6／46.0／150            | 180／185／256            |
| 三個同時、各 60 MB            | Lite | 2.7／7.9               | 7.7／12.4              | 19.3／46.9／150            | 244／261／400            |
| 三個同時、各 60 MB            | 正式 | 4.6／5.1               | 12.2／6.4              | 24.9／17.2／150            | 234／228／400            |

#1199 當時的數字：20 萬筆讀檔 10.4／15.7 秒、整個請求 39.7／59.0 秒、記憶體 197／175 MB；三個同時 238／227 MB（Lite／正式）。每一輪都是 `OK: every limit holds`、結束碼 0。正式那一組另有一次在負載 137 時還沒量到數字就停了（結束碼 3），沒有算進三輪，之後補了一輪。

#### 開一筆 1 MiB 的預填（`tasks.md` 4.4）

| 案例               | 部署 | 資料集     | 回應（位元組） | 三元組     | 秒                      | 記憶體（MB） |
| :----------------- | :--- | :--------- | :------------- | :--------- | :---------------------- | :----------- |
| 1 MiB 的三元組     | Lite | 10 筆      | 5,204,117      | 38,834     | 0.77                    | 249          |
| 1 MiB 的三元組     | Lite | 200,000 筆 | 5,204,117      | 38,834     | 0.44                    | 248          |
| 1 MiB 的三元組     | 正式 | 10 筆      | 5,204,117      | 38,834     | 0.63                    | 256          |
| 1 MiB 的三元組     | 正式 | 200,000 筆 | 5,204,117      | 38,834     | 0.57                    | 254          |
| 同一欄又是背景參考 | Lite | 200,000 筆 | 7,844,893      | 38,834     | 0.75                    | 252          |
| 同一欄又是背景參考 | 正式 | 200,000 筆 | 7,844,893      | 38,834     | 0.83                    | 262          |
| 上限               | —    | —          | 10,485,760     | 和資料相同 | SQLite 10、PostgreSQL 5 | spec 沒有定  |

#### 重跑一輪

2026-12-24 05:10，`48daff6eb`，Lite，拿著 `machine.lock`，負載 8 到 9：

| 案例                                            | 讀檔   | 寫入    | 整個請求 | 記憶體 | 結果                                  |
| :---------------------------------------------- | :----- | :------ | :------- | :----- | :------------------------------------ |
| 20 萬筆、371 MB（`records370`）                 | 8.8 秒 | 15.5 秒 | 31.0 秒  | 203 MB | `201`，結束碼 0                       |
| 1 MiB 的三元組，資料集 10 筆（`prefill-small`） | —      | —       | 0.78 秒  | 249 MB | 5,204,117 位元組、38,834 筆，結束碼 0 |

和上面的數字相近，所以兩小時前的數字可信。

### DoD

| 項目                             | 結果 | 證據                                                                                   |
| :------------------------------- | :--- | :------------------------------------------------------------------------------------- |
| Scenario、覆蓋表、Decision Table | 通過 | 見上                                                                                   |
| 畫面對照                         | 通過 | 樣式腳本結束碼 0；每一列都是相符或已核可例外（W1 至 W15 於 2026-12-24 經維護者接受）   |
| 後端整套，SQLite                 | 通過 | CI `backend-sqlite`，四段                                                              |
| 後端整套，PostgreSQL             | 通過 | CI `backend-postgres`，四段共 9,642 個                                                 |
| 前端測試、型別、lint、建置       | 通過 | CI `frontend`，8,276 個                                                                |
| E2E 整套                         | 通過 | CI `e2e (1)` 到 `(4)` 與 `(matrix)`。1,196 個一次通過，2 個重試才通過，見[觀察](#觀察) |
| 覆蓋率三項                       | 通過 | CI `coverage`，見下                                                                    |
| migration 升、降、再升           | 通過 | `test_column_facts_migration.py`，兩種資料庫；API 實測由舊版真的升級                   |
| 契約零差異                       | 通過 | CI `api-contract`                                                                      |
| 規格、文件站、格式               | 通過 | CI `specs`、`docs-site`、`format`                                                      |

關鍵路徑的分支覆蓋率，門檻 90%：

| 項目     |  後端 |  前端 |
| :------- | ----: | ----: |
| 認證     | 94.4% | 98.2% |
| 授權     | 98.2% | 96.6% |
| 答案隔離 | 96.4% | 95.9% |

### 帳本與進度欄

歸檔時由 `ops` 改 `scenario-ledger.json`：

- **刪除 15 筆**（完整驗證）：04-02 的 S01、S95、S104、S106、S107、S109、S316、S318、S319、S320、S322、S323、S366、S373、S385
- **`status` 是 `partial` 的 15 筆**：

| 編號                            | 現在            | `issue` | 還沒驗的                                                   |
| :------------------------------ | :-------------- | :------ | :--------------------------------------------------------- |
| 04-02-S103、S146、S317、S321    | `moved` #778    | 1317    | 按下送出；存下的值                                         |
| 04-02-S75、S89、S92、S102、S110 | 沒有            | 1317    | 按下送出；S110 存下的值                                    |
| 04-02-S133、S135                | 沒有            | 1318    | 輸入是對話串的畫面                                         |
| 04-02-S101                      | 沒有            | 784     | 一致性計算；差異比對由 #1229 驗                            |
| 04-02-S113                      | 沒有            | 1351    | 前後兩筆的差異                                             |
| 04-02-S05                       | `partial` #1317 | 1317    | 按下送出；`note` 補上「缺少必要設定」已驗                  |
| 03-02-S254                      | `partial` #778  | 1338    | 清單的標題與摘要；審核員的內容（#1228）；標記結果（#1258） |

其餘 48 條完整的，帳本本來就沒有。

模組索引的實作進度：

| 頁    | 本單增加                                                                                                                                                                            |
| :---- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 04-02 | 標記員可以作答，還不能儲存。完整 63 條：S01 與 75 條裡的 62 條；一部分：S75、S89、S92、S101、S102、S103、S110、S113、S133、S135、S146、S317、S321。「中欄的作答（S01）待 #778」拿掉 |
| 03-02 | S254 的預填標記已驗；「預填的標記待 #778」拿掉                                                                                                                                      |

### 移交

每一張都查過還開著。

| 接手                | 要做的                                                                                                                                                               |
| :------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1317               | 上表的 9 條與 S05；拿掉「還不能儲存」那一句；理由欄與整合時的連帶；草稿讀回來時代替預填；換筆與關頁籤時的保留與提醒；設定不完整時在自己的寫入裡擋；缺陷 1 若沒有先修 |
| #1318               | S133、S135 的畫面；拿掉「這一項要在對話串上標記，目前還不能作答。」；可摺疊的「原始 JSON（尚未設定對話串欄位）」                                                     |
| #1319               | 只讀的樣子，見 `ui-design.md` §畫面狀態                                                                                                                              |
| #1228               | 同一組控制項，初始值從受審的答案來                                                                                                                                   |
| #1280               | 先讀說明的視窗出現時，作答控制項不能操作（04-02-S61、S393）                                                                                                          |
| #784、#1229         | S101。那兩張單上還沒有寫，歸檔時由 `ops` 補                                                                                                                          |
| #1351               | S113。同上                                                                                                                                                           |
| #1350               | 自訂答案用同一組控制項                                                                                                                                               |
| #1338、#1228、#1258 | 03-02-S254 各自的部分                                                                                                                                                |

### 人工驗收步驟（留作紀錄）

1. **啟動**：在 `backend/` 執行 `uv sync`、`uv run alembic upgrade head`，設 `CORS_ALLOWED_ORIGINS=http://localhost:5173`、`CELERY_TASK_ALWAYS_EAGER=true`、`IAA_STAND_IN_ENABLED=true`，再執行 `uv run uvicorn app.main:create_app --factory --port 8000`。不設 `DATABASE_URL`，用 SQLite；設了 `UPLOAD_STORAGE_ROOT` 時，那個資料夾的權限要是 `700`。另一個終端機在根目錄執行 `VITE_API_BASE_URL=http://localhost:8000 pnpm --filter frontend dev`，打開 `http://localhost:5173`
2. **用什麼身分登入**：用 `e2e/shared/account_db.py add --email <Email> --name <姓名>` 建一位負責人、兩位標記員與一位審核員，密碼由標準輸入給
3. **準備任務**：負責人建立一個任務，輸出類型選單一標籤、實體辨識、關係識別、單維度、自由文字（上限 20）；資料每一筆有 `message`（輸入）與 `y`（輸出，每一筆都是 `positive`）；標記設定的標籤要有 `positive`。加入另外三個人，在「概覽」按「新增試標回合」
4. **標記員**：點側欄「標記作業」→ 任務 →「編輯」
   - 最上面寫「目前可以試著作答，還不能儲存或送出；……」，沒有「儲存草稿」與「送出標記」
   - `y` 只對得到一種輸出類型時已經選好；同時有單一標籤與自由文字時兩種都對得到，所以是空白的，沒有說明
   - 在原文拖曳一段，點 `ORG` → 清單多一列，有文字與 `(起點, 終點)`，原文有底線
   - 圈一段和它部分重疊的 → 立刻有紅色說明，清單不變
   - 點進原文，按住 `Shift` 加右方向鍵選三個字，按 `Enter`，再用 `Tab` 走到類型按 `Enter` → 也多一列
   - 圈兩個實體與中間的詞，依序按 `E1/Arg1`、`Relation`、`E2/Arg2`、「新增」→ 多一筆三元組；刪除其中一個實體 → 三元組一起不見，寫「已一併刪除用到它的 1 筆三元組」
   - 拖滑桿 →「尚未評分」消失，三個數字相同；鍵入 99 再離開 → 變成上限
   - 自由文字打到 20 個字 → 打不進去，寫「已達字數上限 20 字」
   - 切成英文、把視窗縮到 375 寬、按「收合說明區」→ 作答都還在
5. **刻意要試的失敗路徑**：
   - 按「下一筆」再「上一筆」、重新整理 → 作答清掉，沒有詢問
   - 開著作答時中斷後端，再切換語言 → 作答與題目都還在
   - 把資料其中一筆的 `y` 改成 `null` 另建一個任務 → 每一筆都沒有預填，也沒有說明
   - 審核員打開標記員的網址 → 找不到這個任務
6. **真的手機**（還沒有人試過，發布前請維護者試）：照 `design.md` D9 最後的三個步驟。清單應該只有一筆，而且是最後的範圍；有兩筆時 D9 的第 2 條要重想
7. **收尾**：停掉兩個程式，刪掉 `backend/` 裡的 SQLite 檔

### 缺陷

| 編號  | 嚴重度 | 缺陷                                                                    | 負責角色             | 狀態                             |
| :---- | :----- | :---------------------------------------------------------------------- | :------------------- | :------------------------------- |
| 1     | Low    | 平板或手機接鍵盤時，用鍵盤圈好之後，第一次點類型沒有反應                | `frontend-developer` | 開著，不擋合併                   |
| T1–T3 | —      | 平台三條規則沒有測試（空字串的三元組、NUL、不讀沒有拿來預填的輸出欄位） | `backend-developer`  | 已由 `5c90090ed` 補上            |
| T4    | —      | 沒有測試守住「新增任務沒有鍵盤與手指圈選」                              | `frontend-developer` | 開著，不擋合併；現在的程式是對的 |

缺陷 1：

- 對應 Scenario：沒有直接對應；和「建立實體」「不用滑鼠也能圈選」相關，兩條的情境都通過
- 預期／實際：點一下就建立一筆／第一次點沒有建立，待選的範圍還在，再點一次才建立
- 原因：觸控為主的裝置不留鍵盤說明的位置（`span-text.tsx` 的 `pointer-coarse:hidden`），焦點離開原文時那一行消失，下面的按鈕往上移（手機 40px、平板 22px），按下與放開落在不同的地方
- 重現：Chromium 以 `Pixel 7` 或 `Galaxy Tab S4 landscape` 模擬，或 WebKit 以 `iPhone 14` 模擬；焦點放在原文，`Shift` 加右方向鍵三次，`Enter`，再點 `ORG`。滑鼠為主的裝置沒有這個問題
- 建議的最小修改：說明出現過之後就留著位置，直到那一筆換掉

T4：把 `touchSettle` 與 `keyboardSelect` 給 `entity-recognition-preview.tsx`，864 則測試都通過。

### 觀察

- **在原文外面放開滑鼠不會圈到**：從原文拖到下面的按鈕才放開，沒有待選的範圍，瀏覽器的反白還留著。規格沒有寫這一種；新增任務本來就是這樣
- **很長的清單全部捲出來之後，刪除一列要 4.7 秒**（5,001 列）。沒有捲過的時候只畫 200 列，沒有這個問題
- **滑桿本身高 16px**，已選標籤的移除鈕 20px，都小於 24px；沿用新增任務的樣子，`ui-design.md` 只登記了後者
- **CI 有兩則 E2E 重試才通過**：`sidebar-task-roles.spec.ts` 的「在標記模組裡點標記作業保留目前的任務」與 `sidebar.spec.ts` 的 07-01-S71。都是側欄，本單沒有改到，沒有查原因
- 「沒有任何寫入」的單元測試只作答三種，不是 spec 寫的八種；八種由瀏覽器實測驗過
- 相交與做不到詞界的英文句子沒有測試比對；兩句都在瀏覽器看過，和規格、`ui-design.md` 逐字相同
- 開一筆時資料庫交出整筆可公開的內容，再由程式留下點名的欄位；沒有用途的欄位沒有出現在回應、紀錄檔與參數裡。這是 #1279 既有的做法

### 沒有查到的

- **真的手機**：`design.md` D9 的三個步驟沒有人試過。長按是瀏覽器裝置模式做的，拖把手做不出來
- WebKit 的長按：它的選取由程式設定
- 真的做不到詞界判定的瀏覽器：測試與實測都是在 Chromium 把 `Intl.Segmenter` 拿掉
- 真的讀螢幕軟體：看的是角色、名稱與朗讀區的內容
- 時間與記憶體沒有在閒置的主機量過；回應時間會不會隨「為什麼沒有預填」不同，沒有統計，只知道句子與筆數相同
- 「存著的資料壞了」只有整合測試，定版的保護讓 API 做不出來

### 待處理

無。每一條剩下的範圍都有還開著的接手單。
