## 驗收：final-exceptions

結論：**通過**（待維護者確認 0 筆）。可以歸檔；合併前仍要最後一個提交的 CI 全綠

沒有找到產品的缺陷。專案負責人把仲裁選了「兩者皆非」的項目逐項收得完，收完單位就定稿；沒有資格的人進不去，標記員看不出來。52 條驗收標準裡，42 條整條驗完，10 條驗了本單的一半：4 條剩下的在 #1259，5 條在 #1351，1 條在 #1258。

驗收日期 2026-12-31。產品程式的版本是 `5c6563b18`，之後的提交只有本報告與 `scenario-ledger.json`。

### 怎麼驗的

- **API**：真的登入、真的 HTTP，同一批腳本對 SQLite 與 PostgreSQL 17 各跑一次，各 4,030 項，全部相符。建立任務、作答、審核、仲裁、處置、標記完成都走正式的端點
- **畫面**：正式建置的前端，後端是 SQLite。Chromium 與 WebKit 各 46 組，中文與英文；另有寬度、數字、自己還沒送出、沒有連結等 11 組。全部相符。讀取失敗、延遲與斷線由瀏覽器攔截
- **直接改資料庫的**：單位歸哪一位審核員；第二位專案負責人的成員資格，因為沒有端點加得了；另一份資料庫的標準答案與切分。沒有任何處置是寫進資料庫的
- **測試**：標「測試」的是專案的測試，本次重跑過；標「CI」的沒有重跑，採用 `5c6563b18` 的 [CI](https://github.com/label-suite/label-suite/actions/runs/52787482120)
- 200,000 筆的時間沒有在本機重量，採用 GitHub 主機的數字，見 `system-design.md` §花多少。36 次都在上限內；那時的程式是 `74b468621`，之後 `backend/app` 沒有改過

### 誰讀得到、誰處置得了

四個端點、兩種資料庫、兩種語言都相同。拒絕的 `data` 都是 `null`，沒有姓名、理由或答案；全部拒絕之後，每一張資料表都沒有變。

| 誰                                                                                       | 外框與清單                              | 讀一項與確認處置                                                          |
| :--------------------------------------------------------------------------------------- | :-------------------------------------- | :------------------------------------------------------------------------ |
| 沒有登入、已經登出的登入狀態                                                             | `401 AUTH_REQUIRED`                     | 同左                                                                      |
| 標記員、審核員、裁定它的仲裁者、系統管理員、外人、別的任務的專案負責人、停用的專案負責人 | `404`                                   | `404`，和「沒有這個任務」「沒有這一項」逐字相同                           |
| 啟用中的專案負責人；他標記過、審過或仲裁過那個單位也一樣                                 | `200`                                   | `200`；歷程的角色是專案負責人                                             |
| 專案負責人，自己也被指派標記同一筆而還沒送出                                             | `200`，那幾項照列、照數，沒有寫是哪一項 | `409 REVIEW_OWN_ITEM_PENDING`；那一項還開著或已收尾逐字相同。送出之後照常 |
| 平台關掉專案負責人的「檢視任務詳情」那一格                                               | `403 PERMISSION_DENIED`                 | 同左；標記員仍是 `404`                                                    |
| 路徑寫標記員、審核員或亂寫的角色；別的階段；別的任務的那一項；採了一邊的票；單位的識別碼 | —                                       | `404`                                                                     |
| 沒有 CSRF；本文超過 5 MiB                                                                | —                                       | `403`；`413`（標記員仍是 `404`）                                          |
| 501 字、第五種處置、自訂沒有答案、不是自訂而有答案、負的次數等 14 種                     | —                                       | `422`，回應與紀錄檔沒有送來的字                                           |

放行的角色與遮蔽的欄位和 `endpoint-authorization.mdx` 那四列相同。

### 別人看得出什麼

同一個資料庫複製成兩份，另一份先把標準答案、受保護的欄位換成別的內容、切分全部對調，再以同樣的登入狀態讀兩邊。

1. **測試集**：八個人（兩位專案負責人、兩位標記員、同時是負責人與標記員的、兩位審核員、仲裁者）讀四個任務，6,192 個回應逐字相同。同一位負責人在兩邊以四種做法處置，連同被拒絕與重送共 120 次寫入，結果也逐字相同
2. **試標還沒結束，只在另一份處置**：

| 誰                         | 結果                                                                                                     |
| :------------------------- | :------------------------------------------------------------------------------------------------------- |
| 兩位標記員                 | 468 個回應的本文與標頭逐字相同；任務卡的順序不變；再送出與存草稿被擋的回應也相同。沒有負責人的姓名與理由 |
| 同時是負責人與標記員的那位 | 以標記員身分讀到的都相同，只有負責人自己的頁面不同                                                       |
| 沒有參與的審核員           | 只有他用網址打開那個單位時不同：逐項的結果。清單、左欄與數字都相同，沒有任何理由                         |
| 專案負責人                 | 任務概覽、成員管理與例外處置的數字與清單不同。這也證明比對抓得到差異                                     |

3. **正式標記**：標記員只看得到那一筆從「審核中」變成「已定稿」，沒有原因、姓名與處置
4. **回合結束**：一邊以「採用標記員答案」結束，另一邊以「排除於資料集」結束。標記員讀到的除了時間以外都相同

兩個後端的 `DEBUG` 紀錄檔都找不到標準答案、答案或理由。

### 同時發生與重送

兩條真的連線同時送出，兩種資料庫：

| 情況                                                                                 | 結果                                                                       |
| :----------------------------------------------------------------------------------- | :------------------------------------------------------------------------- |
| 兩位負責人處置同一項，5 次                                                           | 恰一個成立，另一個是「已經有變動」；收尾只有一列                           |
| 同一個單位的兩項，5 次                                                               | 都成立，只定稿一次，最後的答案兩項都在                                     |
| 一位送自訂答案，另一位處置同一種類型的別項，5 次                                     | 恰一個成立，沒有寫到一半的                                                 |
| 一位自訂實體，另一位採用用到那些實體的關係，5 次                                     | 先到的成立，後到的是「用到的實體變了」                                     |
| 處置與停用這位負責人，3 次；處置與別的單位的裁定，2 次                               | 說成立才有寫入，之後是 `404`；都成立                                       |
| 試標最後兩個單位各一項，3 次；最後一項，4 次                                         | 回合恰結束一次，IAA 算一次；後到的得到自己的原因，不是一般的衝突           |
| 同樣的內容再送一次：中間有別人的處置、單位定稿、回合結束、任務完成之後               | `200`，沒有寫入                                                            |
| 換了理由、處置或次數再送；另一位負責人送同樣的字                                     | `409 EXCEPTION_ALREADY_RESOLVED`                                           |
| 仲裁者把第一次的裁定再送一次（task 4.3）：例外收了一半、同時收最後一項、回合結束之後 | `200`，狀態仍是第一次的 `disputed`，沒有寫入；當時就定稿的仍是 `finalized` |

### 從例外到最後的答案

我照規格條文另外寫了一份算法，兩種資料庫各用 346 個單位、1,052 個例外項比對：八種輸出類型、試標與正式標記，兩位負責人以隨機的順序與四種做法處置，共 962 次。

- 每一次處置之前，讀到的兩邊、每一項的結果、能不能自訂、可以連的實體都和算法相同
- 最後的答案逐項相同，存著的和定稿卡相同；依據、被排除的項與路線也相同
- 92 筆關係因為用到的實體不在而離開，和算法相同，定稿卡逐筆寫出
- 16 次採用某一邊會合不起來，恰好是算法說的那 16 次被擋下；改成排除就成立
- 每一次都恰好多該有的歷程，只有改變答案的最後一筆有快照；原本的票與先前的收尾都沒有變
- 每一次都比對剩下的項數：回應、清單、外框與成員管理相同，下一項先開同一個單位的

### Scenario 結果

「我自己確認的」是上面的腳本與瀏覽器；寫「—」的只有測試。

| 能力                    | Scenario                               | 我自己確認的                                                     | 測試                                                                                                             | 結果 |
| :---------------------- | :------------------------------------- | :--------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- | :--- |
| annotation-history      | 改過答案卻沒有快照時拒絕               | —                                                                | `test_history_write_checks.py`                                                                                   | 通過 |
| 同上                    | 答案沒有改過的通過可以沒有快照         | —                                                                | `test_history_write_checks.py`                                                                                   | 通過 |
| 同上                    | 草稿與排除不得帶快照                   | —                                                                | `test_history_write_checks.py`                                                                                   | 通過 |
| 同上                    | 一次裁定每種輸出類型只存一份快照       | —                                                                | `test_arbitration.py`、`test_history_write_checks.py`                                                            | 通過 |
| 同上                    | 一次裁定很多項只存一份                 | —                                                                | `test_arbitration.py`                                                                                            | 通過 |
| 同上                    | 一次處置每種輸出類型只存一份快照       | API：962 次處置逐次看歷程，只有改變答案的最後一筆有              | `test_exception_resolution.py`、`test_history_write_checks.py`                                                   | 通過 |
| backend-code-boundaries | 工作區的三種越界都被擋下               | —                                                                | `test_annotation_list_readers.py`                                                                                | 通過 |
| 同上                    | 讀自己的作答只有一處                   | —                                                                | `test_annotation_list_readers.py`                                                                                | 通過 |
| 同上                    | 審核讀受審的答案只有一處               | —                                                                | `test_review_readers.py`                                                                                         | 通過 |
| 同上                    | 標記員的讀取只問得到兩個是非           | —                                                                | `test_annotation_list_readers.py`                                                                                | 通過 |
| 同上                    | 讀送出過的審核內容只有兩處             | —                                                                | `test_annotation_list_readers.py`、`test_review_readers.py`                                                      | 通過 |
| 同上                    | 讀票與最後的答案只有列出的地方         | —                                                                | `test_review_readers.py`                                                                                         | 通過 |
| 同上                    | 讀例外收尾只有列出的地方               | —                                                                | `test_review_readers.py`                                                                                         | 通過 |
| database-migration      | 升到最新後擋得住不合的收尾             | 修改、刪除與清空資料表，兩種資料庫都擋下                         | `test_exception_append_only.py`、`test_exception_migration.py`                                                   | 通過 |
| 同上                    | 有收尾時拒絕降版                       | 兩種資料庫真的升、降、再升，見下                                 | `test_exception_migration.py`                                                                                    | 通過 |
| 同上                    | 前一版的程式讀得了收尾過的資料         | 真的跑 `main` 的後端，見下                                       | `test_exception_previous_version.py`                                                                             | 通過 |
| exception-pool          | 每一種人處置一次                       | API：四個端點、兩種語言，見上                                    | `test_exception_access.py`                                                                                       | 通過 |
| 同上                    | 當事的專案負責人照樣能處置             | API：他標記過、審過、仲裁過各一次，歷程的角色都是專案負責人      | `test_exception_access.py`、`test_exception_resolution.py`                                                       | 通過 |
| 同上                    | 自己還沒送出標記的專案負責人什麼都沒有 | API：開著與收尾之後逐字相同；送出之後照常                        | `test_exception_access.py`                                                                                       | 通過 |
| 同上                    | 拒絕不必等別人的處置                   | —                                                                | `test_exception_race.py`                                                                                         | 通過 |
| 同上                    | 清單和數字永遠相同                     | API：每次處置後比對清單、外框與成員管理                          | `test_exception_items.py`                                                                                        | 通過 |
| 同上                    | 清單說得出是哪一項                     | API：和兩邊的答案逐項比                                          | `test_exception_items.py`                                                                                        | 通過 |
| 同上                    | 哪一個角色都看不出測試集               | API：換掉標準答案與切分，八個人每一個回應都相同                  | `test_annotation_workspace_isolation.py`、`test_exception_items.py`、`test_review_isolation.py`                  | 通過 |
| 同上                    | 只有關係的任務給資料集的實體           | API：有位置的四個，沒有位置的那一個與受保護的欄位都不在          | `test_exception_item_parts.py`                                                                                   | 通過 |
| 同上                    | 每一項的欄位恰好是列出的               | API：讀過全部欄位，沒有 Email、帳號識別碼                        | `test_exception_items.py`                                                                                        | 通過 |
| 同上                    | 採審核員的無法裁決也不回填原答案       | API：任務不允許「無法判定」時照樣成立                            | `test_exception_resolution.py`                                                                                   | 通過 |
| 同上                    | 例外池是最後一道                       | API：四種處置之後都離開清單，不能再處置                          | `test_exception_resolution.py`、`annotation-exception.spec.ts`                                                   | 通過 |
| 同上                    | 全數收尾後定稿                         | API：346 個單位，恰好在最後一項定稿                              | `test_exception_resolution.py`                                                                                   | 通過 |
| 同上                    | 自訂答案取代已經定案的項目             | API：S356 整題；畫面：兩種語言                                   | `test_exception_resolution.py`                                                                                   | 通過 |
| 同上                    | 自訂答案一併收尾同一類型的項目         | API、畫面：四項一起離開，關係那一項留著                          | `test_exception_resolution.py`                                                                                   | 通過 |
| 同上                    | 收尾途中失敗時什麼都不留               | —                                                                | `test_exception_resolution.py`                                                                                   | 通過 |
| 同上                    | 例外讓回合結束                         | API：兩人同時，試標 3 次，回合恰好結束一次                       | `test_exception_round_end.py`                                                                                    | 通過 |
| 同上                    | 自訂答案只寫入合法答案                 | API：每種類型至少兩種不合法的，回應沒有送來的字                  | `test_exception_refusals.py`、`test_custom_answer.py`                                                            | 通過 |
| 同上                    | 已有一項排除時直接送出自訂答案被拒絕   | API：`custom_not_offered`，沒有寫入；試標也一樣                  | `test_exception_refusals.py`                                                                                     | 通過 |
| 同上                    | 自訂答案單獨檢查不看別的類型           | API：實體是「無法判定」時，空的清單與不存在的實體仍被擋下        | `test_exception_refusals.py`、`test_custom_answer.py`                                                            | 通過 |
| 同上                    | 關係的兩端要是給過他的實體             | API：含還開著的、被拿掉的、之後才定案的、類型不同的              | `test_exception_refusals.py`、`test_custom_answer.py`                                                            | 通過 |
| 同上                    | 控制項填不出來的都不收                 | API：沒有位置、少一個維度、沒有段落；不在級距上的評分收下        | `test_custom_answer.py`、`test_final_answer_cases.py`                                                            | 通過 |
| 同上                    | 自訂答案可以是無法判定                 | API、畫面：理由留白照樣成立                                      | `test_exception_resolution.py`                                                                                   | 通過 |
| 同上                    | 採用的答案合不起來時平台也擋           | API：16 次，恰好是另寫的算法說的那幾次                           | `test_exception_refusals.py`                                                                                     | 通過 |
| 同上                    | 兩種變動分得開                         | API：五種都是預期的結果，拒絕的沒有寫入                          | `test_exception_replay.py`                                                                                       | 通過 |
| 同上                    | 看過再確認就成立                       | API、畫面：他拉的那一筆還在，最後的答案沒有它                    | `test_exception_replay.py`                                                                                       | 通過 |
| 同上                    | 兩位專案負責人真的同時確認             | API：八組，見上                                                  | `test_exception_race.py`                                                                                         | 通過 |
| 同上                    | 自訂答案重送不會多寫一批               | API：單位定稿、回合結束、任務完成之後都不寫入                    | `test_exception_replay.py`                                                                                       | 通過 |
| 同上                    | 中間有別人的處置時重送仍認得           | API：前後各有別人的一次；另一個人送同樣的字被拒絕                | `test_exception_replay.py`                                                                                       | 通過 |
| 同上                    | 先同一個單位再照順序                   | API：照條文的順序走完，剩下的是自己還沒送出                      | `test_exception_resolution.py`                                                                                   | 通過 |
| 同上                    | 標記員在試標看不出處置                 | API：468 個回應逐字相同，見上                                    | `test_exception_isolation.py`                                                                                    | 通過 |
| 同上                    | 處置的理由只有專案負責人看得到         | API：審核員、標記員、紀錄檔都沒有。專案負責人的歷程沒有端點可看  | `test_exception_isolation.py`                                                                                    | 通過 |
| 同上                    | 二十萬筆的處置都在上限內               | —                                                                | `measure-annotation-reads.mjs`（GitHub 的主機）                                                                  | 通過 |
| 同上                    | 無關的單位變多時不多查例外             | —                                                                | `test_exception_volume.py`                                                                                       | 通過 |
| exception-workspace     | 第 1 層（專案負責人）                  | 畫面                                                             | `annotation-workspace-page.exception.test.tsx`                                                                   | 通過 |
| 同上                    | 第 2 層（專案負責人）回最終例外池      | 畫面：到標記進度分頁、最終例外池的位置                           | `annotation-workspace-page.exception.test.tsx`                                                                   | 通過 |
| 同上                    | 例外畫面沒有自動儲存列                 | 畫面：兩個快捷鍵都沒有寫入                                       | `annotation-workspace-page.exception.test.tsx`                                                                   | 通過 |
| 同上                    | 例外畫面的計數單位                     | 畫面                                                             | `annotation-workspace-page.exception.test.tsx`                                                                   | 通過 |
| 同上                    | 自己沒送出的那幾項不能處置             | 畫面：乙停用，下一項跳過；用網址打開回任務詳情                   | `annotation-workspace-page.exception.test.tsx`                                                                   | 通過 |
| 同上                    | 左側清單分得出是哪一項                 | 畫面：和卡上的標題相同，沒有鍵名                                 | `annotation-workspace-page.exception.test.tsx`                                                                   | 通過 |
| 同上                    | 例外處置的題目文字只出現一次           | 畫面：每一步都數過，恰一份                                       | `annotation-exception.spec.ts`                                                                                   | 通過 |
| 同上                    | 例外處置看得到兩組說明                 | 畫面、API：兩個檔案都讀得到，標記員讀不到                        | `test_review_guideline_files.py`、`annotation-workspace-page.exception.test.tsx`                                 | 通過 |
| 同上                    | 手機用上一項與下一項換                 | 畫面：375，四顆處置一行一顆                                      | `annotation-exception.spec.ts`、`annotation-workspace-page.exception.test.tsx`                                   | 通過 |
| 同上                    | 選自訂答案時畫面不跳                   | 畫面：375 與 1470、滑鼠與鍵盤，最多移動 0.12 px                  | `annotation-exception.spec.ts`                                                                                   | 通過 |
| 同上                    | 處置例外時從側欄離開                   | 畫面                                                             | `annotation-workspace-page.exception.test.tsx`                                                                   | 通過 |
| 同上                    | 任何頁面都沒有連結                     | 畫面：儀表板、任務列表、任務詳情每一個分頁                       | `exception-links.test.tsx`                                                                                       | 通過 |
| 同上                    | 仲裁理由就地可見                       | 畫面：三個姓名與理由；理由空白                                   | `exception-card.test.tsx`                                                                                        | 通過 |
| 同上                    | 還有幾項寫在卡上                       | 畫面：3、2、沒有這一句                                           | `exception-card.test.tsx`                                                                                        | 通過 |
| 同上                    | 選取不寫入                             | 畫面：換了四次，沒有寫入的請求                                   | `exception-card.test.tsx`                                                                                        | 通過 |
| 同上                    | 確認才寫入                             | 畫面：連按兩下只送一次                                           | `annotation-workspace-page.exception-confirm.test.tsx`                                                           | 通過 |
| 同上                    | 彙整區塊的兩種狀態                     | 畫面                                                             | `exception-card.test.tsx`                                                                                        | 通過 |
| 同上                    | 排除不顯示定案值                       | 畫面                                                             | `exception-card.test.tsx`                                                                                        | 通過 |
| 同上                    | 理由空白仍可確認                       | 畫面                                                             | `exception-card.test.tsx`                                                                                        | 通過 |
| 同上                    | 切換處置不清理由                       | 畫面                                                             | `exception-card.test.tsx`                                                                                        | 通過 |
| 同上                    | 試標的處置理由說明誰會看到             | 畫面：試標恰一次，正式標記沒有                                   | `exception-card.test.tsx`                                                                                        | 通過 |
| 同上                    | 裁定與處置理由最多 500 字              | 畫面：打不進去；API：501 字 `422`                                | `test_arbitration_schemas.py`、`exception-card.test.tsx`、`arbitration-card.test.tsx`                            | 通過 |
| 同上                    | 沒有標的那一側寫不標這一項             | 畫面：彙整與定稿卡同一個字                                       | `exception-card.test.tsx`、`ruled-card.test.tsx`                                                                 | 通過 |
| 同上                    | 自訂答案只在正式標記                   | 畫面：試標三種                                                   | `custom-answer.test.tsx`                                                                                         | 通過 |
| 同上                    | 自訂答案用原本的作答控件               | 畫面：標籤、實體、關係；其他類型是測試                           | `custom-answer.test.tsx`                                                                                         | 通過 |
| 同上                    | 自訂答案從空白開始                     | 畫面：(1)、(2)、(3)                                              | `custom-answer.test.tsx`                                                                                         | 通過 |
| 同上                    | 確認前看得到會一併收尾的項目           | 畫面：另外 2 項，沒有列出關係                                    | `custom-answer.test.tsx`                                                                                         | 通過 |
| 同上                    | 已有一項排除時不提供自訂答案           | 畫面                                                             | `custom-answer.test.tsx`                                                                                         | 通過 |
| 同上                    | 沒有定案的實體可以連時先處置實體       | 畫面                                                             | `custom-answer.test.tsx`                                                                                         | 通過 |
| 同上                    | 沒有東西可以先處置時不叫他先處置實體   | 畫面：(1)；(2)、(3) 是測試                                       | `custom-answer.test.tsx`                                                                                         | 通過 |
| 同上                    | 只有關係的任務拉得出關係               | 畫面：選實體以外的字不填入，說明相同                             | `custom-answer.test.tsx`                                                                                         | 通過 |
| 同上                    | 另一個視窗先收尾時整批不寫入           | 畫面：(1)、(2)；重新載入之後理由還在                             | `annotation-workspace-page.exception-confirm.test.tsx`                                                           | 通過 |
| 同上                    | 例外池採用答案也要合得起來             | 畫面：沒有請求送出；排除照常                                     | `annotation-workspace-page.exception-confirm.test.tsx`                                                           | 通過 |
| 同上                    | 自訂的關係會不列入時寫在那一筆         | 畫面：(1)、(2)                                                   | `annotation-workspace-page.exception-confirm.test.tsx`                                                           | 通過 |
| 同上                    | 例外的預覽和平台相同                   | 畫面：確認之前寫的，就是定稿卡寫的                               | `final-answer.test.ts`                                                                                           | 通過 |
| 同上                    | 例外收尾完回到最終例外池               | 畫面：上一頁不會回到那一項                                       | `annotation-workspace-page.exception-confirm.test.tsx`                                                           | 通過 |
| 同上                    | 確認之後先開同一個單位的下一項         | 畫面：焦點在標題；API                                            | `annotation-workspace-page.exception-confirm.test.tsx`                                                           | 通過 |
| 同上                    | 開到已經處置過的例外項                 | 畫面：兩種與沒有帶是哪一項                                       | `annotation-workspace-page.exception.test.tsx`                                                                   | 通過 |
| 同上                    | 沒送出的選擇換單位還在                 | 畫面                                                             | `annotation-workspace-page.exception-unsaved.test.tsx`、`annotation-workspace-page.review-unsaved.test.tsx`      | 通過 |
| 同上                    | 關閉頁籤先問沒送出的裁定與處置         | 畫面                                                             | `annotation-workspace-page.exception-unsaved.test.tsx`、`annotation-workspace-page.review-unsaved.test.tsx`      | 通過 |
| 同上                    | 三種寬度都處置得完                     | 畫面：375、768、1024、1470，兩種主題、兩種語言                   | `annotation-exception.spec.ts`                                                                                   | 通過 |
| 同上                    | 只用鍵盤處置                           | 畫面：每一個控制項都看得到焦點外框                               | `annotation-exception.spec.ts`                                                                                   | 通過 |
| final-answer            | 每一種形狀都組得出來                   | —                                                                | `test_final_answer.py`、`test_final_answer_cases.py`                                                             | 通過 |
| 同上                    | 虛構的輸出類型不必改程式               | —                                                                | `test_arbitration_new_output_type.py`、`test_exception_new_output_type.py`、`test_final_answer.py`               | 通過 |
| 同上                    | 收尾之後每一種形狀都組得出來           | API：八種輸出類型、兩個階段，和照規格另寫的算法相同              | `test_final_answer.py`、`test_final_answer_cases.py`                                                             | 通過 |
| 同上                    | 配對任務跨段的三元組爭議項不合併       | API：自訂的實體在另一段，關係離開                                | `test_final_answer.py`                                                                                           | 通過 |
| 同上                    | 關係跟著實體不列入                     | API：92 筆，和算法相同                                           | `test_arbitration.py`、`test_final_answer.py`                                                                    | 通過 |
| 同上                    | 無法裁決之前加的實體也算用到           | —                                                                | `test_final_answer.py`、`test_final_answer_cases.py`                                                             | 通過 |
| 同上                    | 整個類型一項裡只有一筆關係不列入       | —                                                                | `test_final_answer.py`、`test_final_answer_cases.py`                                                             | 通過 |
| 同上                    | 關係全部不見也定稿                     | —                                                                | `test_final_answer.py`、`final-card.test.tsx`                                                                    | 通過 |
| 同上                    | 換了類型的實體算還在                   | —                                                                | `test_final_answer.py`                                                                                           | 通過 |
| 同上                    | 自訂的關係看給他選的實體               | —                                                                | `test_exception_item_parts.py`、`test_final_answer.py`                                                           | 通過 |
| 同上                    | 有一項排除時其餘收尾後仍會定稿         | API：(1)、(2)、(3)；畫面：(1)                                    | `test_exception_final_card.py`、`test_final_answer.py`、`final-card.test.tsx`                                    | 通過 |
| 同上                    | 定稿時恰存一份                         | —                                                                | `test_arbitration.py`、`test_exception_resolution.py`                                                            | 通過 |
| 同上                    | 收尾定稿時恰存一份                     | API：346 個單位都恰一份，和卡相同                                | `test_exception_resolution.py`                                                                                   | 通過 |
| 同上                    | 經仲裁的定稿卡有三段                   | —                                                                | `final-card.test.tsx`                                                                                            | 通過 |
| 同上                    | 不列入的關係各一列                     | —                                                                | `test_arbitration_final_card.py`、`final-card.test.tsx`                                                          | 通過 |
| 同上                    | 沒有標的那一側在定稿卡寫同一個字       | —                                                                | `final-card.test.tsx`                                                                                            | 通過 |
| 同上                    | 收尾的定稿卡寫出依據                   | API：依據逐個單位比；畫面                                        | `test_exception_final_card.py`、`test_final_answer.py`、`final-card.test.tsx`                                    | 通過 |
| review-arbitration      | 兩者皆非落入例外池                     | —                                                                | `test_arbitration_numbers.py`                                                                                    | 通過 |
| 同上                    | 裁定後等處置的單位只能看               | 畫面                                                             | `test_arbitration_read.py`、`ruled-card.test.tsx`                                                                | 通過 |
| 同上                    | 仲裁定案對所有人可見                   | —                                                                | `test_arbitration_read.py`                                                                                       | 通過 |
| 同上                    | 草稿不入仲裁視野                       | —                                                                | `test_arbitration_read.py`                                                                                       | 通過 |
| 同上                    | 收尾一部分之後少一項                   | 畫面：審核員、仲裁者、旁觀的審核員                               | `test_exception_final_card.py`、`ruled-card.test.tsx`                                                            | 通過 |
| 同上                    | 待審核與待仲裁分開列                   | 畫面：概覽的條件各自一列                                         | `test_arbitration_numbers.py`、`test_exception_numbers.py`、`test_round_completion.py`                           | 通過 |
| 同上                    | 結案被擋要逐項列原因                   | API；畫面：2 項、1 項，各自一列                                  | `test_arbitration_numbers.py`、`test_exception_numbers.py`、`test_task_cycle_closure.py`                         | 通過 |
| 同上                    | 不把三種單位相加                       | —                                                                | `test_exception_numbers.py`                                                                                      | 通過 |
| 同上                    | 結案五條都滿足才完成                   | API：排除之後標記完成成立；畫面：按鈕從停用變成可用              | `test_exception_numbers.py`、`test_review_round_end.py`、`test_task_cycle_closure.py`                            | 通過 |
| 同上                    | 收尾一次少一項                         | API：每一次處置都比                                              | `test_exception_numbers.py`                                                                                      | 通過 |
| 同上                    | 裁定重送不多寫                         | —                                                                | `test_arbitration_race.py`、`test_arbitration_replay.py`                                                         | 通過 |
| 同上                    | 別人先裁定就換成現在的樣子             | —                                                                | `test_arbitration_replay.py`、`annotation-arbitration.spec.ts`、`annotation-workspace-page.arbitration.test.tsx` | 通過 |
| 同上                    | 審核剛改過就不送出裁定                 | —                                                                | `test_arbitration_replay.py`、`annotation-arbitration.spec.ts`、`annotation-workspace-page.arbitration.test.tsx` | 通過 |
| 同上                    | 最後一個單位也說得出原因               | —                                                                | `test_arbitration_race.py`                                                                                       | 通過 |
| 同上                    | 裁定和別的動作真的同時發生             | —                                                                | `test_arbitration_race.py`                                                                                       | 通過 |
| 同上                    | 例外收尾之後重送裁定仍是第一次的結果   | API：回合還在、同時發生、回合結束之後，都是 `disputed`，沒有寫入 | `test_arbitration_replay.py`                                                                                     | 通過 |
| review-result           | 定稿卡的微型歷程                       | —                                                                | `final-card.test.tsx`                                                                                            | 通過 |
| 同上                    | 責任鏈展開                             | —                                                                | `final-card.test.tsx`                                                                                            | 通過 |
| 同上                    | 別的審核員看不到改過的值               | —                                                                | `test_arbitration_final_card.py`、`test_review_final_card.py`                                                    | 通過 |
| 同上                    | 責任鏈接上仲裁                         | —                                                                | `test_arbitration_final_card.py`、`test_conflict_chain.py`、`final-card.test.tsx`                                | 通過 |
| 同上                    | 責任鏈接上例外收尾                     | API、畫面：每一列最後一段，展開有姓名與時間                      | `test_exception_final_card.py`、`test_conflict_chain.py`、`final-card.test.tsx`                                  | 通過 |
| task-members            | 審核指派區塊恆為唯讀                   | —                                                                | `test_review_workload.py`、`task-members.spec.ts`、`review-assignment-panel.test.tsx`                            | 通過 |
| 同上                    | 仲裁者有標籤                           | —                                                                | `task-members.spec.ts`、`review-assignment-panel.test.tsx`                                                       | 通過 |
| 同上                    | 審核指派與成員清單一致                 | —                                                                | `task-members.spec.ts`                                                                                           | 通過 |
| 同上                    | 改了審核員名冊負荷即時反映             | —                                                                | `task-settings-sections.spec.ts`                                                                                 | 通過 |
| 同上                    | 爭議池與例外池兩列唯讀                 | 畫面：2、1、0 項，沒有連結                                       | `test_arbitration_numbers.py`、`test_exception_numbers.py`、`task-members.spec.ts`                               | 通過 |
| 同上                    | 沒有啟用中的審核員                     | —                                                                | `task-members.spec.ts`、`review-assignment-panel.test.tsx`、`review-settings-editor.test.tsx`                    | 通過 |
| 同上                    | 名冊變了之後負荷只在接工作的人身上     | —                                                                | `task-settings-sections.spec.ts`（CI；條文沒有變）                                                               | 通過 |

### 規格頁驗收標準覆蓋

規格頁有兩份，52 條都在下表，最後一列是重跑的。每一條的主責測試照 `tasks.md` 最後的對照表。

| 原規格頁 | 驗收標準                                    | 去處             | 本次驗到哪裡；主責的測試                                                                                                  |
| :------- | :------------------------------------------ | :--------------- | :------------------------------------------------------------------------------------------------------------------------ |
| 04-02    | S17 第 1 層（專案負責人）                   | 已驗證           | 畫面；`annotation-workspace-page.exception.test.tsx`                                                                      |
| 04-02    | S18 第 2 層回最終例外池                     | 部分驗證 → #1259 | 到任務詳情的標記進度分頁與最終例外池的位置，畫面；`annotation-workspace-page.exception.test.tsx`。看得到那一塊由 #1259 驗 |
| 04-02    | S251 採 B 不回填原答案                      | 已驗證           | 本單補 (2)，API；`test_exception_resolution.py`。(1) 由 #1350 驗過                                                        |
| 04-02    | S256 例外池是最後一道                       | 已驗證           | API；`test_exception_resolution.py`                                                                                       |
| 04-02    | S257 自訂答案只在正式標記                   | 已驗證           | 畫面、API；`custom-answer.test.tsx`                                                                                       |
| 04-02    | S258 自訂答案用原本的作答控件               | 已驗證           | 畫面；`custom-answer.test.tsx`                                                                                            |
| 04-02    | S259 自訂答案只寫入合法答案                 | 已驗證           | API；`test_exception_refusals.py`                                                                                         |
| 04-02    | S260 選取不寫入                             | 已驗證           | 畫面；`exception-card.test.tsx`                                                                                           |
| 04-02    | S261 確認才寫入                             | 已驗證           | 畫面、API；`annotation-workspace-page.exception-confirm.test.tsx`                                                         |
| 04-02    | S262 彙整區塊的兩種狀態                     | 已驗證           | 畫面；`exception-card.test.tsx`                                                                                           |
| 04-02    | S263 排除不顯示定案值                       | 已驗證           | 畫面；`exception-card.test.tsx`                                                                                           |
| 04-02    | S264 理由空白仍可確認                       | 已驗證           | 畫面、API；`exception-card.test.tsx`                                                                                      |
| 04-02    | S265 切換處置不清理由                       | 已驗證           | 畫面；`exception-card.test.tsx`                                                                                           |
| 04-02    | S266 例外畫面沒有自動儲存列                 | 已驗證           | 畫面；`annotation-workspace-page.exception.test.tsx`                                                                      |
| 04-02    | S267 例外畫面的計數單位                     | 已驗證           | 畫面；`annotation-workspace-page.exception.test.tsx`                                                                      |
| 04-02    | S268 仲裁理由就地可見                       | 部分驗證 → #1259 | 三個人的姓名與仲裁者的理由，畫面；`exception-card.test.tsx`。負責人裁定的兩種寫法由 #1259 驗                              |
| 04-02    | S269 全數收尾後定稿                         | 已驗證           | API；`test_exception_resolution.py`                                                                                       |
| 04-02    | S270 例外收尾完回到最終例外池               | 部分驗證 → #1259 | 回到那個位置，畫面；`annotation-workspace-page.exception-confirm.test.tsx`。看得到已清空由 #1259 驗                       |
| 04-02    | S271 處置例外時從側欄離開                   | 已驗證           | 畫面；`annotation-workspace-page.exception.test.tsx`                                                                      |
| 04-02    | S313 哪一個角色都看不出測試集               | 已驗證           | 本單補 (3) 專案負責人，(4) 同時是標記員也重看，API；`test_exception_items.py`。(1)、(2) 由 #1279、#1228 驗過              |
| 04-02    | S356 自訂答案取代已經定案的項目             | 部分驗證 → #1351 | 定案、票與收尾紀錄、存下的事件、定稿卡，API、畫面；`test_exception_resolution.py`。操作紀錄頁籤由 #1351 驗                |
| 04-02    | S357 另一個視窗先收尾時整批不寫入           | 已驗證           | API、畫面；`annotation-workspace-page.exception-confirm.test.tsx`                                                         |
| 04-02    | S358 自訂答案重送不會多寫一批               | 部分驗證 → #1351 | 第一次的結果、只有那三筆，API；`test_exception_replay.py`。操作紀錄頁籤由 #1351 驗                                        |
| 04-02    | S361 確認前看得到會一併收尾的項目           | 已驗證           | 畫面；`custom-answer.test.tsx`                                                                                            |
| 04-02    | S362 自訂答案一併收尾同一類型的項目         | 部分驗證 → #1351 | 一起離開、各一筆事件，API；`test_exception_resolution.py`。操作紀錄頁籤由 #1351 驗                                        |
| 04-02    | S370 已有一項排除時不提供自訂答案           | 已驗證           | 畫面；`custom-answer.test.tsx`                                                                                            |
| 04-02    | S371 直接送出自訂答案被拒絕                 | 已驗證           | API；`test_exception_refusals.py`                                                                                         |
| 04-02    | S372 有一項排除時其餘收尾後仍會定稿         | 已驗證           | 三種 API，(1) 畫面；`final-card.test.tsx`                                                                                 |
| 04-02    | S429 試標的處置理由說明誰會看到             | 已驗證           | 畫面；`exception-card.test.tsx`                                                                                           |
| 04-02    | S473 例外池採用答案也要合得起來             | 已驗證           | API、畫面；`annotation-workspace-page.exception-confirm.test.tsx`                                                         |
| 04-02    | S476 沒送出的選擇換單位還在                 | 已驗證           | 本單補 (2)，畫面；`annotation-workspace-page.exception-unsaved.test.tsx`                                                  |
| 04-02    | S477 關閉頁籤先問                           | 已驗證           | 本單補 (2)，畫面；`annotation-workspace-page.exception-unsaved.test.tsx`                                                  |
| 04-02    | S478 自訂答案從空白開始                     | 已驗證           | 三種，畫面；`custom-answer.test.tsx`                                                                                      |
| 04-02    | S479 自訂答案可以是無法判定                 | 已驗證           | API、畫面；`test_exception_resolution.py`                                                                                 |
| 04-02    | S480 理由最多 500 字                        | 已驗證           | 本單補 (2)，畫面、API；`exception-card.test.tsx`                                                                          |
| 04-02    | S483 沒有標的那一側寫不標這一項             | 已驗證           | 本單補 (3)、(4)，畫面；`exception-card.test.tsx`                                                                          |
| 04-02    | S485 一次處置每種輸出類型只存一份快照       | 部分驗證 → #1351 | 存下的那一半，API；`test_exception_resolution.py`。操作紀錄頁籤由 #1351 驗                                                |
| 04-02    | S486 開到已經處置過的例外項                 | 部分驗證 → #1259 | (1) 與 (2) 的去處、通知恰一次，畫面；`annotation-workspace-page.exception.test.tsx`。那一塊自己寫已清空由 #1259 驗        |
| 04-02    | S487 當事的專案負責人照樣能處置             | 部分驗證 → #1351 | 三種都成立、存下的角色，API；`test_exception_resolution.py`。操作紀錄頁籤由 #1351 驗                                      |
| 04-02    | S488 確認之後先開同一個單位的下一項         | 已驗證           | API、畫面；`annotation-workspace-page.exception-confirm.test.tsx`                                                         |
| 04-02    | S489 左側清單分得出是哪一項                 | 已驗證           | 畫面；`annotation-workspace-page.exception.test.tsx`                                                                      |
| 04-02    | S490 沒有定案的實體可以連時                 | 已驗證           | (1)、(2) 畫面，(3) 測試；`custom-answer.test.tsx`                                                                         |
| 04-02    | S491 自訂的關係會不列入時寫在那一筆         | 已驗證           | 畫面；`annotation-workspace-page.exception-confirm.test.tsx`                                                              |
| 04-02    | S492 自己沒送出的那幾項不能處置             | 已驗證           | API、畫面；`annotation-workspace-page.exception.test.tsx`                                                                 |
| 04-02    | S493 例外處置看得到兩組說明                 | 已驗證           | API、畫面；`annotation-workspace-page.exception.test.tsx`                                                                 |
| 04-02    | S494 手機用上一項與下一項換                 | 已驗證           | 畫面；`annotation-exception.spec.ts`                                                                                      |
| 04-02    | S495 題目文字只出現一次                     | 已驗證           | 畫面；`annotation-exception.spec.ts`                                                                                      |
| 03-03    | S188 爭議池與例外池兩列唯讀                 | 已驗證           | 本單補處置之後的數字，API、畫面；`test_exception_numbers.py`                                                              |
| 03-03    | S199 待審核與待仲裁分開列                   | 已驗證           | 同上；`test_exception_numbers.py`                                                                                         |
| 03-03    | S202 結案五條都滿足才完成                   | 已驗證           | 處置過的正式標記可以標記完成，API、畫面；`test_exception_numbers.py`                                                      |
| 03-03    | S205 結案被擋要逐項列原因                   | 已驗證           | API、畫面；`test_exception_numbers.py`                                                                                    |
| 03-03    | S253 不把三種單位相加                       | 部分驗證 → #1258 | 處置之後的個數只有一個來源，API；`test_exception_numbers.py`。標記進度的畫面由 #1258 驗                                   |
| 03-03    | S197 試標五條都滿足才自動轉（重跑，不計數） | 已驗證           | 例外處置完成的回合，API 3 次；`trial-to-official-exception.spec.ts`。提醒由 #740 驗，不由本單結清                         |

### 別張交來的驗收

| 來源  | 項目                                                                                | 結果                                                                                                                                                                    |
| :---- | :---------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1350 | 04-02-S251 的 (2)、S313 的 (3)；03-03-S202 與 S188、S199、S205、S253 處置之後的數字 | 完成；S253 的畫面 → #1258                                                                                                                                               |
| #1350 | 排除的項目仍算已解決，不擋試標完成或結案；只寫一筆歷程                              | 完成：試標與正式標記各以排除當最後一項                                                                                                                                  |
| #1350 | 收尾寫入歷程；經 `ClosingActionRunner`，跑同一組競態測試                            | 完成：`test_exception_round_end.py` 用 `assert_two_last_actions_complete_once`、`assert_review_counts_hold`，`test_exception_replay.py` 用 `assert_last_action_replays` |
| #1350 | 自訂答案用同一組作答控制項                                                          | 完成                                                                                                                                                                    |
| #1350 | `finish-round` 剩下例外那一半換成真的動作                                           | 完成：`trial-to-official-exception.spec.ts` 沒有寫進資料庫的步驟                                                                                                        |
| #1350 | 04-02-S476、S477、S480 的 (2)，S483 的 (3)、(4)                                     | 完成                                                                                                                                                                    |
| #1350 | 03-03-S197 例外處置完成的回合                                                       | 完成：API 3 次、操作測試一次                                                                                                                                            |
| #1229 | 03-03-S202 例外處置過的                                                             | 完成，可以結清                                                                                                                                                          |
| 留言  | 自訂答案改變答案時存不存快照                                                        | 完成：依規格 Q130，每種輸出類型只存最後一筆                                                                                                                             |

### Decision Table

| 動作     | 資料狀態                         | 身分                     | 輸入                           | 結果                                     | 驗證       |
| :------- | :------------------------------- | :----------------------- | :----------------------------- | :--------------------------------------- | :--------- |
| 確認處置 | 開著，同單位還有別項             | 啟用中的專案負責人       | 採用一邊、排除                 | 收尾一項，仍是爭議中，換到同單位的下一項 | API、畫面  |
| 確認處置 | 開著，單位最後一項               | 同上                     | 任何一種                       | 定稿，存一份最後的答案                   | API、畫面  |
| 確認處置 | 開著，正式標記                   | 同上                     | 合法的自訂答案、「無法判定」   | 整個輸出類型一起收尾，取代已定案的       | API、畫面  |
| 確認處置 | 開著                             | 同上                     | 不合法的自訂答案、`null`、空的 | `400`，指出是哪一筆，不寫入              | API        |
| 確認處置 | 試標；同類型有一項排除           | 同上                     | 自訂答案                       | `400`，不提供                            | API、畫面  |
| 確認處置 | 開著                             | 同上                     | 採用一邊而合不起來             | `400`；畫面不送出                        | API、畫面  |
| 確認處置 | 他讀到之後有變動                 | 同上                     | 完整                           | `409`，分得出是哪一種                    | API、畫面  |
| 確認處置 | 已收尾                           | 同一個人；另一位負責人   | 相同；不同                     | `200` 不寫入；`409`                      | API        |
| 確認處置 | 任何                             | 自己還欠標記             | 任何                           | `409`，先於那一項的任何事實              | API、畫面  |
| 確認處置 | 任何                             | 其他身分、停用、沒有登入 | 任何                           | `404`、`401`                             | API        |
| 再送裁定 | 例外收尾過                       | 原本的仲裁者；別人       | 相同；不同                     | `200`，第一次的結果；`409`               | API        |
| 標記完成 | 還有例外；都處置過，含排除       | 專案負責人               | —                              | 說出還有幾項；成立                       | API、畫面  |
| 打開網址 | 已收尾；一項都沒有；沒帶是哪一項 | 專案負責人               | —                              | 換到另一項；回任務詳情；開第一項         | 畫面       |
| 降版     | 有收尾；沒有收尾                 | 維運                     | —                              | 拒絕而不改；成立，資料逐筆相同           | 兩種資料庫 |

### 升版、降版與退回前一版

兩種資料庫都用 `main` 的後端走出來的正式標記任務（4 個單位等專案負責人、1 個爭議中）各走一遍：

1. **沒有收尾時**：從 `c4a7e19d5b83` 升到 `a3f6d08b27c1`、降回去、再升。每一張表的每一列都相同，降回去之後的結構和原本相同；SQLite 的完整性與外鍵檢查沒有問題
2. **新的結構配 `main` 的後端**：等處置的單位讀得到，照樣裁定得了
3. **有收尾時**：降版失敗，寫出「5 resolved exception(s) are stored …… nothing was changed」，資料與版本不變
4. **資料庫不動，後端退回 `main`**，和 `design.md` §Migration Plan 寫的相同：
   - 收完而定稿的單位仍是定稿卡，結果與依據是對的；流程說成仲裁那一條路，被排除的項沒有寫出來
   - 收一半的單位仍寫兩項等處置，成員管理的待處置數字多算
   - 裁定過的單位改不了，回 `409`，每一張表都沒有變；還有例外時標記完成仍被擋下
5. **再回到這一版**：數字與定稿卡都對，剩下的收得完，任務可以標記完成

### 畫面對照

對照的是維護者看過的[例外處置的畫面](https://claude.ai/artifact/TPoRveZ1TATyEY6sfeedKC)與原型（以 `design/` 為根目錄）。截圖沒有提交。

| 區塊                     | 來源                      | 視窗寬度             | 畫面狀態               | 預期                                                       | 實際                                                                | 結果                      |
| :----------------------- | :------------------------ | :------------------- | :--------------------- | :--------------------------------------------------------- | :------------------------------------------------------------------ | :------------------------ |
| 三欄                     | `#state-exception-pool`   | 1470                 | 開著一項               | 和審核員的工作區相同                                       | 左欄標題 x=256、中間 496 起寬 658、右欄 1155 起寬 315，兩種角色相同 | 相符                      |
| 左欄                     | 圖 V4、V9；原型           | 1470                 | 三項、自己還沒送出     | 一組一個表頭；寫出是哪一項；停用的下方寫原因               | 相同。自己還沒送出的不寫是哪一項，照 Q17 第 1 點                    | 相符；字色、字級 E1、E2   |
| 例外卡                   | 圖 V2、V4                 | 1470、1024、768      | 沒選、選了             | 一次一項；兩個人、兩邊、理由、四顆處置、理由欄、彙整、確認 | 順序相同；多一行審核員理由，照 Q17 第 5 點                          | 相符；字色 E1             |
| 還有幾項                 | 圖 V4                     | 1470、375            | 3 項、1 項             | 在說明下面、分隔線上面；剩一項時沒有                       | 相同                                                                | 相符                      |
| 四顆處置                 | 圖 V1、V4；原型           | 四種寬度             | 沒選、選中、排除       | 選中是綠色；排除是紅色，選中時多一圈框                     | 相同；每一顆都在卡片裡，字沒有被切                                  | 相符（高度 30px，已裁定） |
| 四顆處置                 | 圖 V10                    | 375                  | 沒選                   | 一行一顆                                                   | 四顆的左緣都是 49、寬 277，上緣各差 36                              | 相符                      |
| 自訂答案展開、收起       | `ui-design.md` §中間      | 1470、375            | 滑鼠、鍵盤             | 四顆處置留在原位，焦點不變                                 | 最多移動 0.12 px                                                    | 相符                      |
| 用到的實體變了           | 圖 V1                     | 1470                 | 按確認之後             | 紅色通知；那一列寫一起不列入；拉的與理由都在               | 相同。圖上多的那一行灰字照 Q9 不寫                                  | 相符                      |
| 全部會不列入             | 圖 V12；Q9                | 1470                 | 同上                   | 定稿值「（無）」，另寫最終答案會是空的                     | 相同                                                                | 相符                      |
| 已經有變動               | 圖 V8                     | 1470                 | 同上                   | 「確認處置」停用，旁邊是「重新載入」與那一句               | 相同                                                                | 相符；停用的樣子 E4       |
| 沒有實體可以連           | 圖 V7                     | 1470                 | 實體還沒處置、無法判定 | 兩句不同的說明，「無法判定」勾得了                         | 相同                                                                | 相符                      |
| 只有關係的任務           | 圖 V11                    | 1470、375            | 選自訂                 | 實體標在文字上，沒有實體清單，三元組是空的                 | 相同                                                                | 相符                      |
| 開到處置過的、都處置完   | 圖 V5、V6                 | 1470                 | 用網址開               | 藍色通知；回任務詳情，只說一次                             | 相同                                                                | 相符                      |
| 右欄                     | 圖 V3                     | 1470、375            | 有檔案                 | 兩組說明，只能看；手機在底部抽屜                           | 相同                                                                | 相符                      |
| 理由欄                   | 原型                      | 1470、390            | 空的                   | 佔滿那一項的寬                                             | 相同                                                                | 已核可例外 E3             |
| 合不起來                 | 原型 `exception_conflict` | 1470                 | 按確認之後             | 紅字在四顆處置下面                                         | 相同                                                                | 相符                      |
| 定稿卡                   | 原型 `finalized_excluded` | 1470、390            | 有一項排除             | 排除的在「最終結果」裡各自一列                             | 相同                                                                | 相符                      |
| 四種寬度、兩種主題與語言 | `ui-design.md` §響應式    | 375、768、1024、1470 | 五種狀態               | 沒有水平捲動，「確認處置」按得到                           | 80 種組合都是                                                       | 相符                      |

樣式比對（正式建置；`style-map.json` 的代號換成我自己造的任務，專案負責人與審核員各登入一次）：

```text
$ node scripts/compare-prototype-impl.mjs map-lead.json --frontend http://localhost:5360
TOTAL: 60 element(s), 0 difference(s), 0 data colour(s), 54 exception(s), 0 error(s)
exit 0
$ node scripts/compare-prototype-impl.mjs map-own.json --frontend http://localhost:5360
TOTAL: 8 element(s), 0 difference(s), 0 data colour(s), 0 exception(s), 0 error(s)
exit 0
```

例外全部是 `ui-design.md` 的 E1 到 E4，依據是 F6 取值通則與維護者 2026-12-22、2026-12-29 的裁定。

其他畫面狀態：讀取中是骨架，沒有「確認處置」；外框、清單、一項各自 `500` 時有「重試」，按了就恢復；標記員、審核員、仲裁者貼上網址是「找不到」，回應裡沒有理由。確認時斷線，選的與理由還在，再按一次是同一個結果。只用鍵盤在兩種瀏覽器都做得完。沒有主控台錯誤；瀏覽器的儲存空間與網址沒有權杖、答案與理由。

### 待維護者確認

無。V1 到 V13 維護者 2026-12-30 看過並同意。`clarification.md` 的 Q1 到 Q17 由主 session 依授權裁定，維護者可覆核。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                            | 結果 |
| :----------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | 八種輸出類型、單筆與項目對走同一條路；測試另有名稱是虛構的輸出類型，沒有改核心程式                                                                                                  | 通過 |
| 6 測試集答案不外露 | 標準答案、受保護欄位、切分都帶記號，再換一份不同的比對：八個人的回應、錯誤與 `DEBUG` 紀錄檔都沒有。標記員讀遍清單、工作區、每一筆與送出的錯誤，處置前後逐字相同；瀏覽器收到的也沒有 | 通過 |

### 已知限制

- **#1259 做好之前沒有入口**：任何頁面都沒有連到例外處置的連結，專案負責人只能從網址進來，所以兩張一起發版。任務詳情也還沒有「最終例外池」那一塊
- **別人一次處置掉很多項時**，「下一項」可能跳過前面的幾項；清單都還在，選得到（主 session 已接受）
- **退回前一版只用來止血**：見上面第 4 點
- **試標確認處置時拿著任務的鎖**：二十萬筆最久 2.00 秒（SQLite），同一個任務的其他送出要排隊

### DoD

| 項目                | 指令與結果（`5c6563b18`）                                                                                                                                                                                                                  | 結果 |
| :------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 後端，SQLite        | 本單相關的 27 個整合測試檔、`tests/unit/task` 與三個單元測試檔，`pytest -n 2`：5,811 通過、2 略過，結束碼 0                                                                                                                                | 通過 |
| 後端，PostgreSQL 17 | 同樣的整合測試檔：303 通過、0 略過，結束碼 0                                                                                                                                                                                               | 通過 |
| 靜態檢查            | `ruff check`、`ruff format --check`、`mypy --strict`（666 檔）、`lint-imports`（16 條）、`pytest -m lint tests/lint`（668 通過）、`test_size_limits.py`（28 通過）                                                                         | 通過 |
| 前端                | `vitest run --maxWorkers=2`，本單相關的 79 個檔：1,590 通過；`lint`、`typecheck`、元件重用都通過；正式建置成功                                                                                                                             | 通過 |
| 操作測試            | `annotation-exception.spec.ts`、`trial-to-official-exception.spec.ts`：18 段都通過，結束碼 0；`test:static` 66 通過                                                                                                                        | 通過 |
| 完整的測試          | [CI 52787482120](https://github.com/label-suite/label-suite/actions/runs/52787482120)：後端兩種資料庫、Redis、涵蓋率、前端、契約、`compose`、`scenario-coverage`、操作測試六段與矩陣都通過。只有 `hooks (macos-latest)` 沒有排到主機而取消 | 通過 |
| migration           | 兩種資料庫都真的升、降、再升，見上                                                                                                                                                                                                         | 通過 |
| 契約                | `pnpm api:sync` 結束碼 0，沒有差異；端點 103 個                                                                                                                                                                                            | 通過 |
| 腳本                | `pnpm test:scripts`：1,476 通過                                                                                                                                                                                                            | 通過 |
| 文件與規劃          | `check:specs`、`check:er`、`openspec validate final-exceptions --strict` 都通過；沒有改 `docs/specs/`、原型與 token。文件站建置由 CI 的 `docs-site` 通過                                                                                   | 通過 |
| MODIFIED 條文       | 六份、11 條和主規格逐條比過：只有本單改的字，沒有漏掉的 Scenario；ADDED 的名稱沒有和主規格重複                                                                                                                                             | 通過 |
| 和其他單的重疊      | 分支已含最新的 `origin/main`（`e2f1d8032`）。#1350 已合併；#1258、#1259 還沒開始，沒有要對齊的程式                                                                                                                                         | 通過 |
| 授權文件            | `endpoint-authorization.mdx` 和實際放行的角色、遮蔽相同                                                                                                                                                                                    | 通過 |
| 發版說明            | `CHANGELOG.md` 有例外處置一條、升版要先停後端、有收尾之後不能降版、等 #1259                                                                                                                                                                | 通過 |

### 人工驗收步驟（留作紀錄）

用專案的 QA 環境（SQLite，不設 `DATABASE_URL`），流程見 `docs/development/workflow/qa-team.mdx`。以下的步驟依我看過的畫面寫成，QA 環境本次沒有跑過。

1. **啟動**：先後執行 `pnpm run qa reset`（會清空舊的 QA 資料）、`run accounts`、`run task`、`run members`、`run trial`、`run annotate`，前面都加 `pnpm run qa`，再 `pnpm run qa start`。前端與後端的網址由 `pnpm run qa status` 看，前端預設 `http://127.0.0.1:5373`
2. **登入**：用 Chromium。專案負責人、審核員、仲裁者與標記員的帳號、密碼在 `.qa/accounts.json`。每人各用一個瀏覽器設定檔
3. **造出例外**：審核員把前三個單位的答案改掉，按「修正」並送出審核；仲裁者把三個單位的每一項都選「兩者皆非」，理由寫「兩邊都不對」，送出仲裁
4. **進到例外處置**：專案負責人打開任務詳情，抄下網址的 `task_id`，再打開 `/annotation/annotation-workspace?task_id=〈task_id〉&role=project_leader&run_type=dry_run`
   - 頁籤是「例外處置」；左欄標題「最終例外池」，中間「待處置例外 {n} 項」，數字和「成員管理」最下面的「最終例外池 {n} 項待處置」相同
   - 卡上有「標記員：… · 審核員：…」與「仲裁者：… · 兩者皆非理由：兩邊都不對」，都是姓名，沒有 Email
   - 試標只有三顆處置，沒有「自訂答案」；理由欄下面寫「這一回合結束後，標記員看得到你的姓名和這段理由。…」
5. **處置**
   - 還沒選時「確認處置」是停用的，寫「尚未選擇最終處置」
   - 選「採用標記員答案」：變成綠色，寫「已選擇：採用標記員答案，定稿值：…」；換成「排除於資料集」：沒有定稿值，理由還在
   - 按「確認處置」：「已完成處置」，換到下一項，左欄少一項。同一個單位還有的先開
   - 審核員打開那個單位：「審核已定稿」，定稿依據是「例外池採用標記員答案」，或結果寫「排除於資料集」；沒有處置的理由
6. **自訂答案**：要有正式標記。把試標走完並「開始正式標記」，同樣造出例外，網址的 `run_type` 換成 `official_run`
   - 選「自訂答案」：展開和標記員畫面上相同的控制項，是空的；彙整寫會取代整份答案、會一併收尾哪幾項
7. **刻意試的失敗路徑**
   - 用標記員、審核員或仲裁者打開同一個網址：「找不到」
   - 開兩個分頁在同一項，先在一個分頁確認，再到另一個按「確認處置」：「這個審核單位的處置在你開啟之後有變動，這次沒有存入。…」，旁邊有「重新載入」
   - 再打開剛才處置過的網址：「這一項已經處置過了，換到另一項。」
   - 選了一種處置就關閉頁籤：「放棄還沒存下來的審核內容？」，列出那一項
   - 以標記員登入看那一筆：只說不能再改，沒有例外、排除或任何人的姓名
   - 視窗縮到手機寬，換英文與深色：沒有左欄，用「上一項」「下一項」，四顆處置一行一顆，頁面不左右捲
8. **做完最後一項**：回到任務詳情的「標記進度」。所有單位都定稿時，試標自己變成「等待 IAA 確認」；正式標記的「標記完成」可以按
9. **收尾**：`pnpm run qa stop`；資料留在 `.qa/`，不要了就 `pnpm run qa reset`

關係跟著實體離開、兩位負責人同時處置，QA 的任務不一定做得出來，看操作測試 `annotation-exception.spec.ts`。

### 規格實作進度

`ops` 歸檔時更新兩份模組索引，都仍是「部分交付」：

- `docs/specs/04-annotation/index.mdx`：04-02 的最終例外池完成；S251、S313、S476、S477、S480、S483 結清。剩 S18、S268、S270、S486 的一半在 #1259，S356、S358、S362、S485、S487 的操作紀錄在 #1351
- `docs/specs/03-task-management/index.mdx`：03-03 的 S188、S199、S202、S205 結清；S253 的標記進度在 #1258，S197 的提醒在 #740

`scenario-ledger.json`：10 條已改成 `partial` 並指到接手的單；S372、S493 兩層都有測試，已寫主責。其餘指到 #1517 的 42 條由 `ops` 結清。

### 缺陷

無。

### 觀察

- 任務讀不到或沒有權限時，頁籤與麵包屑寫的是任務的識別碼，因為沒有名稱可寫。內容區照規格只寫「找不到」
- 1024 寬的英文，中間的「20 exceptions awaiting disposition」折成三行，沒有蓋住東西
- `check:scenarios` 說本單的編號「ledger 可能過期」，是因為 #1517 還開著，歸檔結清就會消失

### 待處理

- #1259 的本文還沒有列 04-02-S18、S268、S270、S486 剩下的一半，#1351 的本文還沒有列 S356、S358、S362、S485、S487。內容都在它們的範圍裡；請主 session 歸檔時照 `ops` 的規則寫進移交清單
