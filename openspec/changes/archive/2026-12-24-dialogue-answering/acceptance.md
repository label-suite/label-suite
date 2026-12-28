## 驗收：dialogue-answering

結論：**通過**（6 筆畫面差異 W1 到 W6 已由維護者於 2026-12-24 接受，見[該節](#待維護者確認)）。**合併的條件**：整套 CI 要全綠，這個分支還沒有過一次

168 個情境都有證據，沒有一個失敗。規格頁的 48 條都驗完整。Hard Rule 5 與 6 成立。缺陷 1 筆，已修正並重驗。

實測的版本是 `c6d199c45`。到 `c5b661329` 為止的提交沒有改產品程式、前端與 E2E：只有 CI 的接線、`tasks.md`、合併 #1338 與 #1280 歸檔後的分支。合併之後，本單 delta 要改或要拿掉的 16 條需求在主規格裡都沒有變，驗證仍通過；指向本單的帳本 38 條都在；合併改到的一支後端測試在本機通過。證據有五種：自動測試（主責的四支頁面測試、三支 E2E 逐則讀過斷言）、規則破壞、API 實測（自己的服務，SQLite 與 PostgreSQL 16 各一次，每個人以 Email 與密碼登入）、瀏覽器實測（自己的前後端，Chromium 與 WebKit），與 CI。

### Scenario 結果

| 規格                        | Scenario                               | 規格頁驗收標準 | 證據                                                                                                             | 結果 |
| :-------------------------- | :------------------------------------- | :------------- | :--------------------------------------------------------------------------------------------------------------- | :--- |
| annotation-dialogue         | 對話串一則一列                         | 04-02-S119     | `annotation-dialogue-reading.spec.ts`、`test_dialogue_isolation.py`；瀏覽器實測                                  | 通過 |
| annotation-dialogue         | 所有發言都能標                         | 04-02-S120     | `annotation-dialogue-reading.spec.ts`；瀏覽器實測                                                                | 通過 |
| annotation-dialogue         | 沒有發言者就不顯示頭像                 | 04-02-S122     | `dialogue-thread.test.tsx`；API 實測；瀏覽器實測                                                                 | 通過 |
| annotation-dialogue         | 沒有發言編號就用第幾則                 | 04-02-S457     | `annotation-workspace-page.dialogue.test.tsx`、`test_workspace_dialogue.py`；瀏覽器實測                          | 通過 |
| annotation-dialogue         | 沒有文字的發言寫沒有內容               | 04-02-S464     | `annotation-workspace-page.dialogue.test.tsx`、`dialogue-thread.test.tsx`；瀏覽器實測                            | 通過 |
| annotation-dialogue         | 整串沒有文字只寫一次沒有內容           | 04-02-S468     | `annotation-workspace-page.dialogue.test.tsx`、`dialogue-sources.test.tsx`；瀏覽器實測                           | 通過 |
| annotation-dialogue         | 只有一則有文字就照常列出               | 無             | `annotation-workspace-page.dialogue.test.tsx`、`test_item_turns.py`                                              | 通過 |
| annotation-dialogue         | 清單裡都是文字                         | 無             | `test_workspace_dialogue.py`                                                                                     | 通過 |
| annotation-dialogue         | 那一筆是一段文字                       | 無             | `annotation-workspace-page.dialogue.test.tsx`、`test_annotation_writes_dialogue.py`；瀏覽器實測                  | 通過 |
| annotation-dialogue         | 很長的名字與編號                       | 無             | `annotation-dialogue-reading.spec.ts`、`dialogue-thread.test.tsx`                                                | 通過 |
| annotation-dialogue         | 只渲染輸入欄位                         | 04-02-S131     | `annotation-dialogue-reading.spec.ts`、`test_dialogue_isolation.py`；API 實測                                    | 通過 |
| annotation-dialogue         | 只差受保護內容的兩份對話串             | 無             | `test_dialogue_isolation.py`；API 實測                                                                           | 通過 |
| annotation-dialogue         | 同一發言者同一顏色                     | 04-02-S121     | `dialogue-thread.test.tsx`                                                                                       | 通過 |
| annotation-dialogue         | 換到另一筆顏色也不變                   | 04-02-S451     | `annotation-workspace-page.dialogue.test.tsx`、`dialogue-thread.test.tsx`                                        | 通過 |
| annotation-dialogue         | 頭像的對比                             | 無             | `speaker-color.test.ts`；瀏覽器實測                                                                              | 通過 |
| annotation-dialogue         | 回應標記與縮排                         | 04-02-S125     | `annotation-workspace-page.dialogue.test.tsx`；瀏覽器實測                                                        | 通過 |
| annotation-dialogue         | 回覆值指向自己就不顯示                 | 04-02-S126     | `annotation-dialogue-reading.spec.ts`                                                                            | 通過 |
| annotation-dialogue         | 回覆對象照編號的文字認                 | 04-02-S448     | `annotation-dialogue-reading.spec.ts`                                                                            | 通過 |
| annotation-dialogue         | 不從文字推測回覆對象                   | 04-02-S459     | `annotation-dialogue-reading.spec.ts`                                                                            | 通過 |
| annotation-dialogue         | 回覆對象留空就是根發言                 | 03-02-S47      | `annotation-dialogue-reading.spec.ts`、`test_workspace_dialogue.py`                                              | 通過 |
| annotation-dialogue         | 對話串內的座標                         | 04-02-S123     | `annotation-dialogue-marking.spec.ts`、`annotation-workspace-page.dialogue-marks.test.tsx`；API 實測；瀏覽器實測 | 通過 |
| annotation-dialogue         | 跨發言反白被拒                         | 04-02-S124     | `annotation-dialogue-marking.spec.ts`、`dialogue-sources.test.tsx`；瀏覽器實測                                   | 通過 |
| annotation-dialogue         | 手指調整到另一則                       | 無             | `annotation-dialogue-marking.spec.ts`、`dialogue-touch.test.tsx`；瀏覽器實測（Chromium）                         | 通過 |
| annotation-dialogue         | 連點三下選整則發言                     | 04-02-S463     | `annotation-dialogue-marking.spec.ts`、`dialogue-controls.test.tsx`；瀏覽器實測                                  | 通過 |
| annotation-dialogue         | 只有序列標註的對話串照樣標             | 04-02-S442     | `annotation-dialogue-marking.spec.ts`；瀏覽器實測                                                                | 通過 |
| annotation-dialogue         | 三元組的三個部分各記所屬發言           | 04-02-S458     | `annotation-workspace-page.dialogue-marks.test.tsx`、`dialogue-controls.test.tsx`；API 實測；瀏覽器實測          | 通過 |
| annotation-dialogue         | 反白歧義不取第一次出現                 | 04-02-S460     | `turn-selection.test.ts`                                                                                         | 通過 |
| annotation-dialogue         | 虛構的輸出類型在對話串上               | 無             | `annotation-workspace-page.dialogue-marks.test.tsx`、`test_prefill_source_cases.py`                              | 通過 |
| annotation-dialogue         | 對話串用鍵盤走                         | 04-02-S452     | `annotation-dialogue-marking.spec.ts`、`dialogue-keyboard.test.tsx`；瀏覽器實測                                  | 通過 |
| annotation-dialogue         | 只用鍵盤標完                           | 無             | `annotation-dialogue-marking.spec.ts`                                                                            | 通過 |
| annotation-dialogue         | 純文字模式                             | 04-02-S127     | `annotation-workspace-page.dialogue-marks.test.tsx`；瀏覽器實測                                                  | 通過 |
| annotation-dialogue         | 顯示按鈕一塊一組                       | 04-02-S453     | `annotation-workspace-page.dialogue-marks.test.tsx`；瀏覽器實測                                                  | 通過 |
| annotation-dialogue         | 題目卡的對話串沒有顯示按鈕             | 04-02-S454     | `annotation-workspace-page.dialogue.test.tsx`；瀏覽器實測                                                        | 通過 |
| annotation-dialogue         | 切換顯示不算作答                       | 04-02-S455     | `annotation-workspace-page.dialogue-marks.test.tsx`；瀏覽器實測                                                  | 通過 |
| annotation-dialogue         | 換筆回到顯示已標實體                   | 04-02-S456     | `annotation-workspace-page.dialogue-marks.test.tsx`                                                              | 通過 |
| annotation-dialogue         | 顯示按鈕那一組有名稱                   | 04-02-S465     | `annotation-workspace-page.dialogue-marks.test.tsx`                                                              | 通過 |
| annotation-dialogue         | 定位不到就不猜                         | 04-02-S128     | `annotation-workspace-page.dialogue-marks.test.tsx`、`test_workspace_prefill_dialogue.py`；瀏覽器實測            | 通過 |
| annotation-dialogue         | 定位不到的實體照樣存                   | 04-02-S440     | `annotation-dialogue-prefill.spec.ts`、`test_annotation_writes_dialogue.py`；瀏覽器實測                          | 通過 |
| annotation-dialogue         | 定位不到的實體照樣送出                 | 04-02-S467     | `annotation-dialogue-prefill.spec.ts`、`annotation-workspace-page.dialogue-marks.test.tsx`；瀏覽器實測           | 通過 |
| annotation-dialogue         | 一段文字的那一筆也說有幾個             | 無             | `annotation-workspace-page.dialogue-marks.test.tsx`、`undrawn-marks.test.ts`                                     | 通過 |
| annotation-dialogue         | 定位不到的實體可以刪                   | 04-02-S441     | `annotation-workspace-page.dialogue-marks.test.tsx`；瀏覽器實測                                                  | 通過 |
| annotation-dialogue         | 定位不到的相同實體算一個               | 04-02-S461     | `annotation-workspace-page.dialogue-marks.test.tsx`                                                              | 通過 |
| annotation-dialogue         | 重疊實體顯示數量                       | 04-02-S129     | `annotation-workspace-page.dialogue-marks.test.tsx`；瀏覽器實測                                                  | 通過 |
| annotation-dialogue         | 重疊時畫哪一個                         | 04-02-S449     | `annotation-workspace-page.dialogue-marks.test.tsx`、`undrawn-marks.test.ts`                                     | 通過 |
| annotation-dialogue         | 擋住的實體刪除後就畫出來               | 04-02-S450     | `annotation-workspace-page.dialogue-marks.test.tsx`；瀏覽器實測                                                  | 通過 |
| annotation-dialogue         | 兩種數量分開寫                         | 無             | `annotation-workspace-page.dialogue-marks.test.tsx`、`mark-notes.test.tsx`；瀏覽器實測                           | 通過 |
| annotation-dialogue         | 沒設定對話串欄位的後備                 | 04-02-S130     | `annotation-workspace-page.raw-turns.test.tsx`、`test_workspace_dialogue.py`；瀏覽器實測                         | 通過 |
| annotation-dialogue         | 沒設定對話串欄位就不能標               | 04-02-S446     | `annotation-workspace-page.raw-turns.test.tsx`；瀏覽器實測                                                       | 通過 |
| annotation-dialogue         | 沒設定對話串欄位時用無法判定送出       | 04-02-S447     | `annotation-dialogue-prefill.spec.ts`、`annotation-workspace-page.raw-turns.test.tsx`；瀏覽器實測                | 通過 |
| annotation-dialogue         | 沒設定對話串欄位就不帶入標記           | 04-02-S466     | `annotation-workspace-page.raw-turns.test.tsx`                                                                   | 通過 |
| annotation-dialogue         | 繞過畫面在原始內容上標記               | 無             | `test_annotation_writes_dialogue.py`                                                                             | 通過 |
| annotation-dialogue         | 沒有物件的清單可以在原文上圈選         | 無             | `annotation-workspace-page.raw-turns.test.tsx`、`test_workspace_dialogue.py`                                     | 通過 |
| annotation-dialogue         | 配對的一邊是物件陣列                   | 無             | `annotation-workspace-page.raw-turns.test.tsx`、`test_workspace_dialogue.py`                                     | 通過 |
| annotation-dialogue         | 兩萬則的時間                           | 無             | 量測，見[數字](#數字)；這次沒有重量                                                                              | 通過 |
| annotation-dialogue         | 只重畫有改變的發言                     | 無             | `dialogue-sources.test.tsx`                                                                                      | 通過 |
| annotation-dialogue         | 兩萬則的最後一則                       | 無             | `measure-dialogue-view.mjs` 的量測，見[數字](#數字)                                                              | 通過 |
| annotation-prefill          | 預標記以發言編號寫屬於哪一則           | 03-02-S280     | `annotation-dialogue-prefill.spec.ts`、`test_dialogue_isolation.py`                                              | 通過 |
| annotation-prefill          | 三元組的三個部分各自換                 | 無             | `test_workspace_prefill_dialogue.py`；瀏覽器實測                                                                 | 通過 |
| annotation-prefill          | 恰好出現一次就定位                     | 無             | `dialogue-prefill.test.ts`、`test_answer_check.py`；瀏覽器實測                                                   | 通過 |
| annotation-prefill          | 定位之後才比相交                       | 無             | `dialogue-prefill.test.ts`，共用案例 `first the place, then whether two overlap`                                 | 通過 |
| annotation-prefill          | 以前匯入的對話串資料集                 | 無             | `test_workspace_prefill_dialogue.py`、`test_prefill_source_cases.py`                                             | 通過 |
| annotation-prefill          | 一般文字的任務不變                     | 無             | `test_workspace_prefill_dialogue.py`、`test_prefill_source_cases.py`                                             | 通過 |
| annotation-prefill          | 沒有預填就全部空白                     | 04-02-S145     | `annotation-card.test.tsx`、`test_workspace_prefill.py`                                                          | 通過 |
| annotation-prefill          | 有預填就以實際值初始化                 | 04-02-S146     | `annotation-answering-prefill.spec.ts`、`annotation-workspace-page.blocked.test.tsx`                             | 通過 |
| annotation-prefill          | 八種形狀都帶得進                       | 無             | `test_workspace_prefill.py`                                                                                      | 通過 |
| annotation-prefill          | 對不準就不帶入                         | 無             | `prefill-position.test.ts`、`test_workspace_prefill.py`                                                          | 通過 |
| annotation-prefill          | 和新增任務的對應相同                   | 無             | `test_prefill_source_cases.py`                                                                                   | 通過 |
| annotation-prefill          | 字串輸入由輸出欄位預填實體             | 04-02-S330     | `annotation-dialogue-prefill.spec.ts`                                                                            | 通過 |
| annotation-prefill          | 預填只讀宣告的欄位                     | 04-02-S133     | `annotation-dialogue-prefill.spec.ts`、`test_workspace_prefill_dialogue.py`                                      | 通過 |
| annotation-prefill          | 宣告欄位用途是輸出就不預填             | 04-02-S134     | `test_workspace_prefill_declared.py` 的 S134                                                                     | 通過 |
| annotation-prefill          | 宣告欄位沒有用途也不預填               | 04-02-S135     | `annotation-dialogue-prefill.spec.ts`、`test_workspace_prefill_dialogue.py`                                      | 通過 |
| annotation-prefill          | 宣告欄位用途是背景參考就載入           | 04-02-S136     | `annotation-answering-prefill.spec.ts`、`test_workspace_prefill_declared.py`                                     | 通過 |
| annotation-prefill          | 關係類型候選也受守門                   | 04-02-S137     | `test_workspace_prefill_declared.py` 的 `CANARY-type`                                                            | 通過 |
| annotation-prefill          | 有宣告預填欄位就不看輸出欄位           | 04-02-S366     | `test_workspace_prefill_declared.py`                                                                             | 通過 |
| annotation-prefill          | 不從輸出欄位預填實體                   | 04-02-S132     | `annotation-dialogue-prefill.spec.ts`、`test_workspace_prefill_dialogue.py`                                      | 通過 |
| annotation-prefill          | 宣告的欄位就是對話串欄位               | 無             | `test_dialogue_isolation.py`、`test_workspace_prefill_dialogue.py`                                               | 通過 |
| annotation-prefill          | 不猜三元組的位置                       | 04-02-S112     | `read-prefill.test.ts`                                                                                           | 通過 |
| annotation-prefill          | 配對任務不帶位置的三元組也沒有段落     | 04-02-S300     | `read-prefill.test.ts`                                                                                           | 通過 |
| annotation-prefill          | 配對任務的預填範圍落在它記的那一段     | 04-02-S301     | `output-block.prefill.test.tsx`                                                                                  | 通過 |
| annotation-prefill          | 配對任務的預填三元組可以跨段           | 04-02-S302     | `output-block.prefill.test.tsx`                                                                                  | 通過 |
| annotation-prefill          | 預填的非級距小數照樣接受               | 04-02-S317     | `output-block.prefill.test.tsx`、`test_annotation_writes.py`                                                     | 通過 |
| annotation-prefill          | 只給列出的內容                         | 無             | `test_workspace_prefill_content.py`                                                                              | 通過 |
| annotation-prefill          | 存著的資料壞了                         | 無             | `test_workspace_prefill_content.py`                                                                              | 通過 |
| annotation-prefill          | 不合法的預填不帶入                     | 04-02-S321     | `annotation-workspace-page.blocked.test.tsx`、`output-block.prefill.test.tsx`                                    | 通過 |
| annotation-prefill          | 不允許相交時預填只留前面那一筆         | 04-02-S323     | `output-block.prefill.test.tsx`                                                                                  | 通過 |
| annotation-prefill          | 配對任務的預填沒記段落時不帶入         | 04-02-S310     | `output-block.prefill.test.tsx`                                                                                  | 通過 |
| annotation-prefill          | 配對任務的預填記了不存在的段落時不帶入 | 04-02-S312     | `output-block.prefill.test.tsx`                                                                                  | 通過 |
| annotation-prefill          | 起訖顛倒與小於 0                       | 無             | `read-prefill.test.ts`                                                                                           | 通過 |
| annotation-prefill          | 對話串的序列標註由輸出欄位預填         | 04-02-S443     | `annotation-workspace-page.dialogue-faults.test.tsx`                                                             | 通過 |
| annotation-prefill          | 對話串的實體有起訖沒有所屬發言時不帶入 | 04-02-S444     | `annotation-workspace-page.dialogue-faults.test.tsx`；瀏覽器實測                                                 | 通過 |
| annotation-prefill          | 對話串任務裡一段文字的那一筆           | 無             | `dialogue-prefill.test.ts`，共用案例 `one text: a place without a turn`                                          | 通過 |
| annotation-answer-controls  | 四個區塊標題是中文                     | 04-02-S37      | `annotation-card.test.tsx`                                                                                       | 通過 |
| annotation-answer-controls  | 沒有位置的一端不算用到                 | 無             | `relation-answering.test.tsx`                                                                                    | 通過 |
| annotation-answer-controls  | 再圈一次時選定的類型不變               | 無             | `relation-answering.test.tsx`                                                                                    | 通過 |
| annotation-answer-controls  | 整合模式共用文本                       | 04-02-S116     | `entity-relation-control.test.tsx`                                                                               | 通過 |
| annotation-answer-controls  | 整合模式的實體可編輯                   | 04-02-S117     | `entity-relation-control.test.tsx`                                                                               | 通過 |
| annotation-answer-controls  | 對話串上刪除實體只帶走同一則的三元組   | 無             | `dialogue-controls.test.tsx`；瀏覽器實測                                                                         | 通過 |
| annotation-answer-controls  | 序列標註記字元位置                     | 04-02-S95      | `annotation-answering-spans.spec.ts`                                                                             | 通過 |
| annotation-answer-controls  | 範圍相交被拒                           | 04-02-S96      | `sequence-control.test.tsx`                                                                                      | 通過 |
| annotation-answer-controls  | 相鄰不相交可以                         | 04-02-S97      | `sequence-control.test.tsx`                                                                                      | 通過 |
| annotation-answer-controls  | 畫面沒有預先切格的版面                 | 04-02-S98      | `sequence-control.test.tsx`                                                                                      | 通過 |
| annotation-answer-controls  | 位置把組合的表情符號照組成的部分計算   | 04-02-S373     | `annotation-answering-spans.spec.ts`                                                                             | 通過 |
| annotation-answer-controls  | 配對任務可以在第二段標序列範圍         | 04-02-S290     | `annotation-answering-spans.spec.ts`                                                                             | 通過 |
| annotation-answer-controls  | 配對任務兩段同起訖不算相交             | 04-02-S292     | `sequence-control.test.tsx`                                                                                      | 通過 |
| annotation-answer-controls  | 配對任務的兩段上下排、各帶小標         | 04-02-S306     | `sequence-control.test.tsx`                                                                                      | 通過 |
| annotation-answer-controls  | 配對任務跨塊拖曳不建立範圍             | 04-02-S307     | `annotation-answering-spans.spec.ts`                                                                             | 通過 |
| annotation-answer-controls  | 連點三下選到整段                       | 無             | `span-text.test.tsx`                                                                                             | 通過 |
| annotation-answer-controls  | 鍵盤的取消與換筆                       | 無             | `span-keyboard.test.tsx`；瀏覽器實測                                                                             | 通過 |
| annotation-answer-controls  | 折成好幾行的文字                       | 無             | `annotation-answering-spans.spec.ts`                                                                             | 通過 |
| annotation-answer-controls  | 手指停住就算選好                       | 無             | `span-touch.test.tsx`；瀏覽器實測（Chromium）                                                                    | 通過 |
| annotation-answer-controls  | 手指還按著不算停住                     | 無             | `span-touch.test.tsx`                                                                                            | 通過 |
| annotation-answer-controls  | 選好之後再調整就換掉那一筆             | 無             | `span-touch.test.tsx`、`use-entity-marks.test.tsx`；瀏覽器實測（Chromium）                                       | 通過 |
| annotation-answer-controls  | 選取結束之後是新的一筆                 | 無             | `annotation-answering-spans.spec.ts`、`span-touch.test.tsx`                                                      | 通過 |
| annotation-answer-controls  | 滑鼠不必等                             | 無             | `span-touch.test.tsx`；瀏覽器實測                                                                                | 通過 |
| annotation-answer-format    | 表情符號後面的位置                     | 無             | `test_answer_values.py`                                                                                          | 通過 |
| annotation-answer-format    | 位置不成對或前後顛倒                   | 無             | `test_answer_values.py`，共用案例 `only a start`、`end equals start`、`start after end`                          | 通過 |
| annotation-answer-format    | 對話串的位置從那一則算                 | 無             | `test_answer_values.py`；API 實測                                                                                | 通過 |
| annotation-saving           | 任一區塊沒完成就擋                     | 04-02-S160     | `annotation-workspace-page.blocked.test.tsx`                                                                     | 通過 |
| annotation-saving           | 阻擋的送出不導頁                       | 04-02-S173     | `annotation-workspace-page.blocked.test.tsx`                                                                     | 通過 |
| annotation-saving           | 無法判定要填理由                       | 04-02-S141     | `annotation-workspace-page.blocked.test.tsx`                                                                     | 通過 |
| annotation-saving           | 多個輸出類型各自判定                   | 04-02-S142     | `annotation-workspace-page.blocked.test.tsx`                                                                     | 通過 |
| annotation-saving           | 沒標任何範圍要擋                       | 04-02-S103     | `annotation-workspace-page.blocked.test.tsx`、`answer-check.test.ts`                                             | 通過 |
| annotation-saving           | 中點不算作答                           | 04-02-S92      | `annotation-workspace-page.blocked.test.tsx`、`score-control.test.tsx`                                           | 通過 |
| annotation-saving           | 預填值不合法要擋                       | 04-02-S89      | `annotation-workspace-page.blocked.test.tsx`、`output-block.prefill.test.tsx`                                    | 通過 |
| annotation-saving           | 範圍起訖不合法要擋                     | 04-02-S102     | `annotation-workspace-page.blocked.test.tsx`、`answer-check.test.ts`                                             | 通過 |
| annotation-saving           | 配對任務的範圍超出所在那一段時擋下提交 | 04-02-S293     | `annotation-workspace-page.blocked.test.tsx`                                                                     | 通過 |
| annotation-saving           | 配對任務記的段落不存在時擋下提交       | 04-02-S297     | `annotation-workspace-page.blocked.test.tsx`                                                                     | 通過 |
| annotation-saving           | 配對任務缺一邊要擋                     | 04-02-S75      | `annotation-workspace-page.blocked.test.tsx`、`question-card.test.tsx`                                           | 通過 |
| annotation-saving           | 輸出類型是空的要擋                     | 04-02-S05      | `annotation-workspace-page.answering.test.tsx`、`annotation-workspace-page.blocked.test.tsx`                     | 通過 |
| annotation-saving           | 有預填就以實際值初始化                 | 04-02-S146     | `annotation-answering-prefill.spec.ts`、`annotation-workspace-page.blocked.test.tsx`                             | 通過 |
| annotation-saving           | 不合法的預填不帶入                     | 04-02-S321     | `annotation-workspace-page.blocked.test.tsx`、`output-block.prefill.test.tsx`                                    | 通過 |
| annotation-saving           | 對話串的範圍超出那一則時擋下提交       | 04-02-S445     | `annotation-workspace-page.dialogue-faults.test.tsx`；瀏覽器實測                                                 | 通過 |
| annotation-saving           | 對話串記的發言不存在時擋下提交         | 04-02-S462     | `annotation-workspace-page.dialogue-faults.test.tsx`；瀏覽器實測                                                 | 通過 |
| annotation-submission       | 好幾種錯誤一次回報                     | 無             | `test_annotation_writes_invalid.py`                                                                              | 通過 |
| annotation-submission       | 對照設定與題目                         | 無             | `test_answer_check.py`                                                                                           | 通過 |
| annotation-submission       | 關係類型是選填                         | 04-02-S110     | `relation-answering.test.tsx`、`test_annotation_writes.py`                                                       | 通過 |
| annotation-submission       | 預填的非級距小數照樣接受               | 04-02-S317     | `output-block.prefill.test.tsx`、`test_annotation_writes.py`                                                     | 通過 |
| annotation-submission       | 對照對話串的每一則                     | 無             | `test_annotation_writes_dialogue.py`、`test_answer_check.py`；API 實測                                           | 通過 |
| annotation-submission       | 對話串收得下的作答                     | 無             | `test_annotation_writes_dialogue.py`、`test_answer_check.py`；API 實測                                           | 通過 |
| annotation-submission       | 對話串可以圈選之前存的草稿             | 無             | `test_annotation_writes_dialogue.py`                                                                             | 通過 |
| annotation-workspace        | 單筆任務不出現雙欄                     | 04-02-S73      | `question-card.test.tsx`                                                                                         | 通過 |
| annotation-workspace        | 配對任務的小標                         | 04-02-S74      | `annotation-answering-layout.spec.ts`、`question-card.test.tsx`                                                  | 通過 |
| annotation-workspace        | 配對任務缺一邊要擋                     | 04-02-S75      | `annotation-workspace-page.blocked.test.tsx`、`question-card.test.tsx`                                           | 通過 |
| annotation-workspace        | 項目對名稱缺值時回退                   | 04-02-S76      | `question-card.test.tsx`                                                                                         | 通過 |
| annotation-workspace        | 自由文本的背景參考在它自己的預覽裡     | 04-02-S77      | `annotation-card.test.tsx`                                                                                       | 通過 |
| annotation-workspace        | 其餘七種由通用卡呈現                   | 04-02-S78      | `question-card.test.tsx`                                                                                         | 通過 |
| annotation-workspace        | 不重複顯示兩張背景參考                 | 04-02-S79      | `question-card.test.tsx`                                                                                         | 通過 |
| annotation-workspace        | 沒指定就不顯示空區塊                   | 04-02-S80      | `question-card.test.tsx`                                                                                         | 通過 |
| annotation-workspace        | 題目與背景參考全文呈現                 | 04-02-S322     | `annotation-card.test.tsx`、`question-card.test.tsx`                                                             | 通過 |
| annotation-workspace        | 題目的順序與全文                       | 無             | `question-card.test.tsx`                                                                                         | 通過 |
| annotation-workspace        | 內容只當文字                           | 無             | `question-card.test.tsx`、`sample-content.test.tsx`                                                              | 通過 |
| annotation-workspace        | 不是文字與沒有內容的欄位               | 無             | `question-card.test.tsx`、`sample-content.test.tsx`                                                              | 通過 |
| annotation-workspace        | 單選任務的對話串在題目卡               | 無             | `annotation-workspace-page.dialogue.test.tsx`；瀏覽器實測                                                        | 通過 |
| annotation-workspace-access | 題目拿得到的                           | 無             | `test_annotation_workspace_item.py`、`test_item_fields.py`                                                       | 通過 |
| annotation-workspace-access | 題目裡完全沒有的                       | 無             | `test_annotation_workspace_item.py`、`test_workspace_prefill_content.py`                                         | 通過 |
| annotation-workspace-access | 沒有值的欄位                           | 無             | `test_annotation_workspace_item.py`、`test_item_fields.py`                                                       | 通過 |
| annotation-workspace-access | 文字與數字照檔案的寫法                 | 無             | `test_annotation_workspace_item.py`、`test_item_fields.py`                                                       | 通過 |
| annotation-workspace-access | 欄位的順序                             | 無             | `field-role-list.test.tsx`、`test_annotation_workspace_item.py`                                                  | 通過 |
| annotation-workspace-access | 對話串只顯示指到的子欄位               | 無             | `test_workspace_dialogue.py`、`test_annotation_workspace_item.py`；API 實測                                      | 通過 |
| annotation-workspace-access | 對話串的欄位整欄就是文字               | 無             | `test_workspace_dialogue.py`、`test_annotation_workspace_item.py`                                                | 通過 |
| annotation-workspace-access | 很大的內容不縮排但完整                 | 無             | `test_item_fields.py`                                                                                            | 通過 |
| annotation-workspace-access | 層數很多的內容讀得到                   | 無             | `test_annotation_workspace_item.py`、`test_item_fields.py`                                                       | 通過 |
| annotation-workspace-access | 兩萬則的對話串全部給                   | 無             | `test_workspace_dialogue.py`                                                                                     | 通過 |
| dataset-ingestion           | 每個可公開欄位都有紀錄                 | 無             | `test_column_facts_stored.py`                                                                                    | 通過 |
| dataset-ingestion           | 紀錄裡沒有受保護的欄位                 | 無             | `test_column_facts_stored.py`                                                                                    | 通過 |
| dataset-ingestion           | 缺值與形狀的規則和瀏覽器相同           | 無             | `test_column_facts.py`                                                                                           | 通過 |
| dataset-ingestion           | 實體的清單有的沒有起訖                 | 無             | `test_column_facts.py`                                                                                           | 通過 |
| dataset-ingestion           | 以前記下的紀錄照樣讀得到               | 無             | `test_column_facts.py`                                                                                           | 通過 |

「瀏覽器實測」是 Chromium 與 WebKit 都看過；只看過 Chromium 的另外寫明。

### 規格頁驗收標準覆蓋

| 原規格頁 | 驗收標準                                    | 去處   | 本次驗到哪裡、證據與移交來源                                                           |
| :------- | :------------------------------------------ | :----- | :------------------------------------------------------------------------------------- |
| 04-02    | S119 對話串一則一列                         | 已驗證 | `annotation-dialogue-reading.spec.ts`；瀏覽器實測                                      |
| 04-02    | S120 所有發言都能標                         | 已驗證 | `annotation-dialogue-reading.spec.ts`；瀏覽器實測                                      |
| 04-02    | S121 同一發言者同一顏色                     | 已驗證 | `dialogue-thread.test.tsx`                                                             |
| 04-02    | S122 沒有發言者就不顯示頭像                 | 已驗證 | `dialogue-thread.test.tsx`；API 實測；瀏覽器實測                                       |
| 04-02    | S123 對話串內的座標                         | 已驗證 | `annotation-dialogue-marking.spec.ts`；API 實測；瀏覽器實測                            |
| 04-02    | S124 跨發言反白被拒                         | 已驗證 | `annotation-dialogue-marking.spec.ts`；瀏覽器實測                                      |
| 04-02    | S125 回應標記與縮排                         | 已驗證 | `annotation-workspace-page.dialogue.test.tsx`；瀏覽器實測                              |
| 04-02    | S126 回覆值指向自己就不顯示                 | 已驗證 | `annotation-dialogue-reading.spec.ts`                                                  |
| 04-02    | S127 純文字模式                             | 已驗證 | `annotation-workspace-page.dialogue-marks.test.tsx`；瀏覽器實測                        |
| 04-02    | S128 定位不到就不猜                         | 已驗證 | `annotation-workspace-page.dialogue-marks.test.tsx`；瀏覽器實測                        |
| 04-02    | S129 重疊實體顯示數量                       | 已驗證 | `annotation-workspace-page.dialogue-marks.test.tsx`；瀏覽器實測                        |
| 04-02    | S130 沒設定對話串欄位的後備                 | 已驗證 | `annotation-workspace-page.raw-turns.test.tsx`；瀏覽器實測                             |
| 04-02    | S131 只渲染輸入欄位                         | 已驗證 | `annotation-dialogue-reading.spec.ts`；API 實測                                        |
| 04-02    | S132 不從輸出欄位預填實體                   | 已驗證 | `annotation-dialogue-prefill.spec.ts`                                                  |
| 04-02    | S133 預填只讀宣告的欄位                     | 已驗證 | `annotation-dialogue-prefill.spec.ts`。#778 移交的一半：輸入是對話串的畫面             |
| 04-02    | S135 宣告欄位沒有用途也不預填               | 已驗證 | `annotation-dialogue-prefill.spec.ts`。#778 移交的一半：輸入是對話串的畫面             |
| 04-02    | S330 字串輸入由輸出欄位預填實體             | 已驗證 | `annotation-dialogue-prefill.spec.ts`                                                  |
| 04-02    | S440 定位不到的實體照樣存                   | 已驗證 | `annotation-dialogue-prefill.spec.ts`；瀏覽器實測                                      |
| 04-02    | S441 定位不到的實體可以刪                   | 已驗證 | `annotation-workspace-page.dialogue-marks.test.tsx`；瀏覽器實測                        |
| 04-02    | S442 只有序列標註的對話串照樣標             | 已驗證 | `annotation-dialogue-marking.spec.ts`；瀏覽器實測                                      |
| 04-02    | S443 對話串的序列標註由輸出欄位預填         | 已驗證 | `annotation-workspace-page.dialogue-faults.test.tsx`                                   |
| 04-02    | S444 對話串的實體有起訖沒有所屬發言時不帶入 | 已驗證 | `annotation-workspace-page.dialogue-faults.test.tsx`；瀏覽器實測                       |
| 04-02    | S445 對話串的範圍超出那一則時擋下提交       | 已驗證 | `annotation-workspace-page.dialogue-faults.test.tsx`；瀏覽器實測                       |
| 04-02    | S446 沒設定對話串欄位就不能標               | 已驗證 | `annotation-workspace-page.raw-turns.test.tsx`；瀏覽器實測                             |
| 04-02    | S447 沒設定對話串欄位時用無法判定送出       | 已驗證 | `annotation-dialogue-prefill.spec.ts`；瀏覽器實測                                      |
| 04-02    | S448 回覆對象照編號的文字認                 | 已驗證 | `annotation-dialogue-reading.spec.ts`                                                  |
| 04-02    | S449 重疊時畫哪一個                         | 已驗證 | `annotation-workspace-page.dialogue-marks.test.tsx`                                    |
| 04-02    | S450 擋住的實體刪除後就畫出來               | 已驗證 | `annotation-workspace-page.dialogue-marks.test.tsx`；瀏覽器實測                        |
| 04-02    | S451 換到另一筆顏色也不變                   | 已驗證 | `annotation-workspace-page.dialogue.test.tsx`                                          |
| 04-02    | S452 對話串用鍵盤走                         | 已驗證 | `annotation-dialogue-marking.spec.ts`；瀏覽器實測                                      |
| 04-02    | S453 顯示按鈕一塊一組                       | 已驗證 | `annotation-workspace-page.dialogue-marks.test.tsx`；瀏覽器實測                        |
| 04-02    | S454 題目卡的對話串沒有顯示按鈕             | 已驗證 | `annotation-workspace-page.dialogue.test.tsx`；瀏覽器實測                              |
| 04-02    | S455 切換顯示不算作答                       | 已驗證 | `annotation-workspace-page.dialogue-marks.test.tsx`；瀏覽器實測                        |
| 04-02    | S456 換筆回到顯示已標實體                   | 已驗證 | `annotation-workspace-page.dialogue-marks.test.tsx`                                    |
| 04-02    | S457 沒有發言編號就用第幾則                 | 已驗證 | `annotation-workspace-page.dialogue.test.tsx`；瀏覽器實測                              |
| 04-02    | S458 三元組的三個部分各記所屬發言           | 已驗證 | `annotation-workspace-page.dialogue-marks.test.tsx`；API 實測；瀏覽器實測              |
| 04-02    | S459 不從文字推測回覆對象                   | 已驗證 | `annotation-dialogue-reading.spec.ts`                                                  |
| 04-02    | S460 反白歧義不取第一次出現                 | 已驗證 | `turn-selection.test.ts`                                                               |
| 04-02    | S461 定位不到的相同實體算一個               | 已驗證 | `annotation-workspace-page.dialogue-marks.test.tsx`                                    |
| 04-02    | S462 對話串記的發言不存在時擋下提交         | 已驗證 | `annotation-workspace-page.dialogue-faults.test.tsx`；瀏覽器實測                       |
| 04-02    | S463 連點三下選整則發言                     | 已驗證 | `annotation-dialogue-marking.spec.ts`；瀏覽器實測                                      |
| 04-02    | S464 沒有文字的發言寫沒有內容               | 已驗證 | `annotation-workspace-page.dialogue.test.tsx`；瀏覽器實測                              |
| 04-02    | S465 顯示按鈕那一組有名稱                   | 已驗證 | `annotation-workspace-page.dialogue-marks.test.tsx`                                    |
| 04-02    | S466 沒設定對話串欄位就不帶入標記           | 已驗證 | `annotation-workspace-page.raw-turns.test.tsx`                                         |
| 04-02    | S467 定位不到的實體照樣送出                 | 已驗證 | `annotation-dialogue-prefill.spec.ts`；瀏覽器實測                                      |
| 04-02    | S468 整串沒有文字只寫一次沒有內容           | 已驗證 | `annotation-workspace-page.dialogue.test.tsx`；瀏覽器實測                              |
| 03-02    | S47 回覆對象留空就是根發言                  | 已驗證 | `annotation-dialogue-reading.spec.ts`。#760 移交的一半：標記工作區不縮排、沒有回應標記 |
| 03-02    | S280 預標記以發言編號寫屬於哪一則           | 已驗證 | `annotation-dialogue-prefill.spec.ts`                                                  |

### Decision Table

任務有實體辨識、序列標註、單選與關係識別。每一筆五則：第 1 則有表情符號，第 2 則沒有文字，第 3、4 則編號相同（`u3`），第 5 則沒有發言者。沒指到的子欄位、輸出、沒有用途、標準答案、個資與切分的名稱與值都帶記號。兩種資料庫各約 400 項比對，全部符合。

| 系統角色 | 任務成員身分                 | 動作                         | 資料狀態／輸入                                                  | 預期                                                                 | 實際 |
| :------- | :--------------------------- | :--------------------------- | :-------------------------------------------------------------- | :------------------------------------------------------------------- | :--- |
| 一般     | 標記員                       | 讀題目                       | 自己的                                                          | `200`；每則恰好四個值；沒有發言者、回覆自己與找不到的回覆都是 `null` | 相同 |
| 一般     | 標記員                       | 讀題目                       | 別人的                                                          | `404`，和不存在的逐字相同                                            | 相同 |
| 一般     | 標記員                       | 讀題目                       | 兩個任務只有答案、切分與個資不同                                | 本文與標頭逐字相同，只先換掉識別碼與時間                             | 相同 |
| 一般     | 另一位標記員、負責人兼標記員 | 讀題目                       | 同一筆；別人已經送出                                            | 只有自己的作答，找不到別人的標記                                     | 相同 |
| 一般     | 只是審核員；沒有角色         | 讀題目、存草稿、送出         | 四種作用角色                                                    | `404`                                                                | 相同 |
| 一般     | 負責人兼標記員               | 讀題目                       | 以審核員、負責人、管理員的身分                                  | `404`                                                                | 相同 |
| 未登入   | —                            | 讀題目                       | —                                                               | `401`                                                                | 相同 |
| 一般     | 剛失去標記員角色             | 讀題目                       | —                                                               | `404`，和沒有角色的人逐字相同                                        | 相同 |
| 一般     | 標記員                       | 存草稿、送出                 | 標在沒有文字的那一則、超出那一則                                | `400`，`out_of_text`                                                 | 相同 |
| 一般     | 標記員                       | 存草稿、送出                 | 第 9 則、比則數多一、沒有寫第幾則；三元組的一端在不存在的那一則 | `400`，`segment_missing`                                             | 相同 |
| 一般     | 標記員                       | 存草稿、送出                 | 第 0 則、第 1.5 則、`"3"`、負的起點、同時有段落                 | `400`，`invalid_shape`                                               | 相同 |
| 一般     | 標記員                       | 存草稿、送出                 | 別則的文字；位置用瀏覽器的長度算                                | `400`，`text_mismatch`                                               | 相同 |
| 一般     | 標記員                       | 存草稿、送出                 | 同一則裡相交                                                    | `400`，`overlap`                                                     | 相同 |
| 一般     | 標記員                       | 存、再存、送出、改了再送兩次 | 第 3 則與編號相同的第 4 則；跨行；沒有位置的實體；三元組跨三則  | 每一版讀回的和送出的相同，第幾則沒有變                               | 相同 |
| 一般     | 標記員                       | 已送出之後存草稿             | —                                                               | `409`，存著的不變                                                    | 相同 |

每一種 `400` 之後都再讀一次：版本沒有變、什麼都沒有寫入，回應沒有文字、編號與則數。

### 瀏覽器實測

兩種瀏覽器做同一串動作，標記、清單、句子與存下的內容都相同。差別只有 WebKit 按了按鈕之後焦點不在按鈕上，這是它一向的行為。

- **滑鼠**：往右選、往左選都對；表情符號之後的位置照字元算；同一則裡可以跨行。連點三下選到整則，連點兩下選到一個詞
- **兩則之間**：往下拖、往上拖、跨過沒有文字的那一則，都是「無法跨發言標記，請在同一則發言內選取」，清單不變；下一次選對就不見
- **在外面放開**：視窗的上、下、左、右外面與「儲存草稿」上，都是同一句，沒有送出請求。在同一列往右拖過頭 8px 與 60px，仍選到那一則的結尾；拖過 200px 是同一句
- **鍵盤**：`Tab` 進去是第 1 則，上下鍵跳過沒有文字的第 4 則；按住 `Shift` 停在那一則的結尾；`Esc` 取消；`Alt` 加右方向鍵換筆。讀螢幕聽到「原始文本 陳大文 #3」
- **手指**（Chromium 模擬 Pixel 7）：停 0.8 秒才加進清單；再拖一端是同一筆；拖到另一則時說同一句，原來的範圍不變；只點一下沒有動作
- **三元組**：第 1 則的實體、第 2 則的一段、第 3 則的實體組成一筆，反過來也行；刪除第 1 則的實體，用到它的兩筆一起不見
- **兩塊**：在同一則標同樣的位置互不影響；「純文字」只管自己那一塊，圈選照常，儲存狀態不變
- **預填**：八個實體帶進六個：一個畫出來，一個和它重疊，一個依文字找到第 3 則，三個沒有位置。寫出 1 個重疊、3 個無法定位，另兩句寫明沒帶入的是哪一段、為什麼。刪掉第一個之後，被擋住的畫出來、那一句不見。沒有修改就能儲存、送出，讀回相同
- **那一則不見了**：把存著的草稿直接改成第 9 則、超出第 3 則、沒有寫第幾則。打開時算進「無法定位」（超出的畫到那一則的結尾）；送出被擋，中文與英文各是規格的那一句；刪除重標後送得出去
- **沒有設定對話串欄位**：一句說明、展開的原始 JSON、「無法判定」，沒有類型與建構器；反白可以複製，沒有標記；填了理由就送得出去
- **其他題目**：一段文字的那一筆照一般文字標，位置沒有第幾則；整串沒有文字只有一句「沒有內容」；單選的對話串只在題目卡，自由文本的只在它那一塊，都沒有顯示按鈕；沒有設定編號與發言者時是 `#1`、`#2`，沒有頭像
- **寬度與外觀**：375、390、768、1024、1440，兩種語言、淺色與深色。整頁沒有左右捲動，沒有東西超出淡底；拒絕的句子一直在操作列上面 8px；對話串裡的字對比都至少 4.5
- 沒有 JavaScript 錯誤；除了登入前問身分的 `401`，沒有失敗的請求

**新增任務沒有變**：`task-new-preview-look.spec.ts`、`task-new-dialogue.spec.ts` 相對 `main` 一個字都沒有改，20 則全部通過；只有連點三下照裁定改了。

### 畫面對照

原型是 `annotation/annotation-workspace#role-annotator` 的 `T013`，放同一串五則。數字是像素；位置從淡底的左上角算。

| 區塊       | 視窗寬度       | 畫面狀態                       | 預期                                               | 實際（原型／前端）                                      | 結果                               |
| :--------- | :------------- | :----------------------------- | :------------------------------------------------- | :------------------------------------------------------ | :--------------------------------- |
| 對話串的底 | 1440、768、390 | `dialogue_prefill`             | 淡底、裡面是按鈕與五列，不左右捲                   | 寬 530、246、292，兩邊相同；多出的寬度 0                | 相符                               |
| 顯示按鈕   | 1440、390      | 同上                           | 靠左並排；按第二顆底線全部不見                     | 左 12、116／12、118；高 32／30，ui-design 定為 30       | 相符；E1、E2                       |
| 一則發言   | 1440           | 同上                           | 頭像在左，文字和發言者對齊；回覆往右 32            | 頭像、文字的位置兩邊完全相同；編號差 1 到 5             | 相符；E1、E2；W1、W5               |
| 一則發言   | 390、768       | 同上                           | 回應標記放不下就換行；縮排 32                      | 縮排相同；390 的 #1，原型同一行、前端換行，因為字寬差 2 | 相符                               |
| 一則發言   | 390、768       | 40 個字的名字與編號            | 折行，頭像 28，不左右滑                            | `annotation-dialogue-reading.spec.ts`，五種寬度         | 相符                               |
| 清單       | 1440、390      | `dialogue_prefill`             | `(#0: 3, 15)` 與「刪除」同一行；沒有位置就沒有括號 | 文字相同                                                | 相符；E2                           |
| 圈選提示   | 1440、390      | 從一則拖到下一則               | 不必捲動就看得到，不蓋住操作列                     | 離操作列 8                                              | 已核可例外 W3（維護者 2026-12-24） |
| 兩行數量   | 1440           | 有重疊與定位不到的             | 在對話串與實體類型之間，重疊在上                   | 12px，淺色 `rgb(185 28 28)`、深色 `rgb(248 113 113)`    | 相符                               |
| 原始 JSON  | 1440、390      | 沒有設定                       | 說明、JSON、「無法判定」；可收合                   | 標題 14px；內容 13px、等寬、上緣 8                      | 相符；E3；W2                       |
| 題目卡     | 1440           | 對話串加單選                   | 同樣的列，沒有顯示按鈕，沒有第二份                 | 相符                                                    | 已核可例外 W4（維護者 2026-12-24） |
| 整個中欄   | 768、1024      | 同上                           | 縮排的列一行十個字以上                             | 12 個字                                                 | 相符                               |
| 理由欄     | 390            | 畫面高度縮成 480，當作鍵盤彈出 | 理由欄看得到，沒有東西浮在上面                     | 理由欄在 186 到 250，沒有被蓋住                         | 相符                               |

`node scripts/compare-prototype-impl.mjs openspec/changes/dialogue-answering/style-map.json --frontend http://localhost:5418`，結束碼 0：

```text
compare-prototype-impl: openspec/changes/dialogue-answering/style-map.json, design/prototype -> http://localhost:5418
EXCEPTION E1 對話串 1440 › 顯示按鈕（按下） [light, dark] font-size: 12.8px -> 13px
EXCEPTION E1 對話串 1440 › 顯示按鈕（沒按） [light, dark] font-size: 12.8px -> 13px
EXCEPTION E2 對話串 1440 › 顯示按鈕（沒按） [light] color: no difference
EXCEPTION E2 對話串 1440 › 顯示按鈕（沒按） [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E1 對話串 1440 › 頭像 [light, dark] font-size: 12.8px -> 13px
EXCEPTION W1 對話串 1440 › 頭像 [light] background-color: rgb(212 247 218) -> rgb(234 217 203)
EXCEPTION W1 對話串 1440 › 頭像 [light] color: rgb(31 122 47) -> rgb(135 66 29)
EXCEPTION W1 對話串 1440 › 頭像 [dark] background-color: rgb(212 247 218) -> rgb(75 67 47)
EXCEPTION W1 對話串 1440 › 頭像 [dark] color: rgb(31 122 47) -> rgb(244 217 126)
EXCEPTION E2 對話串 1440 › 發言編號 [light] color: no difference
EXCEPTION E2 對話串 1440 › 發言編號 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E2 對話串 1440 › 回應標記 [light] color: no difference
EXCEPTION E2 對話串 1440 › 回應標記 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E2 對話串 1440 › 實體的位置 [light] color: no difference
EXCEPTION E2 對話串 1440 › 實體的位置 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E1 對話串 390 › 顯示按鈕（按下）（手機） [light, dark] font-size: 12.8px -> 13px
EXCEPTION E1 對話串 390 › 顯示按鈕（沒按）（手機） [light, dark] font-size: 12.8px -> 13px
EXCEPTION E2 對話串 390 › 顯示按鈕（沒按）（手機） [light] color: no difference
EXCEPTION E2 對話串 390 › 顯示按鈕（沒按）（手機） [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E1 對話串 390 › 頭像（手機） [light, dark] font-size: 12.8px -> 13px
EXCEPTION W1 對話串 390 › 頭像（手機） [light] background-color: rgb(212 247 218) -> rgb(234 217 203)
EXCEPTION W1 對話串 390 › 頭像（手機） [light] color: rgb(31 122 47) -> rgb(135 66 29)
EXCEPTION W1 對話串 390 › 頭像（手機） [dark] background-color: rgb(212 247 218) -> rgb(75 67 47)
EXCEPTION W1 對話串 390 › 頭像（手機） [dark] color: rgb(31 122 47) -> rgb(244 217 126)
EXCEPTION E2 對話串 390 › 發言編號（手機） [light] color: no difference
EXCEPTION E2 對話串 390 › 發言編號（手機） [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E2 對話串 390 › 回應標記（手機） [light] color: no difference
EXCEPTION E2 對話串 390 › 回應標記（手機） [dark] color: rgb(161 161 170) -> rgb(156 163 175)
refused, not on this machine: https://fonts.googleapis.com
not compared: text content, DATA (colours that come with the task), EXCEPTION (rows of ui-design.md)
TOTAL: 17 element(s), 0 difference(s), 0 data colour(s), 28 exception(s), 0 error(s)
```

### 待維護者確認

| 出處與編號   | 區塊                       | 與原型的差異                         | 量測值（原型／前端）                                                                                                         |
| :----------- | :------------------------- | :----------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| ui-design W1 | 頭像                       | 八個資料色，深色主題自動換           | 第一則：淺色底 `rgb(212 247 218)`／`rgb(234 217 203)`；深色底同左／`rgb(75 67 47)`。八色會重複：這次「陳大文」與「客服」同色 |
| ui-design W2 | 沒有設定對話串欄位         | 多一則說明，不畫類型與建構器         | 說明 14px，淺色字 `rgb(29 78 216)`、深色 `rgb(96 165 250)`                                                                   |
| ui-design W3 | 圈選提示                   | 黏在看得到的那一段底部，有底色與框   | 原型在原文正下方；前端在操作列上面 8px                                                                                       |
| ui-design W4 | 題目卡與自由文本裡的對話串 | 有頭像、縮排與回應標記               | 縮排 0／32px                                                                                                                 |
| ui-design W5 | 沒有文字的發言             | 寫「沒有內容」；整串都沒有時只寫一次 | 不適用                                                                                                                       |
| ui-design W6 | 連點三下                   | 選到整則                             | 不適用                                                                                                                       |

待確認單是 #1470；維護者 2026-12-24 接受 W1 到 W6，見[裁定](https://github.com/label-suite/label-suite/issues/1470#issuecomment-8027385107)。真的手機也由它看，還沒有試。

補寫的字（規格與原型都沒有）：無。N1 到 N4 已由 #1403 寫進規格。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                                           | 結果 |
| :----------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | 同一條路徑走過實體加關係、只有序列標註、單選、自由文本；清單多一種虛構的輸出類型與來自它的關係，不改程式就能圈選、存、送、讀回（`annotation-workspace-page.dialogue-marks.test.tsx`、`answer_check_cases.json`）                   | 通過 |
| 6 測試集答案不外露 | 五種人與未登入、四種作用角色、每一筆題目，加上每一種拒絕的回應：找不到答案、切分、個資、輸出、沒有用途與沒指到的子欄位，也看不到別人的標記。只差受保護內容的兩個任務逐字相同。紀錄檔、左欄與外框由 `test_dialogue_isolation.py` 驗 | 通過 |

沒有設定對話串欄位時，那一欄整欄都看得到，包含每一個子欄位。這是契約寫明的：那一欄匯入時就分類為可公開。

### 刻意打破規則

在另一份複本裡一次改壞一條，看負責的測試變紅。工作區的程式沒有動過。

| #   | 改壞什麼                     | 紅了幾則 | 其中一則                                                                                       |
| :-- | :--------------------------- | -------: | :--------------------------------------------------------------------------------------------- |
| B1  | 回覆自己也算回覆             |        2 | `test_every_dialogue_of_the_shared_list`                                                       |
| B2  | 編號重複時取最後一則         |        3 | `test_each_part_of_a_relation_has_its_own_turn`                                                |
| B3  | 一則文字都沒有時照樣逐則給   |        8 | `test_a_dialogue_without_any_text_builds_no_turn`                                              |
| B4  | 第幾則從 0 算                |       48 | `test_every_answer_of_the_shared_list`                                                         |
| B5  | 原始內容上的標記照收         |       10 | `test_without_dialogue_fields_only_unable_to_determine_is_taken`                               |
| B6  | 相交不分是哪一則             |       11 | `test_every_answer_of_the_shared_list`                                                         |
| B7  | 對話串欄位自己也能當預填來源 |        4 | `test_nothing_that_is_marked_gets_out_of_a_dialogue`                                           |
| B8  | 子欄位是物件時也給           |        8 | `test_nothing_that_is_marked_gets_out_of_a_dialogue`                                           |
| F1  | 拖到對話串外面放開不算跨發言 |        2 | `treats a drag that is let go outside the dialogue as one inside it`                           |
| F2  | 出現兩次時取第一次           |       15 | `一段文字的那一筆也說有幾個: and draws all that overlap`                                       |
| F3  | 那一則不存在時不數           |        3 | `[04-02-S462] 對話串記的發言不存在時擋下提交 (en)`                                             |
| F4  | 上下鍵停在沒有文字的發言     |        1 | `goes over a turn without a text, and stops at the first and the last`                         |
| F5  | 連點三下多留第二下的詞       |        5 | `連點三下選整則發言: exactly one entity, with the type chosen before`                          |
| F6  | 送出的第幾則從 0 算          |       36 | `[04-02-S458] 三元組的三個部分各記所屬發言`                                                    |
| F7  | 重疊的都畫                   |       12 | `[04-02-S129] 重疊實體顯示數量: the later one is not drawn, and stays as it is`                |
| F8  | 反白歧義取第一次             |        3 | `[04-02-S460] says it cannot tell the place when the page shows other words, and guesses none` |

### 數字

這次沒有重量，取自 `design.md` D5：20,000 則、5,000 個標記、一個標記區塊，每個 5 次的中位數。

| 動作                         | 結果            | 最長    | 上限   |
| :--------------------------- | :-------------- | :------ | :----- |
| 平台回完一筆題目，兩種資料庫 | 0.23 到 0.28 秒 | 0.34 秒 | 2 秒   |
| 收到回應到可以圈選           | 1.04 秒         | 1.11 秒 | 4 秒   |
| 放開滑鼠到標記畫好           | 0.10 秒         | 0.12 秒 | 0.3 秒 |
| 切換兩種顯示                 | 0.27 秒         | 0.30 秒 | 1 秒   |
| 平台檢查一次送出，兩種資料庫 | 0.21 到 0.36 秒 | 0.40 秒 | 2 秒   |

500 則時都在 0.1 秒以內。最後一則找得到、捲得到、標得起來。Firefox 與 WebKit 也做得完，比較慢。

### DoD

| 項目                       | 結果                                                                                                                                                                                                                                                                                                               |
| :------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 情境、規格頁的列、畫面對照 | 通過                                                                                                                                                                                                                                                                                                               |
| 對話串的後端測試           | SQLite 774 passed（10 個檔）；PostgreSQL 87 passed（8 個檔）                                                                                                                                                                                                                                                       |
| 對話串的 E2E               | 三支共 25 則通過；新增任務兩支 20 則通過                                                                                                                                                                                                                                                                           |
| CI                         | **還沒有結果，不算通過**：`c5b661329` 正在排隊，之前的都被新的提交取消。`c6d199c45` 上跑完的只有 `frontend`、`scenario-coverage`、`specs`、`docs-site`、`scripts-tests` 等，都通過；`hooks` 失敗是缺陷 1，已修。後端兩種資料庫的整套、`coverage`、E2E 的整套、`api-contract`、`compose` 要在最後的版本全綠才能合併 |
| Alembic 升、降、再升       | 本單沒有 migration                                                                                                                                                                                                                                                                                                 |
| 樣式腳本                   | 結束碼 0                                                                                                                                                                                                                                                                                                           |
| 受影響文件同步             | 通過：五份常駐文件都已依實作校正，找不到「還不能作答」的舊說法                                                                                                                                                                                                                                                     |

### 帳本與進度欄

`ops` 歸檔時更新，`acceptance-verifier` 沒有改。

- `scenario-ledger.json`：48 條結清。帳本上有 38 條指向 #1318：35 條 `moved`，S133、S135 與 03-02-S47 是 `partial`；另外 10 條（S120、S122～S124、S126～S128、S130～S132）沒有條目
- 04-02 的進度：對話串的整合預覽，S119～S133、S135、S330、S440～S468 完整
- 03-02 的進度：S47、S280 完整

### 移交

2026-12-24 查過都還開著。沒有要別張補驗的 Scenario，以下是接著做的人要知道的。

| 接手         | 要知道的                                                                                          |
| :----------- | :------------------------------------------------------------------------------------------------ |
| #1228        | 題目的 `turns`、`DialogueSources`、`check_answer` 直接用；S336、S352、S353 由它驗，已列在它的本文 |
| #1319        | 只能看時對話串已經做好，兩個顯示按鈕照樣能切                                                      |
| #1339、#1351 | 位置寫成 `#編號` 加起訖；編號由 `item_turns` 換，不存進作答                                       |
| #1258、#784  | 沒有所屬發言的實體是合法的；相交只在同一則裡比                                                    |

### 人工驗收步驟（留作紀錄）

1. **啟動**：不設 `DATABASE_URL`，用 SQLite。`cd backend && uv run alembic upgrade head && CORS_ALLOWED_ORIGINS=http://localhost:5418 uv run uvicorn app.main:create_app --factory --host localhost --port 8418`。另一個終端機：`cd frontend && VITE_API_BASE_URL=http://localhost:8418 pnpm exec vite --host localhost --port 5418 --strictPort`
2. **帳號**：系統管理員在 `/admin/user-management` 建立專案負責人甲、標記員乙、審核員丙，密碼從設定密碼的連結自己設
3. **準備**：甲建立任務，匯入幾筆對話，每則有文字、發言者、編號與回覆對象，其中一則沒有文字；設定對話串欄位，輸出選實體辨識與關係識別；加入乙、丙，發布試標。另建一個一樣、但不設定對話串欄位的任務
4. **讀**：乙從「標記作業」點進去。一則一列，有頭像、名字與 `#編號`；回覆別則的往右縮一層，寫「跨發言 · 回應 #…」；沒有文字的那一則寫「沒有內容」
5. **標**：點一個類型，在第 3 則拖過幾個字 → 清單多一列，寫 `(#3: 起, 訖)`，原文有底線
6. **純文字**：按「純文字」 → 底線不見，清單不變；再拖一段 → 清單多一列；按「顯示已標實體」 → 全部畫出來
7. **三元組**：在第 1 則與第 3 則各標一個實體，分別放進 `E1/Arg1`、`E2/Arg2`，第 2 則的一段放進 `Relation`，按「新增」 → 三個位置各寫自己的編號
8. **存與送**：按「儲存草稿」，重新整理 → 標記都在原來的那一則；按「送出標記」 → 換到下一筆
9. **失敗路徑**：從一則拖到下一則，或拖到「儲存草稿」上放開 → 「無法跨發言標記，請在同一則發言內選取」，清單不變。打開沒有設定的那個任務 → 原始 JSON 與一句說明，標不起來；勾「無法判定」並填理由 → 送得出去。以丙打開乙的網址 → 「找不到這個任務」
10. **收尾**：停掉兩個程式，刪掉 `backend/` 裡的 SQLite 檔

### 缺陷

1. **[High] 新增的測試檔沒有接進 CI**（已修正）
   - 對應：`tasks.md` 11.1、12.2；DoD「CI 全部通過」
   - 預期／實際：`c6d199c45` 新增 `scripts/tests/measure-dialogue-view.test.mjs`，但 `.github/workflows/ci.yml` 沒有任何 job 跑它。`hooks` 在三種系統都失敗：「is not run by any CI job」
   - 重現：`bash scripts/tests/ci-wiring-tests.sh`
   - 修法：加進 `ci.yml` 的兩份清單，在 `measure-annotation-reads.test.mjs` 旁邊
   - 負責角色：`backend-developer`
   - 重驗：`aa8cdeeae` 把它加進 `ci.yml` 的兩份清單。`bash scripts/tests/ci-wiring-tests.sh` 通過，那支測試 8 則通過

### 觀察

- **標記落在沒有文字的那一則**：清單有它，原文沒有畫，也不算進「無法定位」。只有直接改資料庫才做得到，平台不收；送出時會說明。不算缺陷
- **一般文字拖過頭就選不到**：拖到那一塊外面 60px 放開，一般文字沒有反應，反白還留著；對話串會選到結尾或說明原因。這是原有的行為，本單沒有改一般文字的這一部分
- **對比**：`PER` 的類型鈕與按下的 `E1/Arg1` 是 4.47，淺色的 `ORG`、`LOC` 是 2.54、2.15，左欄的「已儲存」是 4.40。都是本單之前就有的
- 本機測試資料庫若在合併前跑過本分支的 migration，會少一張表而發布失敗。要換一個新的檔案；`main` 還沒有這兩個 migration，正式的升版不受影響

### 沒有查到的

- **真的手機沒有看過**：手指是 Chromium 模擬的。D5 記下模擬的手機在兩萬則時很慢，標一筆要 10.8 秒，真的手機是不是這樣沒有查
- 真的 Safari：看的是 Playwright 的 WebKit。它不收 `http://localhost` 的安全 Cookie，所以請求由測試程式代送到真的平台
- WebKit 的手指、真的讀螢幕軟體、手機鍵盤彈出時的畫面；Firefox 只有 D5 的量測
- 兩萬則的時間沒有重量

### 待處理

無。
