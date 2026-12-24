## 驗收：annotation-submission

結論：**不通過**，要先修[缺陷](#缺陷) 1、2、3（待維護者確認 6 筆，見[該節](#待維護者確認)）

225 個情境都有證據，沒有一個失敗。規格頁的 64 條有 61 條完整、3 條一部分。Hard Rule 5 與 6 成立。擋住的是：外殼自己的通知會蓋住兩顆按鈕（規格 04-02 §中欄下方：操作列 第 8 條）、不能再存的原因讀螢幕聽不到（`ui-design.md` 寫了要說），與一份沒有跟著改的文件。其他的缺陷是 Low 或缺測試，不擋。

各項是在哪個版本驗的，最後是 `940c08f85`：

- **畫面**：瀏覽器實測與規則破壞在 `cde08e745`；`879f50227`（下一筆改到 commit 之後才找）之後，在清單中間與最後又各送出一次。之後畫面的程式沒有改
- **平台**：各項的版本寫在[平台部分怎麼驗的](#平台部分怎麼驗的)
- **CI**：`879f50227`，見 [DoD](#dod)

證據有五種：自動測試（逐則讀過斷言）、規則破壞（一次改壞一條，看測試變紅）、API 實測（自己的服務，兩種資料庫）、瀏覽器實測（自己的前後端），與 CI。

### Scenario 結果

「一部分」是剩下的由別張單驗。「瀏覽器實測」是測試之外，另外在真的瀏覽器操作過。同一個名字在兩邊都有的，是同一個情境各驗一半。

#### 畫面決定的（161 個）

| 規格                       | Scenario                                   | 規格頁驗收標準 | 證據                                                                                                                                                           | 結果           |
| :------------------------- | :----------------------------------------- | :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------- |
| annotation-saving          | 各種寬度的操作列                           | 無             | `annotation-action-row-layout.spec.ts`；瀏覽器實測                                                                                                             | 通過           |
| annotation-saving          | 寫入期間不送第二次                         | 無             | `annotation-workspace-page.submission.test.tsx`；瀏覽器實測                                                                                                    | 通過           |
| annotation-saving          | 剛載入是尚未儲存                           | 04-02-S161     | `annotation-workspace-page.submission.test.tsx`；瀏覽器實測                                                                                                    | 通過           |
| annotation-saving          | 編輯後立刻變成有未儲存變更                 | 04-02-S162     | `annotation-workspace-page.submission.test.tsx`；瀏覽器實測                                                                                                    | 通過           |
| annotation-saving          | 存了草稿顯示時間                           | 04-02-S163     | `annotation-submission.spec.ts`、`annotation-workspace-page.submission.test.tsx`；瀏覽器實測                                                                   | 通過           |
| annotation-saving          | 重新整理後時間還在                         | 04-02-S164     | `annotation-submission.spec.ts`；瀏覽器實測                                                                                                                    | 通過           |
| annotation-saving          | 切換樣本不產生已儲存                       | 04-02-S165     | `annotation-submission.spec.ts`、`annotation-workspace-page.submission.test.tsx`；瀏覽器實測                                                                   | 通過           |
| annotation-saving          | 切回來不沿用前一筆狀態                     | 04-02-S166     | `annotation-workspace-page.submission.test.tsx`                                                                                                                | 通過           |
| annotation-saving          | 沒有操作時指示器不自行變動                 | 04-02-S167     | `annotation-workspace-page.submission.test.tsx`                                                                                                                | 通過           |
| annotation-saving          | 審核員看不到這個指示器                     | 04-02-S168     | `action-row.test.tsx`                                                                                                                                          | 通過（一部分） |
| annotation-saving          | 任一區塊沒完成就擋                         | 04-02-S160     | `annotation-workspace-page.blocked.test.tsx`；瀏覽器實測                                                                                                       | 通過           |
| annotation-saving          | 阻擋的送出不導頁                           | 04-02-S173     | `annotation-workspace-page.blocked.test.tsx`；瀏覽器實測                                                                                                       | 通過           |
| annotation-saving          | 無法判定要填理由                           | 04-02-S141     | `annotation-workspace-page.blocked.test.tsx`；瀏覽器實測                                                                                                       | 通過           |
| annotation-saving          | 多個輸出類型各自判定                       | 04-02-S142     | `annotation-workspace-page.blocked.test.tsx`                                                                                                                   | 通過           |
| annotation-saving          | 沒標任何範圍要擋                           | 04-02-S103     | `annotation-workspace-page.blocked.test.tsx`、`answer-check.test.ts`                                                                                           | 通過           |
| annotation-saving          | 中點不算作答                               | 04-02-S92      | `annotation-workspace-page.blocked.test.tsx`、`score-control.test.tsx`                                                                                         | 通過           |
| annotation-saving          | 預填值不合法要擋                           | 04-02-S89      | `annotation-workspace-page.blocked.test.tsx`、`output-block.prefill.test.tsx`                                                                                  | 通過           |
| annotation-saving          | 範圍起訖不合法要擋                         | 04-02-S102     | `annotation-workspace-page.blocked.test.tsx`、`answer-check.test.ts`                                                                                           | 通過           |
| annotation-saving          | 配對任務的範圍超出所在那一段時擋下提交     | 04-02-S293     | `annotation-workspace-page.blocked.test.tsx`                                                                                                                   | 通過           |
| annotation-saving          | 配對任務記的段落不存在時擋下提交           | 04-02-S297     | `annotation-workspace-page.blocked.test.tsx`                                                                                                                   | 通過           |
| annotation-saving          | 配對任務缺一邊要擋                         | 04-02-S75      | `annotation-workspace-page.blocked.test.tsx`、`question-card.test.tsx`                                                                                         | 通過           |
| annotation-saving          | 輸出類型是空的要擋                         | 04-02-S05      | `annotation-workspace-page.answering.test.tsx`、`annotation-workspace-page.blocked.test.tsx`                                                                   | 通過           |
| annotation-saving          | 有預填就以實際值初始化                     | 04-02-S146     | `annotation-answering-prefill.spec.ts`、`annotation-workspace-page.blocked.test.tsx`                                                                           | 通過           |
| annotation-saving          | 不合法的預填不帶入                         | 04-02-S321     | `annotation-workspace-page.blocked.test.tsx`、`output-block.prefill.test.tsx`                                                                                  | 通過           |
| annotation-saving          | 對話串的項目還不能送出                     | 無             | `annotation-workspace-page.blocked.test.tsx`                                                                                                                   | 通過           |
| annotation-saving          | 存檔後標籤即時更新                         | 04-02-S10      | `annotation-workspace-page.submission.test.tsx`；瀏覽器實測                                                                                                    | 通過           |
| annotation-saving          | 版本衝突擋覆寫                             | 04-02-S169     | `annotation-submission.spec.ts`、`annotation-workspace-page.results.test.tsx`；瀏覽器實測                                                                      | 通過           |
| annotation-saving          | 不是自己的了就說沒有存入                   | 04-02-S401     | `annotation-workspace-page.results.test.tsx`；瀏覽器實測                                                                                                       | 通過           |
| annotation-saving          | 沒有重新打開就按下去                       | 無             | `annotation-workspace-page.results.test.tsx`                                                                                                                   | 通過           |
| annotation-saving          | 沒有收到回應時說不確定                     | 04-02-S407     | `annotation-workspace-page.results.test.tsx`；瀏覽器實測                                                                                                       | 通過           |
| annotation-saving          | 斷線之後去看別筆再回來                     | 無             | `annotation-workspace-page.results.test.tsx`                                                                                                                   | 通過           |
| annotation-saving          | 別的分頁已經送出就不能存草稿               | 04-02-S408     | `annotation-workspace-page.results.test.tsx`；瀏覽器實測                                                                                                       | 通過           |
| annotation-saving          | 不合設定或太大的內容不寫入                 | 04-02-S415     | `annotation-workspace-page.results.test.tsx`                                                                                                                   | 通過           |
| annotation-saving          | 結果回來時已經在別筆                       | 無             | `annotation-workspace-page.results.test.tsx`；瀏覽器實測                                                                                                       | 通過           |
| annotation-saving          | 提交後載入下一筆                           | 04-02-S170     | `annotation-submission.spec.ts`；瀏覽器實測                                                                                                                    | 通過           |
| annotation-saving          | 送出清單最後一筆後從頭找                   | 04-02-S324     | `annotation-submission.spec.ts`；瀏覽器實測                                                                                                                    | 通過           |
| annotation-saving          | 全部提交後返回清單                         | 04-02-S171     | `annotation-submission.spec.ts`；瀏覽器實測                                                                                                                    | 通過           |
| annotation-saving          | 返回清單時狀態都在                         | 04-02-S172     | `annotation-submission.spec.ts`                                                                                                                                | 通過           |
| annotation-saving          | 側欄返回不必另外轉發                       | 04-02-S288     | `annotation-submission.spec.ts`                                                                                                                                | 通過           |
| annotation-saving          | 送出之前就說明之後不能改                   | 04-02-S413     | `annotation-final-answer.spec.ts`；瀏覽器實測                                                                                                                  | 通過           |
| annotation-saving          | 已送出的那一行                             | 無             | `annotation-workspace-page.submission.test.tsx`；瀏覽器實測                                                                                                    | 通過           |
| annotation-saving          | 只有一行                                   | 無             | `annotation-workspace-page.results.test.tsx`                                                                                                                   | 通過           |
| annotation-saving          | 也負責審核或管理的人送出後不能再改         | 04-02-S412     | `annotation-final-answer.spec.ts`；瀏覽器實測                                                                                                                  | 通過           |
| annotation-saving          | 八種控制項都只能看                         | 無             | `annotation-workspace-page.final.test.tsx`、`read-only.test.tsx`                                                                                               | 通過           |
| annotation-saving          | 改到一半時加上角色                         | 無             | `annotation-workspace-page.final.test.tsx`；瀏覽器實測                                                                                                         | 通過           |
| annotation-unsaved-work    | 沒存的內容換筆還在                         | 04-02-S397     | `annotation-workspace-page.unsaved.test.tsx`；瀏覽器實測                                                                                                       | 通過           |
| annotation-unsaved-work    | 存過草稿就整筆照草稿                       | 04-02-S403     | `annotation-workspace-page.unsaved.test.tsx`                                                                                                                   | 通過           |
| annotation-unsaved-work    | 三種都有時                                 | 無             | `annotation-workspace-page.unsaved.test.tsx`                                                                                                                   | 通過           |
| annotation-unsaved-work    | 兩件事分開                                 | 無             | `annotation-workspace-page.unsaved.test.tsx`；瀏覽器實測                                                                                                       | 通過           |
| annotation-unsaved-work    | 關閉頁籤前列出沒存的幾筆                   | 04-02-S398     | `annotation-workspace-page.unsaved.test.tsx`；瀏覽器實測                                                                                                       | 通過           |
| annotation-unsaved-work    | 取消就留著，放棄才關閉                     | 04-02-S399     | `annotation-unsaved-work.spec.ts`、`annotation-workspace-page.unsaved.test.tsx`；瀏覽器實測                                                                    | 通過           |
| annotation-unsaved-work    | 關閉背景的頁籤                             | 無             | `annotation-workspace-page.unsaved.test.tsx`                                                                                                                   | 通過           |
| annotation-unsaved-work    | 重新整理前瀏覽器先問                       | 04-02-S400     | `annotation-unsaved-work.spec.ts`；瀏覽器實測                                                                                                                  | 通過           |
| annotation-unsaved-work    | 進不去的頁面不留沒存的內容                 | 04-02-S410     | `annotation-workspace-page.unsaved.test.tsx`；瀏覽器實測                                                                                                       | 通過           |
| annotation-unsaved-work    | 下一個人看不到                             | 無             | `annotation-workspace-page.unsaved.test.tsx`；瀏覽器實測                                                                                                       | 通過           |
| annotation-unsaved-work    | 換了帳號就清掉                             | 無             | `annotation-workspace-page.unsaved.test.tsx`；瀏覽器實測                                                                                                       | 通過           |
| annotation-unsaved-work    | 認得出是上一輪的內容                       | 無             | `annotation-workspace-page.unsaved.test.tsx`、`unsaved-answers.test.ts`                                                                                        | 通過           |
| annotation-unsaved-work    | 看別筆的時間不算進這一筆                   | 04-02-S405     | `use-lead-time.test.tsx`（`[04-02-S405]`）                                                                                                                     | 通過           |
| annotation-answer-controls | 勾了只清空那一塊                           | 無             | `annotation-card.test.tsx`                                                                                                                                     | 通過           |
| annotation-answer-controls | 整合時兩個勾選                             | 無             | `annotation-card.test.tsx`、`entity-relation-control.test.tsx`                                                                                                 | 通過           |
| annotation-answer-controls | 哪些任務有這個選項                         | 無             | `annotation-card.test.tsx`；瀏覽器實測                                                                                                                         | 通過           |
| annotation-answer-controls | 勾無法判定只影響本區塊                     | 04-02-S138     | `annotation-card.test.tsx`；瀏覽器實測                                                                                                                         | 通過           |
| annotation-answer-controls | 取消後重新初始化                           | 04-02-S139     | `annotation-card.test.tsx`                                                                                                                                     | 通過           |
| annotation-answer-controls | 不允許無法判定時沒有繞過手段               | 04-02-S140     | `annotation-card.test.tsx`；瀏覽器實測                                                                                                                         | 通過           |
| annotation-answer-controls | 無法判定的理由最多 500 字                  | 04-02-S406     | `bypass-reason.test.tsx`                                                                                                                                       | 通過           |
| annotation-answer-controls | 整合模式勾實體的無法判定                   | 04-02-S143     | `entity-relation-control.test.tsx`                                                                                                                             | 通過           |
| annotation-answer-controls | 勾實體的無法判定會說明清除了三元組         | 04-02-S325     | `entity-relation-control.test.tsx`                                                                                                                             | 通過           |
| annotation-answer-controls | 整合模式勾關係的無法判定                   | 04-02-S144     | `entity-relation-control.test.tsx`                                                                                                                             | 通過           |
| annotation-answer-controls | 取消實體的無法判定時關係一起恢復           | 04-02-S328     | `entity-relation-control.test.tsx`                                                                                                                             | 通過           |
| annotation-answer-controls | 舊設定關掉的三種照樣有無法判定             | 04-02-S327     | `annotation-card.test.tsx`；瀏覽器實測                                                                                                                         | 通過           |
| annotation-answer-controls | 四個區塊標題是中文                         | 04-02-S37      | `annotation-card.test.tsx`                                                                                                                                     | 通過           |
| annotation-answer-controls | 沒有位置的一端不算用到                     | 無             | `relation-answering.test.tsx`                                                                                                                                  | 通過           |
| annotation-answer-controls | 再圈一次時選定的類型不變                   | 無             | `relation-answering.test.tsx`                                                                                                                                  | 通過           |
| annotation-answer-controls | 整合模式共用文本                           | 04-02-S116     | `entity-relation-control.test.tsx`                                                                                                                             | 通過           |
| annotation-answer-controls | 整合模式的實體可編輯                       | 04-02-S117     | `entity-relation-control.test.tsx`；瀏覽器實測                                                                                                                 | 通過           |
| annotation-answer-controls | 沒標任何範圍要擋                           | 04-02-S103     | `annotation-workspace-page.blocked.test.tsx`、`answer-check.test.ts`                                                                                           | 通過           |
| annotation-answer-controls | 範圍起訖不合法要擋                         | 04-02-S102     | `annotation-workspace-page.blocked.test.tsx`、`answer-check.test.ts`                                                                                           | 通過           |
| annotation-answer-controls | 每一種怎樣算已作答                         | 無             | `answer-check.test.ts`                                                                                                                                         | 通過           |
| annotation-answer-controls | 會清掉的                                   | 無             | `annotation-workspace-page.answering.test.tsx`                                                                                                                 | 通過           |
| annotation-answer-controls | 設定改了就重新開始                         | 無             | `annotation-workspace-page.answering.test.tsx`                                                                                                                 | 通過           |
| annotation-answer-controls | 不會清掉的                                 | 無             | `annotation-workspace-page.answering.test.tsx`                                                                                                                 | 通過           |
| annotation-answer-controls | 沒有任何寫入                               | 無             | `annotation-workspace-page.answering.test.tsx`                                                                                                                 | 通過           |
| annotation-prefill         | 重新讀取不蓋掉已改的                       | 無             | `annotation-workspace-page.answering.test.tsx`（「重新讀取的預填不再帶入」）                                                                                   | 通過           |
| annotation-prefill         | 有存下的作答就不帶入                       | 無             | `annotation-workspace-page.unsaved.test.tsx`（S403）、`annotation-card.test.tsx`（「沒有帶入預填就不說略過了什麼」）                                           | 通過           |
| annotation-workspace       | 單筆任務不出現雙欄                         | 04-02-S73      | `question-card.test.tsx`                                                                                                                                       | 通過           |
| annotation-workspace       | 配對任務的小標                             | 04-02-S74      | `annotation-answering-layout.spec.ts`、`question-card.test.tsx`                                                                                                | 通過           |
| annotation-workspace       | 配對任務缺一邊要擋                         | 04-02-S75      | `annotation-workspace-page.blocked.test.tsx`、`question-card.test.tsx`                                                                                         | 通過           |
| annotation-workspace       | 項目對名稱缺值時回退                       | 04-02-S76      | `question-card.test.tsx`                                                                                                                                       | 通過           |
| annotation-workspace       | 自由文本的背景參考在它自己的預覽裡         | 04-02-S77      | `annotation-card.test.tsx`                                                                                                                                     | 通過           |
| annotation-workspace       | 其餘七種由通用卡呈現                       | 04-02-S78      | `question-card.test.tsx`                                                                                                                                       | 通過           |
| annotation-workspace       | 不重複顯示兩張背景參考                     | 04-02-S79      | `question-card.test.tsx`                                                                                                                                       | 通過           |
| annotation-workspace       | 沒指定就不顯示空區塊                       | 04-02-S80      | `question-card.test.tsx`                                                                                                                                       | 通過           |
| annotation-workspace       | 題目與背景參考全文呈現                     | 04-02-S322     | `annotation-card.test.tsx`、`question-card.test.tsx`                                                                                                           | 通過           |
| annotation-workspace       | 題目的順序與全文                           | 無             | `question-card.test.tsx`                                                                                                                                       | 通過           |
| annotation-workspace       | 內容只當文字                               | 無             | `question-card.test.tsx`、`sample-content.test.tsx`                                                                                                            | 通過           |
| annotation-workspace       | 不是文字與沒有內容的欄位                   | 無             | `question-card.test.tsx`、`sample-content.test.tsx`                                                                                                            | 通過           |
| annotation-workspace       | 還不能作答的說明                           | 無             | `annotation-workspace-page.answering.test.tsx`；瀏覽器實測                                                                                                     | 通過           |
| annotation-workspace       | 輸出類型是空的要擋                         | 04-02-S05      | `annotation-workspace-page.answering.test.tsx`、`annotation-workspace-page.blocked.test.tsx`                                                                   | 通過           |
| annotation-workspace       | 缺少必要的設定                             | 無             | `unit/task/test_workspace_settings.py`、`annotation-workspace-page.answering.test.tsx`                                                                         | 通過           |
| annotation-workspace       | 選填的缺了照常                             | 無             | `unit/task/test_workspace_settings.py`                                                                                                                         | 通過           |
| annotation-workspace       | 四個快捷鍵真的有效                         | 04-02-S29      | `annotation-workspace-page.submission.test.tsx`、`use-sample-shortcuts.test.tsx`；瀏覽器實測                                                                   | 通過           |
| annotation-workspace       | 首筆的方向鍵無作用                         | 04-02-S30      | `use-sample-shortcuts.test.tsx`                                                                                                                                | 通過           |
| annotation-workspace       | 輸入框裡照常生效                           | 04-02-S33      | `annotation-workspace-page.submission.test.tsx`                                                                                                                | 通過           |
| annotation-workspace       | 停用時快捷鍵沒有作用                       | 無             | `use-sample-shortcuts.test.tsx`、`annotation-workspace-page.submission.test.tsx`（「已送出的那一行」）、`annotation-workspace-page.final.test.tsx`；瀏覽器實測 | 通過           |
| annotation-workspace       | 網址帶的那一筆就是作用中的那一筆           | 04-02-S02      | `annotation-workspace-open.spec.ts`                                                                                                                            | 通過           |
| annotation-workspace       | 左欄標題不帶回合                           | 04-02-S07      | `sample-column.test.tsx`                                                                                                                                       | 通過           |
| annotation-workspace       | 筆數仍按回合顯示                           | 04-02-S08      | `annotation-workspace-open.spec.ts`                                                                                                                            | 通過           |
| annotation-workspace       | 列的三態標籤                               | 04-02-S09      | `sample-row.test.tsx`                                                                                                                                          | 通過           |
| annotation-workspace       | 對話串的摘要標籤                           | 無             | `sample-row.test.tsx`                                                                                                                                          | 通過           |
| annotation-workspace       | 很長的清單可以用鍵盤                       | 無             | `sample-column.test.tsx`                                                                                                                                       | 通過           |
| annotation-workspace       | 寫入之後那一列立刻更新                     | 無             | `annotation-workspace-page.submission.test.tsx`；瀏覽器實測                                                                                                    | 通過           |
| annotation-workspace       | 進度摘要（標記員）                         | 04-02-S11      | `annotation-workspace-open.spec.ts`                                                                                                                            | 通過           |
| annotation-workspace       | 桌面很窄時的長進度                         | 無             | `annotation-workspace-layout.spec.ts`、`sample-navigation.test.tsx`                                                                                            | 通過           |
| annotation-workspace       | 首末筆按鈕停用                             | 04-02-S13      | `sample-navigation.test.tsx`                                                                                                                                   | 通過           |
| annotation-workspace       | 第 3 層（標記員）                          | 04-02-S16      | `annotation-workspace-open.spec.ts`                                                                                                                            | 通過           |
| annotation-workspace       | 只有一筆                                   | 無             | `sample-navigation.test.tsx`                                                                                                                                   | 通過           |
| annotation-workspace       | 只有第一次送出才加一                       | 無             | `annotation-workspace-page.submission.test.tsx`；瀏覽器實測                                                                                                    | 通過           |
| annotation-workspace       | 目前那一筆改派給別人                       | 無             | `annotation-workspace-page.results.test.tsx`、`use-annotation-workspace.test.tsx`；瀏覽器實測                                                                  | 通過           |
| annotation-workspace       | 後面的一筆改派之後仍走得過去               | 無             | `use-annotation-workspace.test.tsx`                                                                                                                            | 通過           |
| annotation-workspace       | 很長的清單在重讀途中換筆                   | 無             | `use-annotation-workspace.test.tsx`                                                                                                                            | 通過           |
| annotation-workspace       | 自動重讀有上限                             | 無             | `use-annotation-workspace.test.tsx`                                                                                                                            | 通過           |
| annotation-workspace       | 開著時退回草稿                             | 無             | `annotation-workspace-page.test.tsx`；瀏覽器實測                                                                                                               | 通過           |
| annotation-workspace       | 開著時失去角色就顯示找不到                 | 04-02-S376     | `annotation-workspace-move.spec.ts`；瀏覽器實測                                                                                                                | 通過           |
| annotation-workspace       | 連按三次之後才發現失去角色                 | 無             | `use-annotation-workspace.test.tsx`                                                                                                                            | 通過           |
| annotation-workspace       | 標記工作區失去網址上的角色顯示找不到       | 無             | `annotation-workspace-tabs.spec.ts`、`dev-tab-fixtures.test.tsx`、`workspace-tab-content.spec.ts`                                                              | 通過           |
| annotation-workspace       | 在這個頁籤上重新整理算剛進來               | 無             | `annotation-workspace-tabs.spec.ts`                                                                                                                            | 通過           |
| annotation-workspace       | 權限恢復不自己換回去                       | 無             | `annotation-workspace-page.test.tsx`                                                                                                                           | 通過           |
| app-shell-sidebar          | 桌機開啟快捷鍵總覽                         | 無             | `app-shell-layout.test.tsx`、`sidebar.spec.ts`                                                                                                                 | 通過           |
| app-shell-sidebar          | 手機沒有快捷鍵總覽入口                     | 無             | `sidebar.spec.ts`                                                                                                                                              | 通過           |
| app-shell-sidebar          | 手機按問號不開啟快捷鍵總覽                 | 無             | `shortcut-registry.test.tsx`、`sidebar.spec.ts`                                                                                                                | 通過           |
| app-shell-sidebar          | 快捷鍵總覽只列目前頁面可用的               | 無             | `app-shell-layout.test.tsx`、`shortcut-registry.test.tsx`、`sidebar.spec.ts`                                                                                   | 通過           |
| app-shell-sidebar          | 快捷鍵總覽有頁籤那一組                     | 無             | `app-shell-layout.test.tsx`、`sidebar.spec.ts`                                                                                                                 | 通過           |
| app-shell-sidebar          | 快捷鍵總覽不合併動作                       | 無             | `annotation-workspace-page.shortcuts.test.tsx`                                                                                                                 | 通過           |
| error-trace-display        | 帳號或密碼錯誤不附追蹤碼                   | 無             | `login-view.test.tsx`；行為沒有改                                                                                                                              | 通過           |
| error-trace-display        | 非 5xx 的失敗顯示通用說明時也附上追蹤碼    | 無             | `password-section.test.tsx`                                                                                                                                    | 通過           |
| error-trace-display        | 欄位錯誤不附追蹤碼                         | 無             | `profile-info-section.test.tsx`                                                                                                                                | 通過           |
| error-trace-display        | 使用者管理頁原規格自己的提示不附追蹤碼     | 無             | `user-writes.test.tsx`                                                                                                                                         | 通過           |
| error-trace-display        | 無權限與找不到的畫面不附追蹤碼             | 無             | `app-shell-layout.test.tsx`；行為沒有改                                                                                                                        | 通過           |
| error-trace-display        | 設定密碼信寄送失敗是唯一不看通用說明的例外 | 無             | `user-writes.test.tsx`；行為沒有改                                                                                                                             | 通過           |
| error-trace-display        | 不確定有沒有存入時附上追蹤碼               | 無             | `annotation-workspace-page.results.test.tsx`；瀏覽器實測                                                                                                       | 通過           |
| frontend-i18n              | 兩份語言檔的鍵集一致                       | 無             | `locales.test.ts`                                                                                                                                              | 通過           |
| frontend-i18n              | 語言檔缺鍵時測試失敗                       | 無             | `locales.test.ts`                                                                                                                                              | 通過           |
| frontend-i18n              | 開發頁的語言檔不進正式建置                 | 無             | 既有測試，行為沒有改                                                                                                                                           | 通過           |
| frontend-i18n              | 開發頁載入後才有該頁的文字                 | 無             | 既有測試，行為沒有改                                                                                                                                           | 通過           |
| frontend-i18n              | 夾具頁沒有掛載時夾具頁籤的標題仍畫得出來   | 無             | `router.test.tsx`、`workspace-tabs.spec.ts`                                                                                                                    | 通過           |
| frontend-i18n              | 工作頁籤的文字啟動時就在                   | 無             | `index.test.ts`                                                                                                                                                | 通過           |
| frontend-i18n              | 儀表板的語言檔啟動時就在                   | 無             | `locales.test.ts`                                                                                                                                              | 通過           |
| frontend-i18n              | 註冊頁與落地頁的文字在 auth 語言檔         | 無             | `index.test.ts`                                                                                                                                                | 通過           |
| frontend-i18n              | 申請頁與設定密碼頁的文字在 auth 語言檔     | 無             | `index.test.ts`                                                                                                                                                | 通過           |
| frontend-i18n              | 任務列表的語言檔啟動時就在                 | 無             | `index.test.ts`                                                                                                                                                | 通過           |
| frontend-i18n              | 輸出類型的名稱不在前端語言檔               | 無             | `task-list-labels.test.ts`                                                                                                                                     | 通過           |
| frontend-i18n              | 新增任務的語言檔啟動時就在                 | 無             | `index.test.ts`                                                                                                                                                | 通過           |
| frontend-i18n              | 大分類與輸入類型的名稱不在前端語言檔       | 無             | `output-selection.test.tsx`                                                                                                                                    | 通過           |
| frontend-i18n              | 任務詳情的語言檔啟動時就在                 | 無             | `index.test.ts`                                                                                                                                                | 通過           |
| frontend-i18n              | 設定分頁的文字在任務詳情語言檔             | 無             | `index.test.ts`                                                                                                                                                | 通過           |
| frontend-i18n              | 設定分頁跟著介面語言切換                   | 無             | `task-detail-page.settings.test.tsx`                                                                                                                           | 通過           |
| frontend-i18n              | 一致性指標的名稱取自平台                   | 無             | `agreement-rows.test.ts`、`agreement-metric-rows.test.tsx`                                                                                                     | 通過           |
| frontend-i18n              | 標記清單的語言檔啟動時就在                 | 無             | `index.test.ts`                                                                                                                                                | 通過           |
| frontend-i18n              | 標記階段與角色名稱只有一份                 | 無             | `shared-labels.test.ts`                                                                                                                                        | 通過           |
| frontend-i18n              | 標記工作區的語言檔啟動時就在               | 無             | `index.test.ts`                                                                                                                                                | 通過           |
| frontend-i18n              | 作答控制項的文字只有一份                   | 無             | `index.test.ts`                                                                                                                                                | 通過           |

#### 平台部分怎麼驗的

- 驗的版本：最後是 `940c08f85`。身分、隔離、同時發生與歷程在 `e613a1927`（含 `d2c38757a`：下一筆改到 commit 之後才找）重跑過；輸入的那幾表與虛構的輸出類型在 `cde08e745` 跑，那之後平台的程式只改了找下一筆與「全部送完」的先後；送出之後的失敗與「全部送完」在 `940c08f85`
- 真的伺服器：`uvicorn app.main:create_app --factory`，port 8317，SQLite 與 PostgreSQL 16 各一次；資料庫用 `alembic upgrade head` 建。每一位都用帳號密碼登入，走真的 cookie 與 CSRF 標頭
- 比「沒有寫入」的方式：前後各讀一次作答、歷程、成員資格、名額、任務五張表的每一欄，要完全相同
- 測試檔的簡稱：`IT` 是 `backend/tests/integration/task`，`UT` 是 `backend/tests/unit/task`，`LT` 是 `backend/tests/lint`

#### 平台決定的（64 個）

##### `annotation-submission`

| Scenario                               | 規格頁                          | 負責的測試                                                                                                                                                                            | 它斷言什麼                                                                                                                               | 真的伺服器                                                                                                                      | 結果                                                       |
| :------------------------------------- | :------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------- |
| 不能寫的都是同一個找不到               | 04-02 §跨回合                   | `IT/test_annotation_writes_refused.py` 的 `test_whatever_is_not_the_callers_now_is_the_same_not_found`、`test_somebody_elses_item_and_revision_are_not_found`                         | 八種原因乘兩個動作，內容同時不合法；本文與標頭和「不存在的那一筆」相同，五張表不變                                                       | 十種人乘三個作用角色乘兩個動作，再乘合法與不合法的內容                                                                          | 通過                                                       |
| 上一輪的記號在新的一輪                 | 04-02 Q82 之後的裁定            | 同檔 `test_a_revision_of_the_cycle_before_is_not_found`                                                                                                                               | 真的關掉舊的一輪、再開一輪、同一筆又給他；`404`，沒有寫入，新的記號寫得進去                                                              | —                                                                                                                               | 通過                                                       |
| 這一輪已經結束                         | 04-02 §跨回合                   | 同檔 `test_a_round_that_is_over_takes_no_answer`                                                                                                                                      | 兩種之後的狀態乘兩個動作，`409 ANNOTATION_ROUND_CLOSED`，不變                                                                            | —                                                                                                                               | 通過                                                       |
| 沒有登入與權限關掉                     | 04-02 §授權                     | `IT/test_annotation_writes_authz.py` 的 `test_who_is_refused_before_the_body_is_read`                                                                                                 | `401`、`403 CSRF_FAILED`、`404`、`403 PERMISSION_DENIED`，body 不是 JSON 也沒有人被告知                                                  | `401`（沒登入、登出之後）、`403 CSRF_FAILED`、`404`；關掉那一格只有測試                                                         | 通過                                                       |
| 拒絕什麼都不留                         | 04-02 §儲存草稿與提交 第 1 條   | `test_annotation_writes_refused.py` 的 `test_a_write_that_fails_anywhere_leaves_nothing` 與其他檔案的每一種拒絕                                                                       | 三句寫入各失敗一次、commit 失敗一次，都是 `500`，五張表不變；再送就成立。`413`、`422` 的測試只數作答與歷程                               | `400`、`401`、`403`、`404`、三種 `409`、`413`、`422` 都比五張表                                                                 | 通過                                                       |
| 整合模式仍各自記錄                     | S118                            | `IT/test_annotation_writes.py` 的 `test_entities_and_relations_are_two_answers`                                                                                                       | 存下恰好兩份，歷程的快照相同                                                                                                             | 案例檔「entities and relations」                                                                                                | 通過                                                       |
| 配對任務的三元組兩端可以跨段           | S291                            | 同檔 `test_the_ends_of_a_relation_may_be_in_the_two_texts_of_a_pair`                                                                                                                  | 草稿與送出後，存下的三元組兩端各有自己的段落。讀回由畫面以外的這一欄與真的伺服器補                                                       | 「a relation across the two texts of a pair」存、讀回、送出                                                                     | 通過                                                       |
| 沒答完也存得下                         | §儲存草稿與提交 第 2 條         | 同檔 `test_a_draft_keeps_what_is_not_complete`                                                                                                                                        | 作答完、空的、勾了沒有理由三種，存下的和送的相同                                                                                         | 存了讀回，相同                                                                                                                  | 通過                                                       |
| 草稿裡有超出原文的範圍                 | clarification Q11               | `IT/test_annotation_writes_invalid.py` 的 `test_a_draft_is_held_to_the_text_and_the_settings_too`                                                                                     | `400`，位置與代碼，不變                                                                                                                  | 案例檔與自己加的                                                                                                                | 通過                                                       |
| 好幾種錯誤一次回報                     | S160                            | 同檔 `test_everything_that_is_wrong_is_told_at_once_and_nothing_that_was_written`                                                                                                     | 恰好三個錯誤與它們的位置；本文與紀錄檔沒有內容；不變                                                                                     | 「several faults are told at once」                                                                                             | 通過                                                       |
| 對照設定與題目                         | S103、S160                      | `UT/test_answer_check.py` 的 `test_every_answer_of_the_shared_list`                                                                                                                   | 85 個案例乘草稿與送出，代碼與位置逐一相同                                                                                                | 85 個案例乘兩個動作都走真的任務與題目，170 次全部和案例檔相同                                                                   | 通過                                                       |
| 關係類型是選填                         | S110                            | `test_annotation_writes.py` 的 `test_a_relation_needs_no_type`                                                                                                                        | 送出成立，存下的沒有 `type` 這個鍵                                                                                                       | 案例檔                                                                                                                          | 通過                                                       |
| 預填的非級距小數照樣接受               | S317                            | 同檔 `test_a_score_between_two_steps_stays_what_it_is`                                                                                                                                | 3.4 與 3.40000001 存下與快照都原樣                                                                                                       | 另加 `3.1415926535897931`，兩種資料庫讀回相同                                                                                   | 通過                                                       |
| 實體的無法判定連帶關係並共用理由       | S326＊                          | 同檔 `test_bypassed_entities_bypass_the_relations_for_the_same_reason`                                                                                                                | 送了三元組，存下的是無法判定、同一段理由，快照相同                                                                                       | 作答與快照的理由相同                                                                                                            | 部分：操作紀錄的畫面給 #1351                               |
| 只勾關係不影響實體                     | §「無法判定」                   | `test_answer_check.py`，案例「bypassed relations leave the entities as they are」                                                                                                     | 沒有錯誤，實體原樣                                                                                                                       | 送出成立，讀回實體都在                                                                                                          | 通過                                                       |
| 沒改就不多寫，第一次一定寫             | S404                            | `test_annotation_writes.py` 的 `test_the_same_draft_again_writes_nothing_and_the_first_always_does`                                                                                   | 第一次（空的）寫一筆；四小時後再存，回應相同、五張表不變                                                                                 | 存草稿兩次，第二次帶舊記號，回應相同、歷程一筆                                                                                  | 通過                                                       |
| 重送只有一筆已送出                     | S407                            | 同檔 `test_submitting_the_same_again_writes_nothing_and_goes_on`；`IT/test_annotation_writes_race.py` 的 `test_two_windows_with_the_same_answer_write_it_once`                        | 依序與兩條連線同時：回應相同，歷程一筆                                                                                                   | 8 個請求同時，相同內容的都是同一個結果                                                                                          | 通過                                                       |
| 兩條連線送不同的內容                   | S169                            | `test_annotation_writes_race.py` 的 `test_two_windows_with_different_answers_store_one`、`test_many_windows_at_once_store_one`                                                        | 有沒有草稿乘兩個動作；恰好一邊成立，歷程多一筆                                                                                           | 8 個請求同時，20 輪；另以同一人的兩個登入各送一次                                                                               | 通過                                                       |
| 已送出的那一筆改了可以再送一次         | S396＊                          | `test_annotation_writes.py` 的 `test_a_submitted_answer_can_be_changed_and_submitted_again`、`test_submitting_the_same_again_…`                                                       | 同一筆紀錄、版本 2、完成時間不變、最近寫入改變、快照是新的；以前是審核員的人也一樣                                                       | 相同；外框的「已送出」筆數不變                                                                                                  | 部分：操作紀錄的畫面給 #1351，審核單位與審核員不變給 #1327 |
| 已送出的不能再存成草稿                 | S396 (2)                        | `test_annotation_writes_refused.py` 的 `test_a_submitted_answer_is_no_draft_again`                                                                                                    | 內容相同與不同、新舊記號，都是 `409 ANNOTATION_ALREADY_SUBMITTED`，不變                                                                  | 相同                                                                                                                            | 通過                                                       |
| 也負責審核或管理的人改不了已送出的答案 | S414                            | `IT/test_annotation_writes_final.py` 的 `test_a_submitted_answer_stays_what_it_is`、`test_the_same_answer_again_is_still_taken`、`test_a_round_that_is_over_is_told_first`            | 五種身分乘兩個動作、新舊記號，都是 `ANNOTATION_SUBMISSION_FINAL`，回應沒有「review」；相同內容仍是第一次的結果                           | 審核員與負責人各 19 種先後，見 Decision Table                                                                                   | 通過                                                       |
| 讀題目時說得出能不能再改               | S412、S414                      | `IT/test_annotation_readback.py` 的 `test_a_question_says_whether_its_answer_can_change_after_submission`                                                                             | 九種身分，已送出與還沒送出各一筆                                                                                                         | 19 種先後各讀一次，和真的能不能改一致                                                                                           | 通過                                                       |
| 先停用後移除的誤差                     | clarification Q3                | `test_annotation_writes_final.py` 的 `test_a_role_disabled_before_and_removed_after_counts`                                                                                           | `ANNOTATION_SUBMISSION_FINAL`                                                                                                            | 先後「加、停、送、移除」相同                                                                                                    | 通過                                                       |
| 有沒有別人的答案都一樣                 | Q69、Q83                        | 同檔 `test_whether_anybody_else_answered_makes_no_difference`                                                                                                                         | 讀題目與兩種拒絕，換掉識別碼與時間之後逐字相同                                                                                           | 審核員與負責人各比一次整套流程                                                                                                  | 通過                                                       |
| 加上角色與送出同時發生                 | Q83                             | `test_annotation_writes_race.py` 的 `test_a_role_added_during_the_first_submission`、`…_while_a_changed_answer_…`、`…_before_a_changed_answer_…`                                      | 兩種先後；第一次送出都成立，之後都不能改。「先加、再改過送出」是依序，不是重疊                                                           | 8 次同時，之後都不能改                                                                                                          | 通過                                                       |
| 停用角色與送出同時發生                 | Q83                             | 同檔 `test_a_role_that_ends_after_…`、`…whose_end_was_asked_for_before…`、`…that_ends_before…`；`IT/test_task_member_lock_race.py`                                                    | 停用與移除，三種先後；寫下的時間和送出的先後相符                                                                                         | —                                                                                                                               | 通過                                                       |
| 送出不改變角色的時間                   | Q83                             | `IT/test_membership_activity.py` 的 `test_only_the_last_activity_of_the_annotator_role_changes`；`test_annotation_writes.py` 的 `test_an_answer_needs_only_the_one_row_of_its_author` | 每一列每一欄，只有那一列的最後活動改變；任務沒有被碰                                                                                     | 每次寫入之後 `updated_at` 不變                                                                                                  | 通過                                                       |
| 鎖住角色時不擋住指向他的新資料         | clarification R6                | `test_annotation_writes_race.py` 的 `test_a_locked_role_does_not_hold_back_rows_that_name_it`                                                                                         | 送出與停用各拿著鎖時，新增一列不用等                                                                                                     | —                                                                                                                               | 通過                                                       |
| 每一對的兩種先後                       | §跨回合 第 5、10 條             | `IT/test_annotation_writes_race_items.py`                                                                                                                                             | 停用、移除、排除、改派、退回草稿、收尾動作，兩種先後，各有時限                                                                           | 停用與移除各 8 次，兩種結果都出現過，沒有第三種                                                                                 | 通過                                                       |
| 等鎖的時候被排除                       | 同上                            | 同檔 `test_an_item_taken_away_while_a_write_waits_for_it`                                                                                                                             | 排除與改派乘兩個動作：`404`，沒有作答與歷程，最後活動不變                                                                                | —                                                                                                                               | 通過                                                       |
| 耗時的每一種                           | S405                            | `test_annotation_writes.py` 的 `test_a_time_that_cannot_be_right_is_stored_as_unknown`；`UT/test_work_timing.py`                                                                      | 七種乘兩個動作                                                                                                                           | 沒有、負的、太長、未來、正常；沒有起算時間是 `422`                                                                              | 通過                                                       |
| 草稿與送出後都讀得回                   | §自動儲存狀態 第 6 條           | `test_annotation_readback.py` 的 `test_an_answer_reads_back_as_it_was_written_last`                                                                                                   | 恰好五個欄位，內容、時間、狀態依序正確，重讀不改變                                                                                       | 相同                                                                                                                            | 通過                                                       |
| 接手的人看不到前一位的草稿             | §跨回合 第 10 條                | 同檔 `test_who_takes_over_starts_blank`                                                                                                                                               | 除了記號和沒有人作答過的相同；原本的人是 `404`                                                                                           | 相同，另外他自己寫的不受影響                                                                                                    | 通過                                                       |
| 往後找再從頭找                         | S170、S171                      | `test_annotation_writes.py` 的 `test_the_next_item_is_the_first_that_is_not_submitted`、`test_an_excluded_item_is_not_the_next_one`                                                   | 下一筆、從頭、空的；草稿算、被排除的不算                                                                                                 | 下一筆、從頭、空的                                                                                                              | 通過                                                       |
| 找下一筆失敗之後再送一次               | §提交之後往哪                   | `test_annotation_writes.py` 的 `test_sending_again_tells_what_a_failed_search_left_untold`、`test_the_last_first_submission_is_told`                                                  | 失敗時沒有說、作答存好；再送時說一次、歷程一筆；改了再送不說；接點出錯不影響送出                                                         | 兩種資料庫：失敗時沒說，再送說一次，改了再送不說，之後同內容再送又說一次                                                        | 通過                                                       |
| 二十萬筆只剩最後一筆                   | Q33、clarification T2           | `IT/test_annotation_writes_volume.py`（句數）、`scripts/measure-annotation-reads.mjs --only submit`（時間）                                                                           | 10 筆與 2,000 筆的句數相同                                                                                                               | 見「數字」，那時已經沒有鎖                                                                                                      | 通過（最高 1.90 秒，負載 7 到 12）                         |
| 標記員讀不到答案                       | 05-03-S22                       | `IT/test_annotation_writes_isolation.py` 的 `test_an_annotator_writes_and_reads_the_same_with_and_without_a_test_set`；`backend/tests/integration/test_dataset_leak_scan.py`          | 只差受保護內容的兩份資料集，標記員與兼任負責人各走完全程與每一種拒絕，逐字相同、不排序；送往資料庫的句子沒有碰受保護的表；紀錄檔沒有記號 | 五對任務，每一份 72 則回應逐字相同，見 Hard Rule 6                                                                              | 通過                                                       |
| 比對真的抓得到差異                     | 同上                            | 同一則測試的最後兩個斷言，與同檔的雙胞胎那一則                                                                                                                                        | 多一個鍵、先看切分，兩種都比得出來                                                                                                       | 只差身分的兩份比得出不同                                                                                                        | 通過                                                       |
| 虛構的輸出類型走完全程                 | §作答區塊由任務設定驅動 第 2 條 | `IT/test_annotation_writes_new_output_type.py`、`test_answer_check.py` 的 `test_an_output_type_nobody_knows_…` 與 `test_only_the_registered_one_…`                                    | 存、被擋、送出、讀回、連帶                                                                                                               | 見 Hard Rule 5                                                                                                                  | 通過                                                       |
| 規則指錯欄位時起不來                   | 同上                            | `UT/test_output_settings_answer_rules.py` 的 `test_any_other_field_stops_the_start_up_and_is_named`                                                                                   | 啟動失敗，指出類型與欄位                                                                                                                 | 改自己資料夾的宣告檔，啟動失敗：`output type 'made_up_marks' answer rule label_setting 'no_such_field' is not one of its own …` | 通過                                                       |
| 剛好與多一個位元組                     | S415                            | `test_annotation_writes_authz.py` 的 `test_five_mebibytes_are_read_and_a_byte_more_is_not`、`test_what_cannot_be_read_is_422_and_repeats_nothing`                                     | 剛好收下、多一個位元組 `413`，沒有寫長度時也一樣；NUL、多的欄位、別的格式的記號是 `422`                                                  | 剛好、多一個、6 MB、20 MiB；`422` 共 34 種                                                                                      | 通過                                                       |

##### `annotation-workspace-access`（被本單改到的三條，19 個）

| Scenario                                         | 負責的測試                                                                                                                                   | 真的伺服器                                                     | 結果                                          |
| :----------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------- | :-------------------------------------------- |
| 外框拿得到的                                     | `IT/test_annotation_workspace_frame.py` 的 `test_the_frame_has_the_listed_fields_and_counts_only_ones_own`                                   | 筆數與已送出只算自己的                                         | 通過                                          |
| 外框裡完全沒有的                                 | 同檔 `test_what_is_marked_is_not_in_the_frame`                                                                                               | 見 Hard Rule 6 的掃描                                          | 通過                                          |
| 帶來的那一筆不能用                               | 同檔 `test_an_item_that_is_not_ones_own_is_replaced_without_a_word`                                                                          | —                                                              | 通過                                          |
| 一筆都沒有                                       | 同檔 `test_without_any_item_everything_is_empty`                                                                                             | —                                                              | 通過                                          |
| 每一種輸出類型只給登錄的設定                     | 同檔 `test_each_output_type_has_its_declared_settings_and_no_other`                                                                          | —                                                              | 通過                                          |
| 設定不完整時的外框                               | 同檔 `test_incomplete_settings_leave_no_output_type_and_tell_only_the_log`                                                                   | —                                                              | 通過                                          |
| 瀏覽器用登錄的欄位判斷作答                       | `IT/test_workspace_new_output_type.py`、`UT/test_answer_check.py`（`published_rules` 和案例檔的六個鍵相同）；畫面那一半由前端跑同一份案例    | 虛構的類型有四個欄位兩兩同種，外框給的六個值正確               | 平台那一半通過                                |
| 題目拿得到的                                     | `IT/test_annotation_workspace_item.py` 的 `test_a_question_has_its_inputs_and_references_in_full`                                            | `answer` 恰好五個欄位                                          | 通過                                          |
| 題目裡完全沒有的                                 | 同檔 `test_what_is_marked_is_not_read_told_or_logged`、`IT/test_workspace_prefill_content.py`                                                | —                                                              | 通過                                          |
| 沒有值的欄位、文字與數字照檔案的寫法、欄位的順序 | 同檔 `test_no_value_looks_the_same_whatever_the_reason`、`test_text_and_numbers_are_those_of_the_file`、`test_the_fields_have_one_order`     | —                                                              | 三個都通過                                    |
| 哪一個角色都看不出測試集                         | `IT/test_annotation_workspace_isolation.py` 的 `test_a_task_with_a_test_set_reads_like_one_without`                                          | 標記員、兼任審核員、兼任負責人逐字相同；審核員與負責人是 `404` | (1)、(4) 通過；(2)、(3) 的畫面給 #1228、#1350 |
| 有沒有測試集的兩個任務讀起來逐字相同             | 同一則                                                                                                                                       | 相同                                                           | 通過                                          |
| 同一個任務裡只差受保護內容的兩筆                 | 同檔 `test_two_items_that_differ_…`、`test_annotation_writes_isolation.py` 的 `test_two_items_that_differ_in_what_is_protected_answer_alike` | —                                                              | 通過                                          |
| 比對真的抓得到差異                               | 同上兩檔                                                                                                                                     | 只差身分的兩份比得出不同                                       | 通過                                          |
| 標記員讀不到答案                                 | 同檔 `test_an_annotator_reads_no_answer_wherever_they_ask`                                                                                   | 每一則回應都找不到標準答案的記號                               | 通過                                          |
| 全部端點的掃描涵蓋這三個                         | `backend/tests/integration/test_dataset_leak_scan.py`                                                                                        | 自己的掃描另外走 36 個讀取端點                                 | 通過                                          |
| 別人的作答不在任何讀取裡                         | `IT/test_annotation_readback.py` 的 `test_nobody_elses_answer_is_in_any_read`                                                                | 見 Hard Rule 6                                                 | 通過                                          |

##### 其他

| Capability                | Scenario                                                   | 負責的測試                                                                                                           | 結果                                     |
| :------------------------ | :--------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------- | :--------------------------------------- |
| `backend-code-boundaries` | 工作區的三種越界都被擋下                                   | `LT/test_annotation_list_readers.py`                                                                                 | 通過                                     |
| `backend-code-boundaries` | 讀自己的作答只有一處                                       | 同檔 `test_an_own_answer_is_read_in_one_place_only`、`test_what_is_behind_the_answer_door_is_found_by_any_other_way` | 通過                                     |
| `container-runtime`       | 接近上限的作答通過入口；讀題目與其他路徑沒有放寬           | `e2e/public-entry/annotation-write-size.spec.ts`（CI 的 `compose`）、`scripts/tests/nginx-task-limits.test.mjs`      | 讀過，見「公開入口」；沒有自己起 compose |
| `error-trace-display`     | 不確定有沒有存入時附上追蹤碼                               | 平台那一半：`500` 有 `traceId`、`data` 是 `null`、不說原因（真的伺服器）                                             | 平台那一半通過，句子與畫面由畫面部分驗   |
| `annotation-workspace`    | 只有第一次送出才加一；列的三態標籤；寫入之後那一列立刻更新 | `test_annotation_readback.py` 的 `test_real_answers_show_in_the_left_column_and_the_progress`                        | 平台那一半通過                           |

### 規格頁驗收標準覆蓋

64 條：61 條已驗證、3 條部分驗證。S315 已在規劃時移給 #1280，不在這 64 條裡。

| 原規格頁 | 驗收標準                                    | 去處                    | 本次驗到哪裡、證據與移交來源                                                                                                                        |
| :------- | :------------------------------------------ | :---------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- |
| 04-02    | S05 輸出類型是空的要擋                      | 已驗證                  | `annotation-workspace-page.blocked.test.tsx`。#1279 移交                                                                                            |
| 04-02    | S10 存檔後標籤即時更新                      | 已驗證                  | `annotation-workspace-page.submission.test.tsx`；瀏覽器實測                                                                                         |
| 04-02    | S29 四個快捷鍵真的有效                      | 已驗證                  | `annotation-workspace-page.submission.test.tsx`；瀏覽器實測。#1279 移交                                                                             |
| 04-02    | S33 輸入框裡照常生效                        | 已驗證                  | `annotation-workspace-page.submission.test.tsx`                                                                                                     |
| 04-02    | S75 配對任務缺一邊要擋                      | 已驗證                  | `annotation-workspace-page.blocked.test.tsx`。#778 移交                                                                                             |
| 04-02    | S89 預填值不合法要擋                        | 已驗證                  | `annotation-workspace-page.blocked.test.tsx`。#778 移交                                                                                             |
| 04-02    | S92 中點不算作答                            | 已驗證                  | `annotation-workspace-page.blocked.test.tsx`。#778 移交                                                                                             |
| 04-02    | S102 範圍起訖不合法要擋                     | 已驗證                  | `annotation-workspace-page.blocked.test.tsx`。#778 移交                                                                                             |
| 04-02    | S103 沒標任何範圍要擋                       | 已驗證                  | `annotation-workspace-page.blocked.test.tsx`；瀏覽器實測。#778 移交                                                                                 |
| 04-02    | S110 關係類型是選填                         | 已驗證                  | `test_annotation_writes.py`。#778 移交                                                                                                              |
| 04-02    | S116 整合模式共用文本                       | 已驗證                  | `entity-relation-control.test.tsx`                                                                                                                  |
| 04-02    | S117 整合模式的實體可編輯                   | 已驗證                  | `entity-relation-control.test.tsx`；瀏覽器實測                                                                                                      |
| 04-02    | S118 整合模式仍各自記錄                     | 已驗證                  | `test_annotation_writes.py`                                                                                                                         |
| 04-02    | S138 勾無法判定只影響本區塊                 | 已驗證                  | `annotation-card.test.tsx`；瀏覽器實測                                                                                                              |
| 04-02    | S139 取消後重新初始化                       | 已驗證                  | `annotation-card.test.tsx`                                                                                                                          |
| 04-02    | S140 不允許無法判定時沒有繞過手段           | 已驗證                  | `annotation-card.test.tsx`；瀏覽器實測                                                                                                              |
| 04-02    | S141 無法判定要填理由                       | 已驗證                  | `annotation-workspace-page.blocked.test.tsx`；瀏覽器實測                                                                                            |
| 04-02    | S142 多個輸出類型各自判定                   | 已驗證                  | `annotation-workspace-page.blocked.test.tsx`                                                                                                        |
| 04-02    | S143 整合模式勾實體的無法判定               | 已驗證                  | `entity-relation-control.test.tsx`                                                                                                                  |
| 04-02    | S144 整合模式勾關係的無法判定               | 已驗證                  | `entity-relation-control.test.tsx`                                                                                                                  |
| 04-02    | S146 有預填就以實際值初始化                 | 已驗證                  | `annotation-workspace-page.blocked.test.tsx`。#778 移交                                                                                             |
| 04-02    | S160 任一區塊沒完成就擋                     | 已驗證                  | `annotation-workspace-page.blocked.test.tsx`；瀏覽器實測                                                                                            |
| 04-02    | S161 剛載入是尚未儲存                       | 已驗證                  | `annotation-workspace-page.submission.test.tsx`；瀏覽器實測                                                                                         |
| 04-02    | S162 編輯後立刻變成有未儲存變更             | 已驗證                  | `annotation-workspace-page.submission.test.tsx`                                                                                                     |
| 04-02    | S163 存了草稿顯示時間                       | 已驗證                  | `annotation-submission.spec.ts`；瀏覽器實測                                                                                                         |
| 04-02    | S164 重新整理後時間還在                     | 已驗證                  | `annotation-submission.spec.ts`；瀏覽器實測                                                                                                         |
| 04-02    | S165 切換樣本不產生已儲存                   | 已驗證                  | `annotation-submission.spec.ts`；瀏覽器實測                                                                                                         |
| 04-02    | S166 切回來不沿用前一筆狀態                 | 已驗證                  | `annotation-workspace-page.submission.test.tsx`                                                                                                     |
| 04-02    | S167 沒有操作時指示器不自行變動             | 已驗證                  | `annotation-workspace-page.submission.test.tsx`                                                                                                     |
| 04-02    | S168 審核員看不到這個指示器                 | 部分驗證 → #1228        | `action-row.test.tsx`。剩下：審核員真的看工作區（#1228）                                                                                            |
| 04-02    | S169 版本衝突擋覆寫                         | 已驗證                  | `annotation-submission.spec.ts`；瀏覽器實測                                                                                                         |
| 04-02    | S170 提交後載入下一筆                       | 已驗證                  | `annotation-submission.spec.ts`；瀏覽器實測                                                                                                         |
| 04-02    | S171 全部提交後返回清單                     | 已驗證                  | `annotation-submission.spec.ts`；瀏覽器實測                                                                                                         |
| 04-02    | S172 返回清單時狀態都在                     | 已驗證                  | `annotation-submission.spec.ts`                                                                                                                     |
| 04-02    | S173 阻擋的送出不導頁                       | 已驗證                  | `annotation-workspace-page.blocked.test.tsx`；瀏覽器實測                                                                                            |
| 04-02    | S288 側欄返回不必另外轉發                   | 已驗證                  | `annotation-submission.spec.ts`                                                                                                                     |
| 04-02    | S291 配對任務的三元組兩端可以跨段           | 已驗證                  | `test_annotation_writes.py`                                                                                                                         |
| 04-02    | S293 配對任務的範圍超出所在那一段時擋下提交 | 已驗證                  | `annotation-workspace-page.blocked.test.tsx`                                                                                                        |
| 04-02    | S297 配對任務記的段落不存在時擋下提交       | 已驗證                  | `annotation-workspace-page.blocked.test.tsx`                                                                                                        |
| 04-02    | S317 預填的非級距小數照樣接受               | 已驗證                  | `test_annotation_writes.py`。#778 移交                                                                                                              |
| 04-02    | S321 不合法的預填不帶入                     | 已驗證                  | `annotation-workspace-page.blocked.test.tsx`。#778 移交                                                                                             |
| 04-02    | S324 送出清單最後一筆後從頭找               | 已驗證                  | `annotation-submission.spec.ts`；瀏覽器實測                                                                                                         |
| 04-02    | S325 勾實體的無法判定會說明清除了三元組     | 已驗證                  | `entity-relation-control.test.tsx`                                                                                                                  |
| 04-02    | S326 實體的無法判定連帶關係並共用理由       | 部分驗證 → #1351        | `test_annotation_writes.py`。剩下：在操作紀錄頁籤上看到（#1351）                                                                                    |
| 04-02    | S327 舊設定關掉的三種照樣有無法判定         | 已驗證                  | `annotation-card.test.tsx`；瀏覽器實測（序列標註真的送出）                                                                                          |
| 04-02    | S328 取消實體的無法判定時關係一起恢復       | 已驗證                  | `entity-relation-control.test.tsx`                                                                                                                  |
| 04-02    | S396 已送出的那一筆改了可以再送一次         | 部分驗證 → #1351、#1327 | `test_annotation_writes.py`、`annotation-workspace-page.results.test.tsx`；瀏覽器實測。剩下：操作紀錄的畫面（#1351）；審核單位與審核員不變（#1327） |
| 04-02    | S397 沒存的內容換筆還在                     | 已驗證                  | `annotation-workspace-page.unsaved.test.tsx`；瀏覽器實測                                                                                            |
| 04-02    | S398 關閉頁籤前列出沒存的幾筆               | 已驗證                  | `annotation-workspace-page.unsaved.test.tsx`；瀏覽器實測                                                                                            |
| 04-02    | S399 取消就留著，放棄才關閉                 | 已驗證                  | `annotation-unsaved-work.spec.ts`；瀏覽器實測                                                                                                       |
| 04-02    | S400 重新整理前瀏覽器先問                   | 已驗證                  | `annotation-unsaved-work.spec.ts`；瀏覽器實測                                                                                                       |
| 04-02    | S401 不是自己的了就說沒有存入               | 已驗證                  | `annotation-workspace-page.results.test.tsx`；瀏覽器實測                                                                                            |
| 04-02    | S403 存過草稿就整筆照草稿                   | 已驗證                  | `annotation-workspace-page.unsaved.test.tsx`                                                                                                        |
| 04-02    | S404 沒改就不多寫，第一次一定寫             | 已驗證                  | `test_annotation_writes.py`、`annotation-workspace-page.results.test.tsx`                                                                           |
| 04-02    | S405 看別筆的時間不算進這一筆               | 已驗證                  | `use-lead-time.test.tsx`；歷程裡的耗時（瀏覽器實測）                                                                                                |
| 04-02    | S406 無法判定的理由最多 500 字              | 已驗證                  | `bypass-reason.test.tsx`                                                                                                                            |
| 04-02    | S407 沒有收到回應時說不確定                 | 已驗證                  | `annotation-workspace-page.results.test.tsx`；瀏覽器實測                                                                                            |
| 04-02    | S408 別的分頁已經送出就不能存草稿           | 已驗證                  | `annotation-workspace-page.results.test.tsx`；瀏覽器實測                                                                                            |
| 04-02    | S410 進不去的頁面不留沒存的內容             | 已驗證                  | `annotation-workspace-page.unsaved.test.tsx`；瀏覽器實測                                                                                            |
| 04-02    | S412 也負責審核或管理的人送出後不能再改     | 已驗證                  | `annotation-final-answer.spec.ts`；瀏覽器實測                                                                                                       |
| 04-02    | S413 送出之前就說明之後不能改               | 已驗證                  | `annotation-final-answer.spec.ts`；瀏覽器實測                                                                                                       |
| 04-02    | S414 也負責審核或管理的人改不了已送出的答案 | 已驗證                  | `test_annotation_writes_final.py`、`annotation-workspace-page.final.test.tsx`；瀏覽器實測（(3) 中英文）                                             |
| 04-02    | S415 不合設定或太大的內容不寫入             | 已驗證                  | `annotation-workspace-page.results.test.tsx`                                                                                                        |
| 05-03    | S22 標記員讀不到答案                        | 已驗證                  | `test_annotation_writes_isolation.py`、`test_dataset_leak_scan.py`；API 實測。#1279 移交                                                            |

### Decision Table

動作：存＝`updateAnnotationDraft`，送＝`updateAnnotationSubmission`，讀＝`getAnnotationWorkspaceItem`。兩種資料庫都以真的 HTTP 跑過，結果相同；另外註明的除外。每一個拒絕前後都比過五張表。

| 系統角色         | 任務成員身分                     | 動作                                        | 資料狀態／輸入                       | 預期                                              | 實際             |
| :--------------- | :------------------------------- | :------------------------------------------ | :----------------------------------- | :------------------------------------------------ | :--------------- |
| 一般             | 標記員                           | 讀、存、送                                  | 自己的一筆，還沒有紀錄               | `200`；狀態依序是待標記、已儲存、已送出           | 相同             |
| 一般             | 標記員                           | 存、送                                      | 內容相同，帶舊記號                   | `200`，第一次的結果，沒有寫入                     | 相同             |
| 一般             | 標記員                           | 存、送                                      | 內容不同，帶舊記號                   | `409 ANNOTATION_VERSION_CONFLICT`，沒有說存著什麼 | 相同             |
| 一般             | 標記員                           | 存                                          | 已送出，內容相同與不同               | `409 ANNOTATION_ALREADY_SUBMITTED`                | 相同             |
| 一般             | 標記員                           | 送                                          | 已送出，改了內容                     | `200`，版本加一，完成時間不變                     | 相同             |
| 一般             | 標記員                           | 送                                          | 自己的最後一筆                       | `nextItemId` 是 `null`                            | 相同             |
| 一般             | 另一位標記員，同一筆也有他的名額 | 讀                                          | 我存、送、再送之後                   | 和之前逐字相同                                    | 相同             |
| 一般             | 另一位標記員，同一筆也有他的名額 | 存、送                                      | 帶我的記號                           | `404`                                             | 相同             |
| 一般             | 標記員，沒有分到                 | 讀、存、送                                  | 我的一筆                             | `404`，和不存在的相同                             | 相同             |
| 一般             | 標記員，停用／移除／只有邀請     | 讀、存、送                                  | 我的一筆                             | `404`，相同                                       | 相同             |
| 一般             | 原本的標記員，已改派             | 讀                                          | 他存過草稿的那一筆                   | `404`                                             | 相同             |
| 一般             | 接手的標記員                     | 讀、送                                      | 同一筆                               | 待標記、沒有內容；送得出去，之後只看得到自己的    | 相同             |
| 一般             | 審核員                           | 讀、存、送，三種作用角色                    | 我的一筆                             | `404`                                             | 相同             |
| 一般             | 專案負責人                       | 同上                                        | 我的一筆                             | `404`                                             | 相同             |
| 系統管理員       | 沒有                             | 同上                                        | 我的一筆                             | `404`                                             | 相同             |
| 一般             | 沒有                             | 同上                                        | 我的一筆                             | `404`                                             | 相同             |
| 未登入；登出之後 | —                                | 同上                                        | 我的一筆                             | `401 AUTH_REQUIRED`                               | 相同             |
| 一般             | 標記員                           | 存                                          | 沒有 CSRF 標頭                       | `403 CSRF_FAILED`                                 | 相同             |
| 一般             | 標記員                           | 存、送                                      | 平台關掉那一格                       | `403 PERMISSION_DENIED`                           | 相同（整合測試） |
| 一般             | 標記員                           | 存、送                                      | 被排除、上一輪、退回草稿、封存       | `404`，相同                                       | 相同（整合測試） |
| 一般             | 標記員                           | 存、送                                      | 這一回合已經結束                     | `409 ANNOTATION_ROUND_CLOSED`                     | 相同（整合測試） |
| 一般             | 標記員                           | 存                                          | 階段還沒開始；`runType` 沒帶、不認得 | `404`；`422`、`422`                               | 相同             |
| 一般             | 標記員                           | `GET`、`POST`、`PATCH`、`DELETE` 寫入的路徑 | —                                    | `405`                                             | 相同             |

兼任審核員與兼任專案負責人各跑一次下表。「加」加上角色、「停」停用、「啟」再啟用、「除」移除、「送」第一次送出。每一種之後都讀一次、以相同內容再送、存相同與不同的草稿、帶舊記號送不同內容、帶新記號送不同內容。

| 先後                                               | 送出之後還能不能改 | 實際 |
| :------------------------------------------------- | :----------------- | :--- |
| 只有送                                             | 能                 | 相同 |
| 加停送；加除送；加停啟除送                         | 能                 | 相同 |
| 加送；送加；加停啟送停；加停送啟；加停送啟停       | 不能               | 相同 |
| 加送停；加送除；加送停啟；送加停；送加除；送加停除 | 不能               | 相同 |
| 加除送加；加除送加除；加送除加                     | 不能               | 相同 |
| 加停送除（接受的多鎖）                             | 不能               | 相同 |

「不能」的每一種：`changeableAfterSubmission` 是 `false`，存草稿（內容相同與不同）與送不同的內容都是 `409 ANNOTATION_SUBMISSION_FINAL`，新舊記號相同；相同內容再送是第一次的結果。負責人這個角色沒有加入的端點，所以「加」直接寫進資料庫，停用與移除走真的端點。

輸入，各送一次草稿與一次送出，SQLite 與 PostgreSQL 相同：

| 輸入                                                                                                                                                                                                                                                  | 種數 | 預期                                       | 實際 |
| :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---: | :----------------------------------------- | :--- |
| 共用案例檔                                                                                                                                                                                                                                            |   85 | 代碼與位置和案例檔相同；合法的讀回來相同   | 相同 |
| 不合設定或形狀的內容：每一種值換成字串、數字、清單、布林、空物件；多的鍵；分數是布林、文字、`null`、400 位的整數；範圍的小數、負數、倒過來、10 的 30 次方、多的段落與第幾則；三元組缺一端、類型是 `null`；理由 501 字；少一種、換順序、重複、5,000 項 |   56 | `400 ANNOTATION_INVALID`，沒有送來的內容   | 相同 |
| 讀不懂的：NUL 在標籤、鍵、理由、類型、深處；單獨的代理字元；`NaN`、`Infinity`、`1e400`；50,000 層的巢狀；布林寫成文字或 1；存下的鍵名；多的欄位（含 `status`、`submittedAt`）；記號太長或不是記號；沒有時區；空的、不是 UTF-8、有 BOM                 |   34 | `422 VALIDATION_FAILED`，沒有送來的內容    | 相同 |
| 剛好 5 MiB；多一個位元組、6 MB、20 MiB                                                                                                                                                                                                                |    4 | 收下；`413 ANNOTATION_REQUEST_TOO_LARGE`   | 相同 |
| `<script>`、SQL 片段、樣板與格式符號、方向控制與組合字                                                                                                                                                                                                |    4 | 原樣存、原樣讀回                           | 相同 |
| 25,000 筆標記（1.67 MB）                                                                                                                                                                                                                              |    1 | 收下，讀回相同；其中一筆相交時只指出那一筆 | 相同 |

同時發生：

| 情況                                                     | 次數（每種資料庫） | 結果                                                                                       |
| :------------------------------------------------------- | -----------------: | :----------------------------------------------------------------------------------------- |
| 同一筆 8 個請求同時，兩種內容各 4 個；存與送，有沒有草稿 |              20 輪 | 每一輪恰好一種內容成立，歷程多一筆；相同內容的都是 `200` 與同一個結果，其他是版本衝突      |
| 同一個人的兩個登入同時送不同內容                         |                  1 | 一個 `200`、一個 `409`                                                                     |
| 停用、移除標記員和他的送出同時                           |            各 8 次 | 不是「送出成立並保留」就是「`404`、沒有作答也沒有歷程」；兩種都出現過，沒有 `500`          |
| 加上審核員角色和送出同時                                 |               8 次 | 送出都成立，之後都不能改                                                                   |
| 兩個分頁同時送出最後兩筆                                 |              20 次 | 兩筆都存好、進度是 3；一邊說還有另一筆，一邊說送完了。兩邊都說送完了是接受的，這次沒有遇到 |
| 停用、移除和寫入，指定先後                               |           整合測試 | 見上面的 Scenario                                                                          |

#### 送出成立之後找下一筆失敗

真的伺服器，另外用一個包裝讓「找下一筆」那一句在資料庫驅動失敗，產品的程式不動。兩種資料庫相同：

| 情況                             | 回應                                             | 存著的                         |
| :------------------------------- | :----------------------------------------------- | :----------------------------- |
| 第一次送出，找的時候失敗         | `500 INTERNAL_ERROR`，`data` 是 `null`，沒有原因 | 已送出，一筆紀錄、一筆歷程     |
| 同內容、帶第一次讀到的記號再送   | `200`，`savedAt` 是第一次的，有下一筆            | 五張表不變                     |
| 改過再送，找的時候失敗；再送一次 | `500`；`200`                                     | 新的內容，版本 2，歷程恰多一筆 |
| 之後帶舊記號送別的內容           | `409 ANNOTATION_VERSION_CONFLICT`                | 不變                           |
| 最後一筆，找的時候失敗；再送一次 | `500`；`200`，`nextItemId` 是 `null`             | 已送出                         |
| 存草稿                           | `200`，不找下一筆                                | 草稿                           |

### 瀏覽器實測

自己的前後端（SQLite，`localhost:5318` 與 `8318`），Chromium，每個人以 Email 與密碼登入。任務、團隊與回合經產品的 API 建立；改派、排除與結束回合還沒有畫面，由測試工具寫進資料庫。

**一整天**

- 打開、作答、儲存、送出、下一筆、回頭改已送出的再送、最後一筆、回清單：進度依序正確，改過再送不加一；清單是「完成率 100.0% · 今日完成 3 筆」，每一筆都是「已送出」。關掉瀏覽器、換一個再打開由 `annotation-submission.spec.ts` 的「整條路」走過
- 只用鍵盤做完一輪：從清單的「快速繼續」進來，選標籤、儲存、送出、勾「無法判定」、按一次 `Tab` 就在理由欄、`Ctrl + Enter` 送出。送出後焦點在新的一筆的第一個標題；被擋時在那一塊或理由欄
- 八種輸出類型與配對各作答、存、重新整理、送出、改了再送：存下的內容逐欄相同

**連線與重複按**

| 做什麼                                                 | 看到什麼                                                                                                                                                 |
| :----------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 平台慢 5 秒，連按兩下，再按 `Ctrl + S`、`Ctrl + Enter` | 只送出一次。按的那一顆轉圈，兩顆都停用；回來之前仍是「尚未儲存的變更」，沒有任何「已儲存」；途中改的部分留著，仍算沒存                                   |
| 儲存、送出各得到 `500`                                 | 不確定的那一句，下面一行「追蹤碼：9c1d7e2a」與「複製」；英文相同。內容與焦點都在                                                                         |
| 儲存、送出時離線                                       | 同一句，沒有追蹤碼那一行；連線恢復後再按就成功                                                                                                           |
| 其實存進去了，回應不見了                               | 同一句；再按一次照成功處理，版本沒有多一版。先改了內容再按，存下新的內容，沒有版本衝突                                                                   |
| 結果回來時已經在儀表板或別筆                           | 「樣本 1：標記已送出」「Sample 3: Saved」，沒有把他帶走；回來時狀態與時間都對                                                                            |
| 兩個視窗改同一筆                                       | 後一次是版本衝突那一句，8 秒後還在；內容留著。重新載入先由瀏覽器問，之後是較新的那一份。一邊已經送出，另一邊按「儲存草稿」：說已經送出，「儲存草稿」停用 |

**有沒存的內容時情況變了**（每一種分按「儲存草稿」、按「送出標記」、離開再切回來）

| 情況                 | 看到什麼                                                                                                          |
| :------------------- | :---------------------------------------------------------------------------------------------------------------- |
| 回合結束             | 按下去才知道：只有「這一回合已經結束……」那一行，兩顆停用，作答不能再改，平台沒有存。切回來時看不出來，由 #1319 做 |
| 那一筆改派或排除     | 「剛才的內容沒有存入。」，到自己的第一筆，左欄少一列；別筆沒存的還在                                              |
| 加上審核員           | 同一句，換成先前送出的答案，只能看；兩個快捷鍵都沒有寫入。別筆沒存的還在，上方改成「送出之後就不能再改」          |
| 停用或移除標記員角色 | 「找不到這個任務」，沒有內容；頁籤直接關閉，不問                                                                  |
| 登入結束             | 登入頁；再登入後打開是空的                                                                                        |
| 同一個瀏覽器換人登入 | 說一次「已改用另一個帳號登入……」，沒有前一個人的任何內容，也沒有替新的人寫入                                      |
| 退回草稿             | 「剛才的內容沒有存入。」，到清單                                                                                  |

**離開**

- 上一頁、下一頁、換筆、儀表板：不問，內容都在
- 重新整理：停在工作區或儀表板都由瀏覽器先問；選擇留下，內容不變
- 「全部關閉」：工作區留著，說「1 個頁籤有未儲存變更，沒有關閉。」
- 關頁籤（關閉鈕、`Alt + W`、已開啟頁面的選單）：先問，列出是哪幾筆，焦點在「取消」，`Tab` 只在兩顆之間；`Esc` 與點旁邊都留著。「放棄變更」之後重開是空的
- 瀏覽器的儲存空間只有工作頁籤的網址與「未儲存」標記，沒有作答

**樣子**

- 375、768、1024、1440，中文與英文，淺色與深色，標記員與兼任的人，共 32 種：100 字的標籤、500 字的理由、六種輸出類型。兩顆按鈕都在同一列、按得到；操作列上方那一行完整；內容最後一行在操作列上面至少 16px；沒有左右捲動，沒有東西被切掉。對比不足的只有任務自己設定的標籤顏色
- 375 × 812 打字時縮短 300px：打第一個字之後，輸入框捲到上緣 243px、操作列在 299px，正在打的那一行看得到；十二行的理由也看得到最後一行。縮短之後、打字之前，輸入框在操作列後面
- 38,834 筆三元組旁邊的滑桿：打開 0.4 秒，按一次方向鍵到畫面更新 10 到 27 毫秒，儲存 1.0 秒，換下一筆 0.1 秒

朗讀：存好、送出、被擋、失敗都由通知說，換筆時另外說「樣本 2 / 5」。回合結束與不能再改的原因沒有說，見[缺陷](#缺陷) 2。

新增任務的預覽、設定頁與標記清單：這三處的旅程與單元測試由 CI 跑，見 [DoD](#dod)；`preview-selection.test.tsx` 守住新增任務沒有鍵盤與手指圈選（#778 的 T4）。

### 畫面對照

原型一律是 `annotation/annotation-workspace#role-annotator`。數字是像素，以 `getBoundingClientRect` 量，依序是左、上、右、下。

| 區塊           | 視窗寬度  | 畫面狀態           | 預期                                               | 實際（原型／前端）                                                                    | 結果                                          |
| :------------- | :-------- | :----------------- | :------------------------------------------------- | :------------------------------------------------------------------------------------ | :-------------------------------------------- |
| 操作列         | 1470      | 剛打開             | 在中欄最下方，狀態靠左，兩顆靠右、同列             | 整列 496–1154、上緣 822／823；「儲存草稿」922–1025／924–1031；「送出標記」都到 1130   | 相符；E1、E4。狀態左緣 536／520，圓點算在裡面 |
| 操作列         | 390       | 剛打開             | 在把手上面，三層都按得到                           | 上緣 630／631；「送出標記」都到 366；把手 708 起                                      | 相符；E1、E4                                  |
| 操作列         | 1024、768 | 剛打開             | 同 1470                                            | 前端 496–1024、440–768，兩顆同列                                                      | 相符                                          |
| 操作列         | 1440、375 | 已送出             | 上方一行 N1，「儲存草稿」停用                      | 1440：520–1100、818–836；375：24–351、576–612，兩行                                   | 相符                                          |
| 操作列         | 1440、375 | 兼任的人，還沒送出 | 上方一行 N11，沒有視窗                             | `annotation-final-answer.spec.ts`、`annotation-action-row-layout.spec.ts`；瀏覽器實測 | 相符                                          |
| 操作列、標記卡 | 1440、375 | 兼任的人，已送出   | 只有 N12，兩顆停用、同列；選到的顏色不變、選得起來 | 375 中文兩行、英文三行（540–612），兩顆 616–660                                       | 相符                                          |
| 操作列         | 1470、390 | 存好草稿           | 綠點，「上次儲存於 12/24 07:27」；通知在上方置中   | 通知 543–927、上緣 24／543–927、24；390 都是 16–374、24                               | 相符。外殼自己的通知不在上方 → 缺陷 1         |
| 沒完成的區塊   | 1440、375 | 送出被擋           | 紅框、最下面一行紅字，捲到那一塊                   | 相符；比畫面高的那一塊只看得到中間，見[觀察](#觀察)                                   | 待維護者確認 W2                               |
| 理由欄         | 1470、390 | 沒填理由           | 標籤、輸入框、紅字、說明依序往下，和卡片內容同寬   | 1470：545–1105；390：49–341                                                           | 待維護者確認 W1、W4                           |
| 整合模式       | 1470      | 連帶               | 一行藍字，兩顆都打勾，一個理由欄                   | 樣式腳本；`entity-relation-control.test.tsx`                                          | 相符                                          |
| 確認視窗       | 1470、375 | 兩筆沒存           | 「取消」在左、「放棄變更」在右，焦點在「取消」     | 視窗 475–995；800–863、871–962                                                        | 相符                                          |

樣式：`node scripts/compare-prototype-impl.mjs openspec/changes/annotation-submission/style-map.json --frontend http://localhost:5318`

```text
compare-prototype-impl: openspec/changes/annotation-submission/style-map.json, design/prototype -> http://localhost:5318
EXCEPTION E1 操作列 1470 › 儲存狀態 [light] color: no difference
EXCEPTION E1 操作列 1470 › 儲存狀態 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E4 操作列 1470 › 儲存草稿 [light, dark] font-size: 13px -> 14px
EXCEPTION E4 操作列 1470 › 儲存草稿 [light, dark] font-weight: 600 -> 500
EXCEPTION E4 操作列 1470 › 儲存草稿 [light, dark] padding: 8px 14px -> 0px 12px
EXCEPTION E4 操作列 1470 › 送出標記 [light, dark] font-weight: 600 -> 500
EXCEPTION E4 操作列 1470 › 送出標記 [light, dark] padding: 10px 20px -> 0px 16px
EXCEPTION E4 操作列 1470 › 送出標記 [light, dark] border-width: 0px -> 1px
EXCEPTION E4 操作列 1470 › 送出標記 [light, dark] border-style: no difference
EXCEPTION E4 操作列 1470 › 送出標記 [light, dark] border-color: no difference
EXCEPTION E1 操作列 390 › 儲存狀態（手機） [light] color: no difference
EXCEPTION E1 操作列 390 › 儲存狀態（手機） [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION E4 操作列 390 › 儲存草稿（手機） [light, dark] font-size: 13px -> 14px
EXCEPTION E4 操作列 390 › 儲存草稿（手機） [light, dark] font-weight: 600 -> 500
EXCEPTION E4 操作列 390 › 儲存草稿（手機） [light, dark] padding: 8px 14px -> 0px 12px
EXCEPTION E4 操作列 390 › 送出標記（手機） [light, dark] font-weight: 600 -> 500
EXCEPTION E4 操作列 390 › 送出標記（手機） [light, dark] padding: 10px 20px -> 0px 16px
EXCEPTION E4 操作列 390 › 送出標記（手機） [light, dark] border-width: 0px -> 1px
EXCEPTION E4 操作列 390 › 送出標記（手機） [light, dark] border-style: no difference
EXCEPTION E4 操作列 390 › 送出標記（手機） [light, dark] border-color: no difference
EXCEPTION E1 無法判定的理由 1470 › 理由的標籤 [light] color: no difference
EXCEPTION E1 無法判定的理由 1470 › 理由的標籤 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION W1 無法判定的理由 1470 › 理由欄 [light, dark] font-size: 16px -> 14px
EXCEPTION W1 無法判定的理由 1470 › 理由欄 [light, dark] border-width: 1px -> 1.5px
EXCEPTION W1 無法判定的理由 1470 › 理由欄 [light, dark] padding: 12px 16px -> 10px 12px
EXCEPTION W1 無法判定的理由 1470 › 理由欄 [light] background-color: rgb(245 243 255) -> rgb(255 255 255)
EXCEPTION W1 無法判定的理由 1470 › 理由欄 [dark] background-color: rgb(11 11 18) -> rgb(22 22 31)
EXCEPTION W4 無法判定的理由 1470 › 理由欄 [light] border-color: rgb(124 137 157) -> rgb(185 28 28)
EXCEPTION W4 無法判定的理由 1470 › 理由欄 [dark] border-color: rgb(107 107 120) -> rgb(248 113 113)
EXCEPTION E1 無法判定的理由 1470 › 理由的說明 [light] color: no difference
EXCEPTION E1 無法判定的理由 1470 › 理由的說明 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION W2 沒完成就送出 1470 › 沒完成的區塊 [light, dark] padding: 8px -> 0px
refused, not on this machine: https://fonts.googleapis.com
not compared: text content, DATA (colours that come with the task), EXCEPTION (rows of ui-design.md)
TOTAL: 14 element(s), 0 difference(s), 0 data colour(s), 32 exception(s), 0 error(s)
exit 0
```

例外逐筆看過，和頁面相同：

- **E1**：四處的字色，淺色同值，深色是 `--color-ink-muted`
- **E4**：兩顆共用按鈕，寬窄都一樣
- **W1、W4**：理由欄
- **W2**：前端的塊沒有內距，紅框在外面 8px
- **W3**：已送出、沒有改，按「送出標記」照樣說「標記已送出」並開下一筆（`annotation-workspace-page.results.test.tsx`），平台沒有多一版（平台的 API 實測）

### 待維護者確認

| 出處與編號                                           | 區塊                   | 與原型的差異                                                       | 量測值（原型／前端）                                                                                                         |
| :--------------------------------------------------- | :--------------------- | :----------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| ui-design W1                                         | 理由欄                 | 多行、字小一點、底色不同                                           | 16px／14px；框 1px／1.5px；內距 12px 16px／10px 12px；底：淺色 `rgb(245 243 255)`／白，深色 `rgb(11 11 18)`／`rgb(22 22 31)` |
| ui-design W2                                         | 沒完成的區塊           | 紅框畫在塊的外面                                                   | 內距 8px／0px                                                                                                                |
| ui-design W3                                         | 已送出又按「送出標記」 | 可以按，當作再送一次；另有一行說明                                 | 不適用                                                                                                                       |
| ui-design W4                                         | 理由欄                 | 缺理由時輸入框也變紅。主 session 2026-12-24 決定保留               | 淺色 `rgb(124 137 157)`／`rgb(185 28 28)`；深色 `rgb(107 107 120)`／`rgb(248 113 113)`                                       |
| `clarification.md` Q4 到 Q12、§規劃審閱、§之後的更動 | 規則                   | 主 session 依授權決定的，維護者可覆核。Q1 到 Q3 是維護者自己決定的 | 不適用                                                                                                                       |
| ui-design §原型沒有的新東西 1 到 8                   | 操作列、通知、視窗     | 原型沒有。維護者 2026-12-23 看過圖並同意                           | 不適用                                                                                                                       |

補寫的字（原型與規格都沒有）只有一個，只給讀螢幕：「已選取」／`Selected`（N13）。

### Hard Rule 必驗項

| 規則                 | 怎麼驗的                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 結果 |
| :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動       | 只改自己資料夾的三個宣告檔（`output_types.json`、`output_settings.json`、`creation_options.json` 的分類），加兩種沒有人知道的輸出類型，重新啟動，沒有改程式。`made_up_marks` 有兩個標籤清單與兩個開關，登錄的都不是第一個；`made_up_links` 的實體來自它。外框給的六個值正確；草稿存得下、讀得回；另一個清單的標籤是 `unknown_option`；只開了另一個開關時相交仍是 `overlap`；沒有位置是 `invalid_shape`；缺作答時擋下；送得出去、讀得回；連帶的理由相同；歷程兩種都在。兩種資料庫各 9 項。`LT/test_answering_no_type_names.py` 掃過本單的檔案 | 通過 |
| 6 只有作者拿得到作答 | 一位標記員存草稿、送出、再送、草稿被改派，內容都帶記號。之後作者、同一筆的另一位、接手的人、審核員、負責人、兼任負責人、兼任審核員、系統管理員、沒有身分的人、未登入的人，各走 `openapi.json` 的 **36 個 `GET`**，每一種作用角色、階段、狀態篩選與每一筆，共 1,330 次。記號只出現在作者自己的 `getAnnotationWorkspaceItem`，而且只有他現在還拿著的四筆                                                                                                                                                                                       | 通過 |
| 6 別人有沒有作答     | 三位有同一筆名額的人（標記員、兼任負責人、兼任審核員），在我存、送、再送的前後各讀一次，逐字相同。帶別人的記號寫入是 `404`                                                                                                                                                                                                                                                                                                                                                                                                                   | 通過 |
| 6 測試集             | 公開內容相同的任務：沒有測試集、有測試集、有別人作答、兩者都有。標記員、兼任審核員、兼任負責人各走每一筆的全程與每一種拒絕，每一份 72 則回應，換掉識別碼與時間之後逐字相同，沒有排序；任務不同的識別碼換成位置，所以下一筆是哪一筆也比到了                                                                                                                                                                                                                                                                                                   | 通過 |
| 6 紀錄檔             | 兩種資料庫的伺服器紀錄，找不到作答、理由、錯的標籤、`<script>`、SQL 片段與標準答案的任何記號。每一個請求只有端點的樣板、狀態與時間；全部送完時只有任務、執行與成員資格的識別碼                                                                                                                                                                                                                                                                                                                                                               | 通過 |
| 9 輸入               | 上表的 94 種，沒有一種是 `500`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 通過 |

不能再改的 `409` 說「這一筆已經送出，不能再改」，不說角色、時間或別人。`changeableAfterSubmission` 只跟著自己的角色。

畫面那一半：規則 5，作答控制項與檢查只看外框給的設定欄位，`check-sent-answer.test.ts` 和平台跑同一份 85 個案例。規則 6，通知與說明不提答案或測試集；瀏覽器的儲存空間、網址與主控台沒有作答與耗時（`annotation-unsaved-work.spec.ts`；瀏覽器實測）。

#### 歷程

- 每一次成立的寫入恰好一筆：存草稿是「已存草稿」、沒有快照；送出是「已送出」，快照和存下的整筆相同，含連帶的理由。編號連續，時間等於紀錄的最近寫入，起算時間與耗時照送來的
- 內容相同的再送、每一種拒絕：沒有歷程，最後活動也不變
- 兩種資料庫都不讓 `UPDATE` 與 `DELETE`；`TRUNCATE` 由 `IT/test_history_append_only.py` 驗
- 標記員讀回的內容沒有起算時間、耗時、完成時間與版本的欄位。記號裡看得出版本數字，那是他自己的；契約寫明不解釋

#### 公開入口與工作流程

- `frontend/nginx.conf` 只多一個 `location`，路徑到結尾都固定，只有 `annotation-draft` 與 `annotation-submission`，`6m`。裡面沒有 `add_header` 與 `proxy_set_header`，所以標頭與轉送照外層。其他路徑一個字都沒有改
- `scripts/tests/nginx-task-limits.test.mjs` 與 `ci-workflow.test.mjs` 列出全部放寬的路徑，多放寬一個就會紅
- `.github/workflows/ci.yml` 只在 `compose` job 多四行：一個隨機地址、沒有密碼的帳號。沒有新的 secret，也沒有改 `permissions`
- 平台直接收到 6 MB 時自己回 `413`。經過入口的那一段由 CI 的 `compose` 證明，這裡沒有自己起

#### 契約

`backend/openapi.json` 的兩個寫入、`answer` 五個欄位、`answerRules` 六個欄位和 `api-contract.md` 相同，全部必填，沒有多的。沒有 migration，`alembic heads` 只有一個（`c6f2a9d41b73`，#778 的）。`endpoint-authorization.mdx` 的三列和實際放行的身分、遮蔽相同；`error-codes.mdx` 的六個碼與四個 `409` 的先後和實際相同。

### 刻意打破規則

#### 平台的規則

一次只破一條，跑負責的測試，再放回去。`pg` 是只有 PostgreSQL 才有意義的。

39 條裡 36 條有測試變紅。沒有變紅的三條，程式是對的，只是沒有測試守著：

| 打破哪一條                         | 資料庫     | 變紅的測試                                                                                                                                     | 結果                       |
| :--------------------------------- | :--------- | :--------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------- |
| 停用與移除在鎖之前讀時鐘           | PostgreSQL | `test_a_change_that_waited_for_the_row_is_dated_after_the_wait`、`test_a_role_whose_end_was_asked_for_before_the_submission_but_came_after_it` | 抓得到                     |
| 送出在鎖住自己的其他角色之前讀時鐘 | PostgreSQL | 沒有                                                                                                                                           | **沒有測試抓到**，見缺陷 T |
| 不鎖名額                           | PostgreSQL | `test_an_item_taken_away_while_a_write_waits_for_it`                                                                                           | 抓得到                     |
| 先鎖名額、再鎖其他角色             | PostgreSQL | 沒有                                                                                                                                           | **沒有測試抓到**，見缺陷 T |
| 不鎖自己的其他角色                 | PostgreSQL | `test_a_role_that_ends_after_the_submission_keeps_it_final`、`test_a_role_that_ends_before_the_submission_leaves_it_open`                      | 抓得到                     |
| 其他角色改用 `FOR UPDATE`          | PostgreSQL | `test_a_locked_role_does_not_hold_back_rows_that_name_it`                                                                                      | 抓得到                     |
| 成員異動改用 `FOR UPDATE`          | PostgreSQL | `test_a_locked_role_does_not_hold_back_rows_that_name_it`                                                                                      | 抓得到                     |
| 等鎖時被排除，不再看一次           | PostgreSQL | `test_an_item_taken_away_while_a_write_waits_for_it`                                                                                           | 抓得到                     |
| 等鎖時換了一輪，不再看一次         | PostgreSQL | `test_a_task_that_went_back_to_draft_takes_no_write`                                                                                           | 抓得到                     |
| 鎖名額時不比受派者                 | PostgreSQL | `test_an_item_taken_away_while_a_write_waits_for_it`                                                                                           | 抓得到                     |
| 等鎖時任務封存，不再看一次         | PostgreSQL | `test_a_task_archived_while_the_row_is_awaited_is_noticed`                                                                                     | 抓得到                     |
| 內容相同也寫                       | SQLite     | `test_submitting_the_same_again_writes_nothing_and_goes_on`、`test_the_same_draft_again_writes_nothing_and_the_first_always_does`              | 抓得到                     |
| 不比記號                           | SQLite     | `test_a_revision_of_an_abandoned_draft_is_out_of_date`、`test_an_older_version_never_overwrites_a_newer_one`                                   | 抓得到                     |
| 別人的記號晚於內容的檢查           | SQLite     | `test_somebody_elses_item_and_revision_are_not_found`                                                                                          | 抓得到                     |
| 回合結束仍收                       | SQLite     | `test_a_round_that_is_over_is_told_first`、`test_a_round_that_is_over_takes_no_answer` 等 3 則                                                 | 抓得到                     |
| 「不能再改」先於「回合結束」       | SQLite     | `test_a_round_that_is_over_is_told_first`                                                                                                      | 抓得到                     |
| 啟用中的審核員與負責人仍可改       | SQLite     | `test_a_draft_can_be_changed_until_it_is_submitted`、`test_a_question_says_whether_its_answer_can_change_after_submission` 等 4 則             | 抓得到                     |
| 送出後才結束的角色不算             | SQLite     | `test_a_question_says_whether_its_answer_can_change_after_submission`、`test_a_role_disabled_before_and_removed_after_counts` 等 3 則          | 抓得到                     |
| 移除的角色不算                     | SQLite     | `test_a_role_disabled_before_and_removed_after_counts`、`test_a_submitted_answer_stays_what_it_is`                                             | 抓得到                     |
| 已送出的可以存成草稿               | SQLite     | `test_a_submitted_answer_is_no_draft_again`                                                                                                    | 抓得到                     |
| 再送時完成時間跟著動               | SQLite     | `test_a_submitted_answer_can_be_changed_and_submitted_again`                                                                                   | 抓得到                     |
| 不連帶無法判定                     | SQLite     | `test_a_made_up_output_type_follows_the_one_its_entities_come_from`、`test_an_output_type_nobody_knows_is_judged_by_what_it_registers` 等 4 則 | 抓得到                     |
| 反方向也連帶                       | SQLite     | `test_every_answer_of_the_shared_list`                                                                                                         | 抓得到                     |
| 理由可以 501 字                    | SQLite     | `test_every_answer_of_the_shared_list`                                                                                                         | 抓得到                     |
| 收到 6 MiB                         | SQLite     | `test_five_mebibytes_are_read_and_a_byte_more_is_not`                                                                                          | 抓得到                     |
| 收下 NUL                           | SQLite     | `test_what_cannot_be_read_is_422_and_repeats_nothing`                                                                                          | 抓得到                     |
| `answerRules` 給第一個同種的欄位   | SQLite     | `test_the_browser_is_given_what_the_check_uses`                                                                                                | 抓得到                     |
| 紀錄先 commit，再寫歷程            | SQLite     | `test_a_write_that_fails_anywhere_leaves_nothing`                                                                                              | 抓得到                     |
| 送出沒有快照                       | SQLite     | `test_a_relation_needs_no_type`、`test_a_score_between_two_steps_stays_what_it_is` 等 16 則                                                    | 抓得到                     |
| 草稿的內容留在歷程                 | SQLite     | `test_a_draft_keeps_what_is_not_complete`、`test_a_first_draft_leaves_a_record_an_event_and_the_last_activity` 等 9 則                         | 抓得到                     |
| 不從頭找下一筆                     | SQLite     | `test_the_next_item_is_the_first_that_is_not_submitted`                                                                                        | 抓得到                     |
| 下一筆可以是已送出的               | SQLite     | `test_the_last_first_submission_is_told_once`、`test_the_next_item_is_the_first_that_is_not_submitted`                                         | 抓得到                     |
| 草稿不算下一筆                     | SQLite     | `test_the_next_item_is_the_first_that_is_not_submitted`                                                                                        | 抓得到                     |
| 送出改到角色的時間                 | SQLite     | `test_an_answer_needs_only_the_one_row_of_its_author`、`test_only_the_last_activity_of_the_annotator_role_changes`                             | 抓得到                     |
| 不合理的耗時照記                   | SQLite     | `test_a_time_that_cannot_be_right_is_stored_as_unknown`、`test_a_time_that_cannot_be_right_is_unknown` 等 3 則                                 | 抓得到                     |
| 文字和位置可以不一致               | SQLite     | `test_every_answer_of_the_shared_list`                                                                                                         | 抓得到                     |
| 範圍可以超出原文                   | SQLite     | `test_a_draft_is_held_to_the_text_and_the_settings_too`、`test_every_answer_of_the_shared_list` 等 3 則                                        | 抓得到                     |
| commit 之前就找下一筆              | SQLite     | `test_the_next_item_is_looked_for_after_the_commit`                                                                                            | 抓得到                     |
| 讀作答時不比作者                   | SQLite     | 沒有                                                                                                                                           | **沒有測試抓到**，見缺陷 T |

#### 畫面的規則

一次改壞一條，看負責的測試變紅，再放回去；做完 `git diff` 是空的。

| #   | 改壞什麼                               |   紅了幾則 | 其中一則                                                                                                               |
| :-- | :------------------------------------- | ---------: | :--------------------------------------------------------------------------------------------------------------------- |
| M1  | 平台還沒回答就說已儲存                 |          1 | `儲存狀態只有三句 > 存了草稿顯示時間: the platform's time, and never that it is being saved`                           |
| M2  | 按兩下送兩次（一層）                   | **沒有紅** |                                                                                                                        |
| M3  | 晚到的結果當成眼前這一筆的             |          6 | `結果回來時已經在別筆 > 成功: changes that item only, and names it`                                                    |
| M4  | 頁面不在了，晚到的結果照樣動作（一層） | **沒有紅** |                                                                                                                        |
| M5  | 晚到的結果給了下一個人（一層）         | **沒有紅** |                                                                                                                        |
| M6  | 換了帳號不清沒存的（一層）             | **沒有紅** |                                                                                                                        |
| M7  | 送出途中改的也算存好                   |          1 | `寫入期間不送第二次 > one press is one request, whatever is pressed; what is changed meanwhile stays unsaved`          |
| M8  | 存好之後標記還在                       |          3 | `儲存狀態只有三句 > 存了草稿顯示時間: the platform's time, and never that it is being saved`                           |
| M9  | 結果不知道時當成存好                   |          4 | `[04-02-S407] 沒有收到回應時說不確定 > zh-TW > (1) 連線中斷: stays, with what he filled in and no row of the trace`    |
| M10 | 關頁籤不問                             |         13 | `打開一筆時依序用三種內容 > 三種都有時: what is not saved, then the draft once that is given up`                       |
| M11 | 瀏覽器不先問                           |          1 | `重新整理前由瀏覽器先問 > on this tab and on another one, and not when all is saved`                                   |
| M12 | 作答寫進瀏覽器的儲存空間               |          2 | `沒有任何寫入 > answering sends nothing, and leaves nothing in the address or the browser's storage`                   |
| M13 | 電腦睡眠的時間也算                     |          4 | `when the computer sleeps > counts an hour of sleep as it should`                                                      |
| M14 | 分頁在背景也算                         |          2 | `when the clock runs > stops while the browser tab is in the background, and goes on after it`                         |
| M15 | 視窗沒有焦點也算                       |          4 | `when the clock runs > stops while the window has no focus, though it can be seen`                                     |
| M16 | 勾實體不帶關係                         |          4 | `無法判定 > 整合時兩個勾選 > the entities' one empties both answers, and gives each back its own prefill`              |
| M17 | 勾實體時留著關係自己的勾選             |          2 | `無法判定 > 整合時兩個勾選 > 先勾關係再勾實體: the relations' own tick and reason go with the entities' one`           |
| M18 | 只能看的還改得了                       |          7 | `也負責審核或管理的人 > 已送出 (zh-TW): sees his answer, and why he cannot change it`                                  |
| M19 | 只能看的還送得出去                     |          6 | `也負責審核或管理的人 > 已送出 (zh-TW): sees his answer, and why he cannot change it`                                  |
| M20 | 一勾「無法判定」就先標紅               |          1 | `無法判定的理由 > is not asked for in red as soon as 無法判定 is ticked in a block that was marked`                    |
| M21 | 蓋掉另一個視窗存的                     |          1 | `斷線之後去看別筆再回來 > is refused when another window has saved something else since`                               |
| M22 | 認不出是上一輪的                       |          2 | `[04-02-S401] 不是自己的了就說沒有存入 > zh-TW > (6) 設定沒有改: starts over with the new round's own`                 |
| M23 | 進不去的頁面留著沒存的                 |          2 | `沒存的內容什麼時候清掉 > [04-02-S410] 進不去的頁面不留沒存的內容: notFound`                                           |
| M24 | 加上角色後留著不能再改的內容           |          1 | `改到一半時加上角色 > 切走再切回: is told as the item is read again, before he presses anything`                       |
| M25 | 關掉的頁籤留著作答                     |          5 | `取消就留著，放棄才關閉 > a write that comes back after 「放棄變更」 brings nothing back`                              |
| M26 | 按住不放一直送                         |          5 | `四個快捷鍵真的有效 > Ctrl+S is a press of its button once, and nothing while that is off`                             |
| M27 | 上次結果不知道，不先重讀就送           |          5 | `[04-02-S407] 沒有收到回應時說不確定 > zh-TW > (3) 其實已經存入，又改了內容: the next press goes through and leads on` |
| M28 | 版本衝突不說                           |          5 | `版本衝突擋覆寫 > draft: says so until it is closed, and keeps what he filled in`                                      |
| M29 | 還有別筆沒存就回清單                   |          1 | `兩件事分開 > the last submission does not close the tab over another item's changes`                                  |
| M2b | M2 的兩層都拿掉                        |          2 | `寫入期間不送第二次 > one press is one request, whatever is pressed; what is changed meanwhile stays unsaved`          |
| M2c | 只拿掉 M2 的第一層，連單元測試一起跑   |          1 | `a write under way > is refused a second time until it is over, and is each item's own`                                |
| M5b | M5 的兩層都拿掉                        |          1 | `換了帳號就清掉 > 寫入還沒回來: the result is neither told nor shown, and goes to nobody else`                         |
| M4b | M4 的兩層都拿掉                        | **沒有紅** |                                                                                                                        |
| M6b | M6 的兩層都拿掉                        |          9 | `取消就留著，放棄才關閉 > a write that comes back after 「放棄變更」 brings nothing back`                              |
| M30 | 被擋時不移動焦點                       |          7 | `沒完成 > [04-02-S160] 任一區塊沒完成就擋: marks that one only, keeps the others, and goes to it`                      |
| M31 | 已送出的還能存草稿                     |          1 | `已送出的那一行 > says it above the buttons, turns the draft off and says why, in both languages`                      |

- **M2、M5、M6**：同一件事有兩層保護，只拿掉一層時沒有壞；兩層都拿掉就變紅
- **M4**：兩層都拿掉也沒有紅。瀏覽器實測是對的（結果回來時在儀表板，沒有被帶走），缺的是測試，見[缺陷](#缺陷) T4

### 數字

#### 送出一筆，200,000 筆只剩最後一筆

上限是寫入成立之後 2 秒（clarification Q12）。後端的容器限 1 GB、2 顆 CPU。

重跑一輪（`940c08f85`，`node scripts/measure-annotation-reads.mjs --compose <檔> --only submit`，拿著 `machine.lock`，兩次結束碼都是 0）。機器不算閒置，負載 6.6 到 11.8，所以比 D6 記的慢：

| 資料庫                           | 找下一筆，三次（秒） | 整個送出，最高（秒） | 拿著鎖，最高（秒） | 負載        |
| :------------------------------- | :------------------- | -------------------: | -----------------: | :---------- |
| PostgreSQL，剛寫完、沒有統計資料 | 1.62、1.61、1.90     |                 2.06 |               0.08 | 6.6 到 8.0  |
| PostgreSQL，有統計資料           | 0.35、0.25、0.25     |                 0.44 |               0.04 | 8.7 到 9.9  |
| SQLite                           | 1.72、1.36、1.63     |                 1.88 |               0.08 | 9.6 到 11.8 |

最高 1.90 秒，在 2 秒內，但離上限不遠。後端開發者在負載 4 到 5 時量的（移動之前）是 1.30、0.23、1.21 秒。拿著鎖的時間從最高 1.34 秒降到 0.08 秒，移動有用。

#### 25,000 筆標記，一筆 1.67 MB

本機的伺服器，沒有限制，一次，只供參考：

| 資料庫     |  存草稿 |    送出 |    讀回 | 其中一筆相交而被拒絕 |
| :--------- | ------: | ------: | ------: | -------------------: |
| SQLite     | 0.27 秒 | 0.49 秒 | 0.05 秒 |              0.20 秒 |
| PostgreSQL | 0.37 秒 | 0.78 秒 | 0.15 秒 |              0.29 秒 |

#### 測試

| 指令                                                                                                      | 結果                                              |
| :-------------------------------------------------------------------------------------------------------- | :------------------------------------------------ |
| 本單與標記工作區的 20 個整合測試檔，SQLite（`e613a1927`）                                                 | 280 passed，2 skipped（只有 PostgreSQL 才成立的） |
| 同一批，PostgreSQL                                                                                        | 282 passed                                        |
| `tests/unit/task` 與 `tests/lint`                                                                         | 2,475 passed                                      |
| 受最後一個 commit 影響的 5 個檔案，SQLite、PostgreSQL（`940c08f85`）                                      | 各 199 passed                                     |
| `node --test` 四個檔案：量測、入口的上限、CI 工作流程、關鍵覆蓋率                                         | 238 passed                                        |
| 真的伺服器：身分 217、輸入 365、隔離 46、同時 53、歷程 18、送出之後失敗 49、「全部送完」15、虛構類型 9 項 | 兩種資料庫都全部通過                              |

整個後端的測試、覆蓋率與 `compose` 由 CI 跑，這裡沒有重跑。

### DoD

| 項目                                | 結果                                                                                                                                                                                                                                                                                                                                                                                                                      |
| :---------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 每個 Scenario 都有證據              | 通過，225 個                                                                                                                                                                                                                                                                                                                                                                                                              |
| 規格頁驗收標準都有去處              | 通過，64 條                                                                                                                                                                                                                                                                                                                                                                                                               |
| 畫面對照                            | 「差異 → 缺陷 1」一處；其他都是相符、已核可例外或待維護者確認                                                                                                                                                                                                                                                                                                                                                             |
| 樣式腳本                            | 通過，結束碼 0                                                                                                                                                                                                                                                                                                                                                                                                            |
| 後端、前端、E2E、覆蓋率、契約、建置 | CI [51460480929](https://github.com/label-suite/label-suite/actions/runs/51460480929)（`879f50227`）：前端 8,876、後端 SQLite 10,170、PostgreSQL 10,193（0 skipped）、E2E 1,238 passed，一則重跑才過；`answer-isolation` 分支覆蓋率後端 96.7%、前端 94.7%；`compose`、契約、建置、lint 與型別通過。`hooks (macos-latest)` 沒有拿到執行機器，不是測試失敗，要重跑。之後的 `940c08f85` 還沒有跑 CI，合併前由主 session 確認 |
| Alembic 升、降、再升                | 不適用：沒有 migration；由空的資料庫升到最新，兩種資料庫都成功                                                                                                                                                                                                                                                                                                                                                            |
| `scenario-coverage`                 | CI 通過；帳本照下一節更新                                                                                                                                                                                                                                                                                                                                                                                                 |
| 受影響文件同步                      | **不通過**，見[缺陷](#缺陷) 3                                                                                                                                                                                                                                                                                                                                                                                             |

### 帳本與進度欄

歸檔時由 `ops` 改 `scenario-ledger.json`：

- **刪除**（完整驗證）：04-02 的 S05、S10、S29、S33、S103、S139、S140、S146、S162、S163、S317、S321、S324、S325、S327、S328、S397 到 S401、S403 到 S408、S410、S412 到 S415，與 05-03 的 S22。其他完整的，帳本本來就沒有；歸檔時若 #778 已經加上 S75、S89、S92、S102、S110，也一起刪除
- **`status` 是 `partial` 的 3 筆**：

| 編號       | 現在          | `issue` | 還沒驗的                                        |
| :--------- | :------------ | :------ | :---------------------------------------------- |
| 04-02-S168 | 沒有          | 1228    | 審核員真的看工作區時沒有這個指示器              |
| 04-02-S326 | `moved` #1351 | 1351    | 在操作紀錄頁籤上看到同一段理由                  |
| 04-02-S396 | `moved` #1351 | 1351    | 操作紀錄的畫面；審核單位與審核員不變由 #1327 驗 |

模組索引的實作進度：

| 頁    | 本單增加                                                                                                                                                                                                                                              |
| :---- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 04-02 | 標記員可以儲存草稿、送出標記、寫「無法判定」的理由，還沒存的內容留在頁籤裡。完整 60 條；一部分：S168（#1228）、S326（#1351）、S396（#1351、#1327）。拿掉「還不能儲存或送出」，與 S05、S29、S75、S89、S92、S102、S103、S110、S146、S317、S321 待 #1317 |
| 05-03 | S22 送出的回應已驗，整條完成；拿掉「S22 送出的回應待 #1317」                                                                                                                                                                                          |
| 04-01 | 條數不變。S02、S04、S19、S33、S37、S38、S39、S213 改以真的儲存與送出驗過                                                                                                                                                                              |

### 移交

每一張都以 `gh issue view` 查過還開著（2026-12-24）。

| 接手  | 要做的                                                                                                             |
| :---- | :----------------------------------------------------------------------------------------------------------------- |
| #1228 | S168；上線前已送出、還沒指派審核員的那些；審核草稿要記下看到的版本                                                 |
| #1351 | S326、S396 的畫面                                                                                                  |
| #1327 | S396 的審核單位與審核員不變；第一次送出時的分派接在寫完歷程之後、同一個交易裡                                      |
| #1318 | `answer_check.py` 的「還不能作答」那一步與它的句子要拿掉；位置多一種「第幾則」                                     |
| #1319 | 打開題目時就說回合已經結束（現在按下去才知道）；`AnswerLockReader` 加審核中與已定稿；`readOnly` 直接用；S402、S411 |
| #1280 | 說明的視窗開著時，兩顆按鈕、作答與兩個快捷鍵都沒有作用；讀說明的時間不算作答；它的通知用 `workspace-notice.ts`     |
| #1229 | 送出審核時比對作答的識別與版本；更新審核員的最後活動時不得動到 `updated_at`；S409                                  |
| #1258 | 把 `service/annotation_writes.py` 登記進讀作答的名單                                                               |
| #740  | `after_all_submitted` 至少說一次，可能說兩次，接上去的東西要能重複                                                 |
| #771  | 耗時已經真的寫進歷程；清單的「平均速度」仍是未知                                                                   |

平台那一半另外要接手的人知道的：

- #1327：「找下一筆之前」要寫成「commit 之前」。下一筆現在是 commit 之後才找，寫錯位置就不在同一個交易裡
- #1258：改派時，名額上**已送出**的那一筆紀錄也要作廢，不能只作廢草稿。否則接手的人讀不到前一位的內容（這一點守得住），但左欄會說「已送出」，而且他存與送都是 `500`，因為一個名額只能有一份有效的紀錄。現在沒有任何端點做得到這種改派，所以不是本單的缺陷；真的伺服器上直接改資料庫試過
- #740：接點至少說一次，會重複；找下一筆失敗而他沒有再送一次時，不會說

### 人工驗收步驟（留作紀錄）

1. **啟動**：不設 `DATABASE_URL`，用 SQLite。`cd backend && uv run alembic upgrade head`，再 `CORS_ALLOWED_ORIGINS=http://localhost:5318 uv run uvicorn app.main:create_app --factory --host localhost --port 8318`。另一個終端機：`cd frontend && VITE_API_BASE_URL=http://localhost:8318 pnpm exec vite --host localhost --port 5318 --strictPort`。後端 `http://localhost:8318`，前端 `http://localhost:5318`
2. **帳號**：以系統管理員登入，在 `/admin/user-management` 建立專案負責人甲、標記員乙與丙、審核員丁；密碼從設定密碼的連結自己設
3. **準備**：甲建立一個任務（單選標籤加自由文本，都允許「無法判定」），把乙、丙加成標記員、丁加成審核員，匯入 5 筆以上，發布試標
4. **存草稿**：乙從側欄「標記作業」打開第一筆。左下角是「尚未儲存」。選一個標籤 → 「尚未儲存的變更」。按「儲存草稿」 → 上方中間「已儲存」，左下角「上次儲存於 月/日 時:分」，左欄那一列「已儲存」，進度不變
5. **被擋**：按「送出標記」 → 自由文本有紅框與「這一項還沒作答，完成後才能送出」，畫面沒有換筆。勾它的「無法判定」再按 → 理由欄下面「請填寫無法判定的理由」，游標在裡面
6. **送出**：寫理由，按「送出標記」 → 「標記已送出」，換到下一筆，進度加一。回到第一筆 → 按鈕上方「這一筆已經送出……」，「儲存草稿」不能按；改了再送，進度不再加
7. **沒存的內容**：在第二筆改答案，不要存，換到第三筆再回來 → 還在。重新整理 → 瀏覽器先問。關閉頁籤 → 「放棄還沒儲存的標記？」，寫著「樣本 2」
8. **斷線**：開發者工具切成離線，按「儲存草稿」 → 「沒有收到回應，不確定有沒有存入……」，不會自己消失；恢復連線再按 → 「已儲存」
9. **兩個視窗**：同一筆開兩個分頁，各改成不同的標籤，依序按「儲存草稿」 → 後一個說「這一筆在其他分頁已有較新的儲存……」，它的內容還在
10. **不能再改**：甲把乙也加成審核員。乙打開已送出的那一筆 → 兩顆都不能按，寫著原因，答案看得到、選得起來；打開還沒送出的 → 「……送出之後就不能再改」
11. **做完**：送出最後一筆 → 回到標記清單，每一筆都是「已送出」，完成率 100.0%
12. **失敗路徑**：以丙打開乙某一筆的網址 → 到丙自己的第一筆，看不到乙的內容。以甲打開 → 「找不到這個任務」
13. **收尾**：停掉兩個程式，刪掉 `backend/` 裡的 SQLite 檔

只看平台：

1. `cd backend`，設 `AUTH_SECRET`、`DATASET_DIGEST_KEY`（各 64 個十六進位字元）、`CORS_ALLOWED_ORIGINS=http://localhost:5317`、`UPLOAD_STORAGE_ROOT`。Lite 再設 `SQLITE_PATH`；正式層設 `DATABASE_URL=postgresql+asyncpg://…`
2. `uv run alembic upgrade head`，再 `uv run uvicorn app.main:create_app --factory --port 8317`；`http://127.0.0.1:8317/api/v1/health` 要回 `"database":"ok"`
3. 專案負責人發布一個試標，兩位標記員各有自己的筆。以標記員登入，讀 `…/annotation-workspace-items/{那一筆}?runType=dry_run`，記下 `answer.revision`
4. 帶 `X-CSRF-Token` 對 `…/annotation-draft` 送 `PUT`：`200`、`saved`。原封不動再送：同一個 `savedAt`。改內容、帶舊記號：`409 ANNOTATION_VERSION_CONFLICT`
5. 對 `…/annotation-submission` 送 `PUT`：`200`、`submitted`、有 `nextItemId`。再存草稿：`409 ANNOTATION_ALREADY_SUBMITTED`
6. 刻意要試的：以另一位標記員讀同一筆，`answer` 是 `pending`、`outputs` 是 `null`；以審核員讀，`404`；替他加上審核員角色後改了再送，`409 ANNOTATION_SUBMISSION_FINAL`，訊息不說是哪一個角色
7. 收尾：停掉伺服器，刪掉那一個 SQLite 檔或容器

### 缺陷

1. **[Medium] 外殼自己的通知蓋住「儲存草稿」與「送出標記」**
   - 對應：規格 04-02 §中欄下方：操作列 第 8 條「這一頁的通知出現在畫面上方置中，不蓋住操作列」；delta `annotation-saving`「每一種結果都說得出有沒有存入」
   - 預期／實際：停在工作區時看到的通知都在上方。實際上工作區自己的在上方，外殼的仍在下方中間：1440 × 900 時在 (648, 834) 到 (1032, 876)，兩顆按鈕在 (894, 840) 到 (1100, 884)，「儲存草稿」整顆被蓋住，「送出標記」蓋住一部分。這一則正好是有沒存的內容時才會出現
   - 重現：1440 寬，在工作區改一個答案，「已開啟 N 頁」→「全部關閉」→「1 個頁籤有未儲存變更，沒有關閉。」停 5 秒。同一個瀏覽器換人登入的那一則停 8 秒，也一樣。375 寬時沒有蓋住按鈕，蓋住「說明與檔案」的把手
   - 負責角色：`frontend-developer`。重驗：還沒有修。建議：`toast` 沒有指定位置時，由目前的頁面決定預設位置；`shell-main.tsx`、`tab-effects.ts`、`app-root.tsx`
2. **[Medium] 操作列上方那一行換掉時，讀螢幕的人聽不到**
   - 對應：`ui-design.md` §一行說明的先後 最後一條「頁面開著時內容換了，以 `role="status"` 說一次」；規格 04-02 §儲存草稿與提交（沒有存入一定看得到原因）
   - 預期／實際：回合結束時按「送出標記」，畫面上只有那一行說明，沒有通知；頁面的朗讀區只有「樣本 1 / 5」，沒有任何一句說沒有存入，兩顆按鈕同時停用。改到一半加上審核員時，聽得到「剛才的內容沒有存入。」，聽不到原因
   - 重現：打開一筆、改答案，結束回合，按「送出標記」，看頁面上全部的 `role="status"`、`role="alert"` 與 `aria-live`。`submission/action-row.tsx` 的 `ws-action-note` 是一般的 `<p>`
   - 負責角色：`frontend-developer`。重驗：還沒有修。同一筆開著時換了才說，換筆時不說；要有測試
3. **[Medium] 隱私權政策範本的一句話已經不對**
   - 就是平台那一半的 P1，寫在下面；兩邊各自找到。負責角色：`technical-writer`
   - 重驗：主 session 說正在修，寫這份報告時還沒有進來
4. **[Low] #1385 移交的整理還沒有做**
   - `frontend/src/features/annotation/guarded-read.ts` 收到 `401` 時仍自己再問一次登入狀態（`askForSession`）；issue 上是未勾的一項。行為沒有錯：登入結束時正確到登入頁，只是多問
   - 負責角色：`frontend-developer`；不做的話要在 issue 上移交，不能留著未勾
5. **[Low] 從「已開啟 N 頁」的選單關頁籤，取消之後焦點不見**
   - 按「取消」或 `Esc` 之後焦點在 `body`，因為選單已經收起。用鍵盤的人要從頭走。`ui-design.md` §確認視窗 寫「焦點回到原本的地方」。`submission/unsaved-dialog.tsx` 的 `onCloseAutoFocus`；原本的元素不在時，可以給那個頁籤或選單的按鈕
   - 負責角色：`frontend-developer`

- **T4 [Low]** 送出的結果回來時人已經離開工作區，不會被帶走：把 `use-answer-writes.ts` 兩處 `mounted` 的判斷都拿掉，`results`、`unsaved` 兩檔 91 則都還是綠的。行為是對的，缺一則測試

#### 平台找到的

主 session 說 P1 與三則缺的測試正在修，寫這份報告時還沒有進到 `feat/annotation-submission`，所以沒有重驗。

1. **[Medium] P1，文件寫的不是現況**
   - 對應：#1317 本文「從 #774 移交」的第三項，合併前要勾
   - 預期／實際：`docs/deployment/privacy-policy-template.mdx` 第 79 行仍寫「還沒有功能寫入標記歷程，所以現在沒有登入紀錄被引用」。從這一張起，每次存草稿與送出都會引用當時的登入紀錄（`annotation_history_event.account_session_id`）
   - 重現：`grep -n "還沒有功能寫入標記歷程" docs/deployment/privacy-policy-template.mdx`
   - 負責角色：`technical-writer`
2. **[Medium] T1，沒有測試守住「只有作者讀得到」的那一個條件**（程式是對的）
   - 對應 Scenario：接手的人看不到前一位的草稿、別人的作答不在任何讀取裡；Hard Rule 6
   - 預期／實際：把 `repository/annotation_work.py` `current_record` 的 `AnnotationRecord.author_membership_id == membership_id` 拿掉，`IT/test_annotation_readback.py` 與 `IT/test_annotation_current_record.py` 仍全綠。現有的測試在改派時先把草稿作廢，所以由「沒有作廢」那個條件擋下。真的伺服器上把還有效的紀錄留在改派的名額上，接手的人看到的是待標記、沒有內容
   - 建議：在 `test_annotation_readback.py` 加一則，直接改名額的受派者、不作廢紀錄，草稿與已送出各一次
   - 負責角色：`backend-developer`
3. **[Medium] T2，沒有測試守住送出讀時鐘的位置**（程式是對的）
   - 對應 Scenario：停用角色與送出同時發生，「停用先完成的可以改」
   - 預期／實際：把 `service/annotation_writes.py` 的 `now = self._clock()` 移到 `other_roles` 之前，`IT/test_annotation_writes_race.py` 仍全綠。`test_a_role_that_ends_before_the_submission_leaves_it_open` 停住停用時，它的時鐘已經讀過，比送出的早；要讓送出先開始、等在那一列上，停用再讀時鐘。後果是多鎖一筆，不會少鎖
   - 負責角色：`backend-developer`
4. **[Medium] T3，沒有測試守住「其他角色先於名額」的上鎖順序**（程式是對的）
   - 對應：#1317 本文「上鎖順序」；design D2
   - 預期／實際：把 `lock_slot` 移到 `other_roles` 之前，`IT/test_annotation_writes_race.py` 與 `…_race_items.py` 仍全綠。現在沒有別人先拿成員資格再拿同一個名額，所以還不會死結；#1327 會。看送出的句子先後就守得住
   - 負責角色：`backend-developer`

### 觀察

- **比畫面高的那一塊被擋**：手機上整合的那一塊比畫面高，捲過去之後只看得到左右兩條紅線，看不到標題與最下面那一句；通知有說。規格只要求捲到看得見
- **另一個視窗已經送出**：這一邊按「儲存草稿」之後，上方說已經送出，左欄那一列仍是「已儲存」、進度少一，下一次送出或重新載入才對
- **登入結束**：沒存的內容不見了，登入頁不說，和其他頁相同（`ui-design.md` §還沒存的內容）
- **CI 有一則重跑才過**：`annotation-workspace-open.spec.ts` 的 04-02-S11，第一次打開題目 5 秒內沒有出現。那一段跑了 36 分鐘，別段 18 到 23 分鐘，像是機器慢；原因沒有查明
- **標籤顏色的對比**：任務自己設定的顏色（例如 `#10B981`）當文字時對比 2.54，和 #778 相同

平台：

- 錯誤一次全部回報，所以 25,000 筆標記的標籤都不對時，回應有 25,000 個錯誤、3.5 MB。正常操作做不出來，內容也沒有外露
- 起算時間早於 1970 年是 `422`，`api-contract.md` 的表沒有寫
- 掃描時專案負責人的 `getTaskSettingsDetail` 有四次 `500`：測試準備的任務缺 `categories`，補上就正常，不是產品的問題

### 沒有查到的

- **真的手機**：手機的鍵盤彈出時，正在打的欄位看不看得到，只用縮短視窗模擬；鍵盤彈出之後、打第一個字之前，模擬時輸入框在操作列後面，真的手機會不會自己捲沒有看過
- **手機瀏覽器重新整理**不一定會先問，這是瀏覽器決定的
- **真的讀螢幕軟體**：只看朗讀區的內容與名稱、說明，沒有用 VoiceOver 或 NVDA 聽
- **電腦睡眠**：只有假時鐘的測試，沒有真的讓電腦睡眠
- Safari 與 Firefox；輸入法用事件模擬，沒有真的注音

平台：

- 沒有自己起 `compose`：經過公開入口的 4.9 MiB、5.5 MB、7 MB 由 CI 證明
- 角色的上鎖、改派與排除、退回草稿、回合結束、關掉權限那一格，只以整合測試驗，沒有在真的伺服器上重做；改派與排除還沒有端點，兩邊都是直接寫資料庫
- 沒有量很多位標記員同時送出的吞吐量，也沒有量 5 MiB 的作答在 1 GB 的容器裡用多少記憶體
- 沒有跑 WebKit、瀏覽器或任何畫面

### 已知的限制

- 某一筆改過沒存，他在看別筆時那一筆被改派走，而他沒有再打開它：頁籤的未儲存清單仍列著這一筆，直到他放棄。不會存錯任何內容（主 session，2026-12-24 接受）
- 兩個分頁同時送出最後兩筆時，兩邊都可能說全部送完
- 先停用審核員角色、送出、再移除那個角色：那一筆會多鎖住（clarification Q3）

### 待處理

無。
