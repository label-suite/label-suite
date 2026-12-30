## 驗收：annotation-arbitration

結論：**通過**（待維護者確認 0 筆）。下一次 CI 全綠之後可以歸檔、合併

沒有找到產品的缺陷。仲裁者逐項裁得完，沒有資格的人裁不進去，標記員看不出單位有沒有爭議或裁定。44 條驗收標準裡，31 條整條驗完（含 S402），13 條驗了仲裁那一半。覆蓋表另有一列 03-03-S253，只驗個數的來源，所以表上是 45 列。

驗收找到三處不穩的測試，都不在產品，都已修正，見[缺陷](#缺陷)。`c8a4fcbed` 的 CI 只有操作測試第 1 段因為其中一處（04-02-S86）是紅的，要等下一次 CI 證明。

驗收日期 2026-12-30。產品程式的版本是 `c8a4fcbed`，之後的提交只改測試、文件與 `scenario-ledger.json`。

### 怎麼驗的

- **API**：真的登入、真的 HTTP，同一批腳本對 SQLite 與 PostgreSQL 17 各跑一次，SQLite 1,275 項、PostgreSQL 1,273 項，全部相符。建立任務、成員、發布、作答、送出審核、裁定、改判、完成任務都走正式的端點
- **畫面**：正式建置的前端，後端是 SQLite，中文與英文。Chromium 22 組、WebKit 18 組（其中 4 組只在 Chromium 做），全部相符。讀取失敗、延遲與斷線由瀏覽器攔截
- **直接改資料庫的**：單位歸哪一位、名冊的兩處（把一個人拿掉、把重新加入的人勾成仲裁者，因為發布之後畫面改不了名冊）、另一份資料庫的標準答案與切分。沒有任何審核或裁定是寫進資料庫的
- **測試**：標「測試」的是專案的測試，本次重跑過；標「CI」的沒有重跑，採用 `c8a4fcbed` 的 CI
- 200,000 筆的時間沒有在本機重量，採用 GitHub 主機的數字，見 `system-design.md` §花多少。腳本逐項比對上限，超過就失敗

### 誰讀得到、誰裁得了

兩種資料庫、兩種語言都相同。拒絕的 `data` 都是 `null`，沒有姓名、理由或答案；全部拒絕之後，每一張資料表都沒有變。

| 誰                                                                           | 讀爭議中的單位                                 | 送出裁定                                              |
| :--------------------------------------------------------------------------- | :--------------------------------------------- | :---------------------------------------------------- |
| 沒有登入                                                                     | —                                              | `401 AUTH_REQUIRED`                                   |
| 標記員、只當專案負責人的人、系統管理員、外人、別的任務的仲裁者               | `404`                                          | `404`，和「任務不存在」逐字相同（追蹤編號與時間除外） |
| 仲裁者，和這個單位無關                                                       | 仲裁版面，兩邊的值與審核員的理由               | `200`                                                 |
| 仲裁者，標記過這個單位                                                       | 「你標記過這個單位，不能仲裁。」，沒有兩邊的值 | `409 ARBITRATION_NOT_ALLOWED`                         |
| 仲裁者，審過這個單位；審過之後被移除又重新加入的也一樣                       | 自己送出的審核                                 | 同上                                                  |
| 仲裁者，自己也要標這一筆而還沒送出                                           | `409`；爭議中、待審、已定稿逐字相同            | `409 REVIEW_OWN_ITEM_PENDING`；送出自己的之後就裁得了 |
| 沒有勾仲裁的審核員、審這個單位的人、離冊的人                                 | 能看，沒有兩邊的值（審的人看得到自己送出的）   | `409 ARBITRATION_NOT_ALLOWED`                         |
| 仲裁者對待審、已定稿的單位                                                   | —                                              | `409 ARBITRATION_REVIEW_CHANGED`                      |
| 不存在的單位、還沒有人送出的名額、別的階段；路徑寫標記員、負責人或亂寫的角色 | —                                              | `404`                                                 |
| 沒有 CSRF；本文超過 5 MiB                                                    | —                                              | `403`；`413`（外人仍是 `404`）                        |
| 少一項、多一項、同一項兩次、不認得的鍵、501 字等 13 種                       | —                                              | `422`，回應與紀錄檔沒有送來的字                       |
| 有一項沒有選                                                                 | —                                              | `400 ARBITRATION_INVALID`，恰指出那一項               |

放行的角色與遮蔽的欄位和 `endpoint-authorization.mdx` 那兩列相同。

### 別人看得出什麼

同一個資料庫複製成兩份，只在其中一份由仲裁者裁定兩個單位（一個有兩者皆非、一個定稿），再以同樣的登入狀態讀兩邊：

| 誰                       | 結果                                                                                                                                                     |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 兩位標記員，試標還沒結束 | 248 個回應（任務卡、清單、工作區、每一筆、兩種語言）本文與標頭逐字相同；任務卡的順序不變；再送出與存草稿被擋的回應也相同。沒有審核員、仲裁者的姓名與理由 |
| 沒有參與的審核員         | 只有他用網址打開那個單位時不同：逐項的結果。清單、左欄與數字都相同，沒有理由，沒有沒被採用的值                                                           |
| 自己還欠標記的仲裁者     | 打開單位逐字相同；清單與左欄看得到狀態，這是規格 04-01 §自己還沒送出標記的那幾筆 第 91 條准許的                                                          |
| 專案負責人               | 只有任務概覽與成員管理的數字不同，沒有答案與理由                                                                                                         |

另一份資料庫把每一筆的標準答案、受保護欄位換成別的內容、切分全部對調，再做同樣的事：讀單位、104 次送出與拒絕、裁定後的卡，兩邊逐字相同。兩個後端的 `DEBUG` 紀錄檔都找不到標準答案、答案、理由或鍵。

### 同時發生與重送

兩條真的連線同時送出，兩種資料庫：

| 情況                                                          | 結果                                                                      |
| :------------------------------------------------------------ | :------------------------------------------------------------------------ |
| 兩位仲裁者裁同一個單位，5 次                                  | 恰一個成立，另一個是「已經有人裁定」；票只有一份                          |
| 裁定與審核員改判，5 次                                        | 恰一個成立；沒有票指向舊的審核；重新讀過之後裁得了                        |
| 最後兩個單位各由一位仲裁者裁定，3 次                          | 都成立，回合恰結束一次，IAA 算一次                                        |
| 只剩最後一個單位：兩位仲裁者、改判與仲裁、仲裁與改判，各 3 次 | 後到的都得到自己的原因，沒有 `ARBITRATION_CONFLICT`                       |
| 同樣的內容再送一次                                            | `200`，沒有寫入。換了時間或項目的順序也一樣；回合結束、任務完成之後也一樣 |
| 換了選擇或理由再送；別的仲裁者送同樣的內容                    | `409 ARBITRATION_ALREADY_RULED`                                           |
| 裁定之後審核員改判                                            | `409`，沒有寫入                                                           |

16 則同時發生的測試本次在兩種資料庫各再跑過，通過；看過斷言，每一則都比對票、最後的答案、修訂與歷程的筆數。連跑 10 次是實作者跑的，我沒有重跑。

### 從爭議到最後的答案

我照規格條文另外寫了一份算法，兩種資料庫各用 122 個爭議中的單位比對：八種輸出類型（單選、多選、單維度、多維度、序列、實體、關係、自由文字），審核員隨機通過、修正、無法裁決，仲裁者隨機選。

- 489 個爭議項，每一種類型的項數、兩邊的值與審核員的理由都和算法相同，也等於送出審核時存的個數
- 99 個單位定稿，最後的答案逐項相同；定稿卡和存著的相同。全部採 A 時就是標記員的答案
- 15 筆關係因為用到的實體不在而一起離開，和算法相同；實體是「無法判定」時關係也是
- 合不起來的（重疊、標籤太多）都擋下，沒有寫入，之後改選送得出去
- 12 個單位有兩者皆非：仍是爭議中，沒有最後的答案，專案負責人的「最終例外池」恰好多那幾項
- 每裁定一次都比對任務詳情的「爭議池」與「最終例外池」，全部相符；概覽的條件各自一列

任務不讓標記員選「無法判定」，採「無法裁決」照樣成立。

### Scenario 結果

「我自己確認的」是上面的腳本與瀏覽器；沒有寫的是只有測試。

| 能力                    | Scenario                           | 我自己確認的                                                                                                 | 測試                                                                                   | 結果                             |
| :---------------------- | :--------------------------------- | :----------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------- | :------------------------------- |
| annotation-history      | 採用與兩者皆非混在一起             | API：採審核員在前、兩者皆非在後，只有第一筆有起算時間與 31,000 毫秒                                          | `test_arbitration.py`                                                                  | 通過                             |
| 同上                    | 真的資料重跑誰看得到什麼           | —                                                                                                            | `test_history_reader_arbitration.py`                                                   | 通過                             |
| 同上                    | 改過答案卻沒有快照時拒絕           | —                                                                                                            | `test_history_write_checks.py`                                                         | 通過                             |
| 同上                    | 答案沒有改過的通過可以沒有快照     | —                                                                                                            | `test_history_write_checks.py`                                                         | 通過                             |
| 同上                    | 草稿與排除不得帶快照               | —                                                                                                            | `test_history_write_checks.py`                                                         | 通過                             |
| 同上                    | 一次裁定每種輸出類型只存一份快照   | API：一項採 B、一項兩者皆非，恰好採 B 那一筆有快照                                                           | `test_history_write_checks.py`、`test_arbitration.py`                                  | 通過                             |
| 同上                    | 一次裁定很多項只存一份             | —                                                                                                            | `test_arbitration.py`                                                                  | 通過                             |
| annotation-workspace    | 四個快捷鍵真的有效                 | —                                                                                                            | `annotation-workspace-page.submission.test.tsx`、`use-sample-shortcuts.test.tsx`（CI） | 通過                             |
| 同上                    | 首筆的方向鍵無作用                 | —                                                                                                            | `use-sample-shortcuts.test.tsx`（CI）                                                  | 通過                             |
| 同上                    | 輸入框裡照常生效                   | —                                                                                                            | `annotation-workspace-page.submission.test.tsx`（CI）                                  | 通過                             |
| 同上                    | 停用時快捷鍵沒有作用               | —                                                                                                            | annotation-workspace-page*.test.tsx（標記員的那一組，本單沒有改斷言）（CI）            | 通過                             |
| 同上                    | 快捷鍵不能繞過定稿鎖               | —                                                                                                            | `annotation-workspace-page.locked.test.tsx`（CI）                                      | 通過                             |
| 同上                    | 仲裁版面的送出鍵                   | 畫面：理由欄裡按送出鍵成立；裁定過的單位按了沒有請求；`A`、`B` 沒有作用                                      | `annotation-workspace-page.arbitration.test.tsx`                                       | 通過                             |
| backend-code-boundaries | 工作區的三種越界都被擋下           | —                                                                                                            | `test_annotation_list_readers.py`                                                      | 通過                             |
| 同上                    | 讀自己的作答只有一處               | —                                                                                                            | `test_annotation_list_readers.py`                                                      | 通過                             |
| 同上                    | 審核讀受審的答案只有一處           | —                                                                                                            | `test_review_readers.py`                                                               | 通過                             |
| 同上                    | 標記員的讀取只問得到兩個是非       | —                                                                                                            | `test_annotation_list_readers.py`                                                      | 通過                             |
| 同上                    | 讀送出過的審核內容只有兩處         | —                                                                                                            | `test_review_readers.py`、`test_annotation_list_readers.py`                            | 通過                             |
| 同上                    | 讀票與最後的答案只有列出的地方     | —                                                                                                            | `test_review_readers.py`                                                               | 通過                             |
| database-migration      | 升到最新後擋得住第二張票           | —                                                                                                            | `test_arbitration_migration.py`、`test_ruling_append_only.py`                          | 通過                             |
| 同上                    | 兩欄要一起有值                     | —                                                                                                            | `test_arbitration_migration.py`                                                        | 通過                             |
| 同上                    | 有票時拒絕降版                     | 兩種資料庫：沒有票時降版再升版，全部資料列逐筆相同；有票時降版失敗並說明，資料與版本不變                     | `test_arbitration_migration.py`                                                        | 通過                             |
| 同上                    | 前一版的程式改不了已裁定的審核     | 真的跑前一版的後端：改判得到 `500`，每一張表都沒有變；沒有裁定的照常成立                                     | `test_arbitration_migration.py`                                                        | 通過                             |
| e2e-testing             | e2e 自起的後端不開替身             | —                                                                                                            | `e2e-static-checks.test.mjs`                                                           | 通過                             |
| 同上                    | 執行時的環境不影響 e2e 的替身設定  | —                                                                                                            | `e2e-static-checks.test.mjs`                                                           | 通過                             |
| 同上                    | 從試標走到正式標記看得到真的數值   | —                                                                                                            | `trial-to-official.spec.ts`                                                            | 通過                             |
| 同上                    | 對準容器入口時不帶替身設定         | —                                                                                                            | `e2e-static-checks.test.mjs`                                                           | 通過                             |
| final-answer            | 每一種形狀都組得出來               | API：兩批任務、八種輸出類型、489 個爭議項，最後的答案和照規格另寫的算法逐項相同                              | `test_final_answer.py`                                                                 | 通過                             |
| 同上                    | 虛構的輸出類型不必改程式           | —                                                                                                            | `test_final_answer.py`、`test_arbitration_new_output_type.py`                          | 通過                             |
| 同上                    | 指得出是哪幾項                     | API：不成立的組合都是 `400`，只有第幾項與 `overlap`、`too_many`，沒有寫入                                    | `test_final_answer.py`                                                                 | 通過                             |
| 同上                    | 配對任務跨段的三元組爭議項不合併   | —                                                                                                            | `test_final_answer.py`                                                                 | 通過                             |
| 同上                    | 關係跟著實體不列入                 | 畫面與 API：(1)、(2) 都定稿；API 另有 15 筆關係離開，和另寫的算法相同                                        | `test_final_answer.py`、`test_arbitration.py`                                          | 通過                             |
| 同上                    | 無法裁決之前加的實體也算用到       | —                                                                                                            | `test_final_answer_cases.py`、`test_final_answer.py`                                   | 通過                             |
| 同上                    | 整個類型一項裡只有一筆關係不列入   | —                                                                                                            | `test_final_answer_cases.py`、`test_final_answer.py`                                   | 通過                             |
| 同上                    | 關係全部不見也定稿                 | —                                                                                                            | `test_final_answer.py`、`final-card.test.tsx`                                          | 通過                             |
| 同上                    | 換了類型的實體算還在               | —                                                                                                            | `test_final_answer.py`                                                                 | 通過                             |
| 同上                    | 選了就看得到會不列入的關係         | 畫面：兩種語言的字相同；改回採 A 與改選兩者皆非之後都沒有                                                    | `arbitration-card.test.tsx`                                                            | 通過                             |
| 同上                    | 實體整個類型選兩者皆非時不列出關係 | —                                                                                                            | `final-answer.test.ts`                                                                 | 通過                             |
| 同上                    | 兩邊跑同一份最後答案的案例         | —                                                                                                            | `test_final_answer_cases.py`、`final-answer.test.ts`                                   | 通過                             |
| 同上                    | 預覽用真的回應算也相同             | 畫面：真的後端，按下之前說的那一筆就是定稿卡寫的那一筆                                                       | `test_final_answer_cases.py`、`test_arbitration_read.py`                               | 通過                             |
| 同上                    | 定稿時恰存一份                     | API：定稿的 99 個單位都恰一份，和卡相同；全部通過的沒有                                                      | `test_arbitration.py`                                                                  | 通過                             |
| 同上                    | 經仲裁的定稿卡有三段               | 畫面：三段依序都在，依據兩種語言相同                                                                         | `final-card.test.tsx`                                                                  | 通過                             |
| 同上                    | 不列入的關係各一列                 | 畫面：兩種語言各一列；(2) 只有一列                                                                           | `test_arbitration_final_card.py`、`final-card.test.tsx`                                | 通過                             |
| 同上                    | 沒有標的那一側在定稿卡寫同一個字   | —                                                                                                            | `final-card.test.tsx`                                                                  | 通過                             |
| review-arbitration      | 每一種人裁一次                     | API：13 種人、兩種語言；審過而重新加入的也是 `ARBITRATION_NOT_ALLOWED`；每一張表都沒有變                     | `test_arbitration_access.py`                                                           | 通過                             |
| 同上                    | 自己還沒送出標記的仲裁者什麼都沒有 | API：爭議中、待審、已定稿三種讀到的逐字相同；送出自己的之後裁得了                                            | `test_arbitration_access.py`                                                           | 通過                             |
| 同上                    | 待啟用的鍵按認不得的鍵拒絕         | API：以負責人、標記員與亂寫的角色送出都是 `404`，審核員那一格成立                                            | `test_arbitration_access.py`                                                           | 通過                             |
| 同上                    | 每一處說的資格都相同               | API：四個人的清單、左欄與開啟逐個單位比對，「仲裁」恰好是開得到仲裁版面的                                    | `test_arbitration_rules.py`                                                            | 通過                             |
| 同上                    | 拒絕不必等別人裁定                 | —                                                                                                            | `test_arbitration_race.py`                                                             | 通過                             |
| 同上                    | 一致的單位沒有爭議項               | API                                                                                                          | `test_dispute_items.py`                                                                | 通過                             |
| 同上                    | 爭議項不存起來                     | API：改判之後讀到的是新的值，沒有寫入                                                                        | `test_arbitration_read.py`                                                             | 通過                             |
| 同上                    | 一致的審核員不進 B                 | API：每種類型的項數和另寫的算法相同                                                                          | `test_dispute_items.py`                                                                | 通過                             |
| 同上                    | 實體改型別拆兩項                   | API：同上，包含改類型的                                                                                      | `test_dispute_items.py`                                                                | 通過                             |
| 同上                    | 配對任務跨段的爭議項不合併         | —                                                                                                            | `test_dispute_items.py`                                                                | 通過                             |
| 同上                    | 配對任務跨段的序列爭議項不合併     | —                                                                                                            | `test_dispute_items.py`                                                                | 通過                             |
| 同上                    | 無法裁決時整個輸出類型一個爭議項   | API、畫面：恰一項，B 是「無法裁決」；他改過的實體不在回應裡                                                  | `test_dispute_items.py`                                                                | 通過                             |
| 同上                    | 仲裁版面沒有修正控件               | 畫面：和看過的圖相同                                                                                         | `arbitration-card.test.tsx`                                                            | 通過                             |
| 同上                    | B 依來源動態呈現                   | API、畫面：四種寫法兩種語言                                                                                  | `arbitration-card.test.tsx`                                                            | 通過                             |
| 同上                    | 試標的裁定理由說明誰會看到         | 畫面：試標恰一次，正式標記沒有                                                                               | `arbitration-card.test.tsx`                                                            | 通過                             |
| 同上                    | 裁定與處置理由最多 500 字          | 畫面：貼 520 字只留 500 並寫出上限；API：501 字 `422`，500 字成立                                            | `test_arbitration_schemas.py`、`arbitration-card.test.tsx`                             | 通過（處置理由 → #1517）         |
| 同上                    | 沒有標的那一側寫不標這一項         | 畫面：兩種語言                                                                                               | `ruled-card.test.tsx`                                                                  | 通過                             |
| 同上                    | 未全數裁定不得送出                 | 畫面：焦點到那一項，沒有請求；API：`400`，恰指出那一項                                                       | `test_arbitration.py`、`annotation-workspace-page.arbitration.test.tsx`                | 通過                             |
| 同上                    | 合起來不成立就擋下仲裁             | 畫面：重疊與標籤太多，兩種語言，選的還在，沒有寫入                                                           | `annotation-workspace-page.arbitration.test.tsx`、`test_arbitration.py`                | 通過                             |
| 同上                    | 有兩者皆非時只查選了的             | 畫面：改選兩者皆非之後送得出去                                                                               | `test_final_answer.py`、`test_arbitration.py`                                          | 通過                             |
| 同上                    | 項目對不上時不寫入                 | API：13 種寫法都是 `422`，回應與 DEBUG 紀錄檔沒有送來的字                                                    | `test_arbitration.py`                                                                  | 通過                             |
| 同上                    | 採 B 不回填原答案                  | API：任務不允許「無法判定」，採「無法裁決」之後是「無法判定」                                                | `test_arbitration.py`                                                                  | 通過                             |
| 同上                    | 採 A 也能附理由                    | API                                                                                                          | `test_arbitration.py`                                                                  | 通過                             |
| 同上                    | 兩者皆非記成仲裁定案               | API：仍是爭議中，沒有最後的答案，票是兩者皆非                                                                | `test_arbitration.py`                                                                  | 通過                             |
| 同上                    | 裁定途中失敗時什麼都不留           | —                                                                                                            | `test_arbitration.py`                                                                  | 通過                             |
| 同上                    | 最後一個爭議讓回合結束             | API：真的同時送出 3 次，兩個都成立，回合恰結束一次；兩者皆非時仍是試標中                                     | `test_arbitration_round_end.py`                                                        | 通過                             |
| 同上                    | 裁定重送不多寫                     | API：換時間、換順序都是 `200` 而沒有寫入；換理由是 `ARBITRATION_ALREADY_RULED`；回合結束與任務完成之後也相同 | `test_arbitration_replay.py`、`test_arbitration_race.py`                               | 通過                             |
| 同上                    | 別人先裁定就換成現在的樣子         | 畫面：(1)、(2) 兩種語言、兩種瀏覽器                                                                          | `test_arbitration_replay.py`、`annotation-workspace-page.arbitration.test.tsx`         | 通過                             |
| 同上                    | 審核剛改過就不送出裁定             | 畫面：(1) 選的與理由還在，(2) 換成定稿卡；重新載入後從頭選                                                   | `test_arbitration_replay.py`、`annotation-workspace-page.arbitration.test.tsx`         | 通過                             |
| 同上                    | 最後一個單位也說得出原因           | API：三組各 3 次真的同時送出，後到的都是自己的原因，沒有一般的衝突                                           | `test_arbitration_race.py`                                                             | 通過                             |
| 同上                    | 裁定和別的動作真的同時發生         | API：兩位仲裁者、仲裁與改判各 5 次，恰一個成立，沒有指向舊審核的票                                           | `test_arbitration_race.py`                                                             | 通過                             |
| 同上                    | 兩者皆非落入例外池                 | API：仍是爭議中，例外池多一項                                                                                | `test_arbitration_numbers.py`                                                          | 通過                             |
| 同上                    | 裁定後等處置的單位只能看           | 畫面：五種人、兩種語言，沒有選項與理由欄                                                                     | `test_arbitration_read.py`、`ruled-card.test.tsx`                                      | 通過                             |
| 同上                    | 仲裁定案對所有人可見               | API：沒有參與的審核員讀得到逐項結果；沒被採用的值與理由不在回應                                              | `test_arbitration_read.py`                                                             | 通過                             |
| 同上                    | 草稿不入仲裁視野                   | —                                                                                                            | `test_arbitration_read.py`                                                             | 通過                             |
| 同上                    | 裁定過就前進到別的單位             | 畫面：(1)、(2)                                                                                               | `annotation-workspace-page.arbitration.test.tsx`                                       | 通過                             |
| 同上                    | 裁定讓單位定稿就停下               | 畫面：焦點在標題                                                                                             | `annotation-workspace-page.arbitration.test.tsx`                                       | 通過                             |
| 同上                    | 裁定沒有收到回應                   | 畫面：平台已存而回應中斷，再按一次是同一個結果                                                               | `annotation-workspace-page.arbitration.test.tsx`                                       | 通過                             |
| 同上                    | 沒送出的選擇換單位還在             | 畫面：沒有詢問，沒有請求                                                                                     | `annotation-workspace-page.review-unsaved.test.tsx`                                    | 通過                             |
| 同上                    | 看過新的審核之後從頭選             | 畫面                                                                                                         | `unsaved-rulings.test.ts`、`annotation-workspace-page.review-unsaved.test.tsx`         | 通過                             |
| 同上                    | 待審核與待仲裁分開列               | API：任務概覽的三個條件各自一列                                                                              | `test_arbitration_numbers.py`、`test_round_completion.py`                              | 通過                             |
| 同上                    | 結案被擋要逐項列原因               | API：`disputes_open` 與 `exceptions_open` 各一筆；全部採 A 或 B 的任務完成得了                               | `test_arbitration_numbers.py`、`test_task_cycle_closure.py`                            | 通過                             |
| 同上                    | 不把三種單位相加                   | API：爭議池的項數每裁定一次都對得上。標記進度的畫面還沒有，見覆蓋表 S253                                     | `test_arbitration_numbers.py`                                                          | 通過（個數的來源；畫面 → #1258） |
| 同上                    | 標記員在試標看不出裁定             | 兩份相同的資料庫只在一份裁定：兩位標記員 248 個回應逐字相同，任務卡的順序不變                                | `test_arbitration_isolation.py`                                                        | 通過                             |
| 同上                    | 記號找不到                         | API、紀錄檔：DEBUG 也找不到；另一份換了標準答案與切分，送出、拒絕、重送與卡都逐字相同                        | `test_arbitration_isolation.py`、`test_review_leak_scan.py`                            | 通過                             |
| 同上                    | 二十萬筆的仲裁都在上限內           | 沒有重量。看過腳本的判斷：超過上限就結束碼非 0                                                               | `scripts/measure-annotation-reads.mjs`（CI）                                           | 通過                             |
| 同上                    | 無關的單位變多時不多查             | —                                                                                                            | `test_arbitration_volume.py`                                                           | 通過                             |
| 同上                    | 三種寬度都裁得完                   | 畫面：375、768、1024、1470，兩種主題、兩種語言，沒有左右捲動，字沒有被切                                     | `annotation-arbitration.spec.ts`                                                       | 通過                             |
| 同上                    | 只用鍵盤仲裁                       | 畫面：兩種瀏覽器                                                                                             | `annotation-arbitration.spec.ts`                                                       | 通過                             |
| review-draft            | 關閉審核頁籤前列出沒存下來的單位   | —                                                                                                            | `annotation-workspace-page.review-unsaved.test.tsx`                                    | 通過                             |
| 同上                    | 放棄變更只丟掉沒存的               | —                                                                                                            | `annotation-workspace-page.review-unsaved.test.tsx`                                    | 通過                             |
| 同上                    | 關閉頁籤先問沒送出的裁定與處置     | 畫面：兩種語言，放棄之後再開是空的                                                                           | `annotation-workspace-page.review-unsaved.test.tsx`                                    | 通過                             |
| review-result           | 定稿卡的微型歷程                   | —                                                                                                            | `final-card.test.tsx`                                                                  | 通過                             |
| 同上                    | 責任鏈展開                         | —                                                                                                            | `final-card.test.tsx`                                                                  | 通過                             |
| 同上                    | 別的審核員看不到改過的值           | API                                                                                                          | `test_review_final_card.py`、`test_arbitration_final_card.py`                          | 通過                             |
| 同上                    | 責任鏈接上仲裁                     | 畫面：「標記 A ➔ 審核 B（修正）➔ 仲裁 B」                                                                    | `test_conflict_chain.py`、`test_arbitration_final_card.py`                             | 通過                             |
| 同上                    | 當事人看到唯讀摘要                 | —                                                                                                            | `submitted-review-card.test.tsx`                                                       | 通過                             |
| 同上                    | 已離冊的當事審核員不能改判         | —                                                                                                            | `review-unit.test.tsx`                                                                 | 通過                             |
| 同上                    | 不再歸他的人看得到自己送出的審核   | —                                                                                                            | `review-unit.test.tsx`                                                                 | 通過                             |
| 同上                    | 有仲裁票後改判入口顯示原因         | 畫面：兩種語言，下面是逐項結果                                                                               | `submitted-review-card.test.tsx`                                                       | 通過                             |
| review-submission       | 前進可以往前                       | API                                                                                                          | `test_review_actionable.py`、`annotation-workspace-page.review-submit.test.tsx`        | 通過                             |
| 同上                    | 剩餘量與前進目標一致               | API：待審 1、爭議 2 時是 3                                                                                   | `test_review_actionable.py`                                                            | 通過                             |
| 同上                    | 爭議優先序不要求指派               | API：先開待審的，再開清單最前面的爭議                                                                        | `test_review_actionable.py`                                                            | 通過                             |
| 同上                    | 改判仍是爭議                       | API                                                                                                          | `test_review_change.py`                                                                | 通過                             |
| 同上                    | 改判之後定稿                       | API：定稿卡沒有依據                                                                                          | `test_review_change.py`                                                                | 通過                             |
| 同上                    | 有票之後改判被拒絕                 | API：`409`，沒有寫入；重送原本那一份是 `200`                                                                 | `test_review_change.py`                                                                | 通過                             |
| review-task-summary     | 快速審核導向可處理的單位           | —                                                                                                            | `test_review_quick_entry.py`                                                           | 通過                             |
| 同上                    | 清單上的快速審核落在可處理的單位   | —                                                                                                            | `annotation-review-summary.spec.ts`（CI）                                              | 通過                             |
| 同上                    | 快速審核帶出五項                   | —                                                                                                            | `annotation-address.test.ts`、`use-quick-review.test.tsx`（CI）                        | 通過                             |
| 同上                    | 優先序不依任務分流                 | —                                                                                                            | `test_review_quick_entry.py`                                                           | 通過                             |
| 同上                    | 爭議中的單位接在待審之後           | —                                                                                                            | `test_review_quick_entry.py`                                                           | 通過                             |
| 同上                    | 快速審核不開裁定過的單位           | 畫面：最後一個裁成兩者皆非，回到清單並說明                                                                   | `annotation-list-page.reviewer.test.tsx`                                               | 通過                             |
| 同上                    | 三處的可處理是同一份               | —                                                                                                            | `test_review_quick_entry.py`                                                           | 通過                             |
| review-unit-list        | 清單只列自己的單位                 | —                                                                                                            | `test_review_list.py`                                                                  | 通過                             |
| 同上                    | 兩頁的單位集合一致                 | API：四個人都相同                                                                                            | `test_review_list.py`、`annotation-review-list.spec.ts`                                | 通過                             |
| 同上                    | 具資格的爭議單位不被過濾           | API                                                                                                          | `test_review_list.py`                                                                  | 通過                             |
| 同上                    | 離冊後仍看得到自己審過的單位       | —                                                                                                            | `test_review_list.py`                                                                  | 通過                             |
| 同上                    | 仲裁者不接收新審核單位             | —                                                                                                            | `test_review_list.py`                                                                  | 通過                             |
| 同上                    | 清單列出四種我的單位               | API：裁定而定稿的還在，別的仲裁者那裡不在                                                                    | `test_review_list.py`                                                                  | 通過                             |
| 同上                    | 重新加入的審核員左欄還有以前審過的 | —                                                                                                            | `test_review_list.py`                                                                  | 通過                             |
| 同上                    | 裁定過的單位一直留在清單           | API：從名冊拿掉之後仍在，打得開                                                                              | `test_review_list.py`                                                                  | 通過                             |
| 同上                    | 爭議中且具資格就換成仲裁           | API                                                                                                          | `test_review_list_actions.py`                                                          | 通過                             |
| 同上                    | 當事審核員不得仲裁                 | API                                                                                                          | `test_review_list_actions.py`                                                          | 通過                             |
| 同上                    | 沒被勾進名冊就不得仲裁             | API                                                                                                          | `test_review_list_actions.py`                                                          | 通過                             |
| 同上                    | 非爭議中不出現仲裁                 | —                                                                                                            | `test_review_list_actions.py`                                                          | 通過                             |
| 同上                    | 仲裁與編輯同一個網址               | —                                                                                                            | `review-row.test.tsx`（CI）                                                            | 通過                             |
| 同上                    | 動作帶出那一列的標記員             | —                                                                                                            | `annotation-review-list.spec.ts`（CI）                                                 | 通過                             |
| 同上                    | 審核員點整列                       | —                                                                                                            | `review-row.test.tsx`（CI）                                                            | 通過                             |
| 同上                    | 不實作禁止審自己標的資料           | —                                                                                                            | `test_review_list_actions.py`                                                          | 通過                             |
| 同上                    | 清單沒有展開控制項                 | —                                                                                                            | `review-row.test.tsx`（CI）                                                            | 通過                             |
| 同上                    | 清單沒有決策控件                   | —                                                                                                            | `review-row.test.tsx`（CI）                                                            | 通過                             |
| 同上                    | 裁定過的單位動作是編輯             | API                                                                                                          | `test_review_list_actions.py`                                                          | 通過                             |
| 同上                    | 審核員看得到累計耗時               | —                                                                                                            | `test_review_list_activity.py`、`lead-time.test.tsx`                                   | 通過                             |
| 同上                    | 累計耗時同一次開啟取最大           | —                                                                                                            | `test_history_activity.py`、`test_review_list_activity.py`                             | 通過                             |
| 同上                    | 失效時間不當結束時間               | —                                                                                                            | `test_review_list_activity.py`                                                         | 通過                             |
| 同上                    | 三種列不顯示累計耗時               | API：(1)、(3) 都是 `null`，有最後動作                                                                        | `test_review_list_activity.py`、`review-row.test.tsx`                                  | 通過                             |
| 同上                    | 退場但有標籤的兩個仍顯示中文       | —                                                                                                            | `history-action-pill.test.tsx`、`review-row.test.tsx`（CI）                            | 通過                             |
| 同上                    | 無法裁決的文案同源                 | —                                                                                                            | `history-actions.test.ts`、`review-row.test.tsx`（CI）                                 | 通過                             |
| review-workspace-access | 每一種畫面拿得到的                 | API：八種都讀過，欄位和條文相同                                                                              | `test_review_workspace_unit.py`、`test_arbitration_read.py`                            | 通過                             |
| 同上                    | 記號看不出改過幾次                 | —                                                                                                            | `test_answer_revision.py`、`test_review_workspace_unit.py`                             | 通過                             |
| 同上                    | 自己標的那一筆歸自己審             | —                                                                                                            | `test_review_workspace_unit.py`                                                        | 通過                             |
| 同上                    | 對話串一則一則給                   | —                                                                                                            | `test_review_workspace_unit.py`                                                        | 通過                             |
| 同上                    | 標記員還沒送出的內容不給           | —                                                                                                            | `test_review_workspace_open.py`（CI）                                                  | 通過                             |
| review-workspace        | 六個分支恰一個成立                 | 畫面                                                                                                         | `review-unit.test.tsx`、`arbitration-card.test.tsx`                                    | 通過                             |
| 同上                    | 已定稿改渲染唯讀卡                 | —                                                                                                            | `final-card.test.tsx`                                                                  | 通過                             |
| 同上                    | 空單位先於未指派                   | —                                                                                                            | `annotation-workspace-page.review.test.tsx`（CI）                                      | 通過                             |
| 同上                    | 已離冊的當事審核員不能改判         | —                                                                                                            | `review-unit.test.tsx`                                                                 | 通過                             |
| 同上                    | 判斷的順序                         | —                                                                                                            | `test_review_branch.py`                                                                | 通過                             |
| 同上                    | 空單位顯示空狀態卡                 | —                                                                                                            | `annotation-workspace-page.review.test.tsx`（CI）                                      | 通過                             |
| 同上                    | 空單位的快捷鍵失效                 | —                                                                                                            | `annotation-workspace-page.review.test.tsx`（CI）                                      | 通過                             |
| 同上                    | 標記員不能仲裁自己標的單位         | 畫面：兩種語言；API：`409`                                                                                   | `test_review_branch.py`、`test_arbitration_rules.py`                                   | 通過                             |
| 同上                    | 橫幅恰一次                         | —                                                                                                            | `review-unit.test.tsx`                                                                 | 通過                             |
| 同上                    | 狀態 pill 帶文字後綴               | —                                                                                                            | `review-unit.test.tsx`                                                                 | 通過                             |
| 同上                    | 沒有定稿門檻標籤                   | —                                                                                                            | `review-unit.test.tsx`                                                                 | 通過                             |
| 同上                    | 還沒送出時橫幅只有兩項             | —                                                                                                            | `review-unit.test.tsx`                                                                 | 通過                             |
| 同上                    | 裁定過等處置時換一句               | 畫面：橫幅換了，左欄的字沒變                                                                                 | `ruled-card.test.tsx`                                                                  | 通過                             |
| 同上                    | 審核員的存檔鍵無作用               | —                                                                                                            | `annotation-workspace-page.review.test.tsx`（CI）                                      | 通過                             |
| 同上                    | 審核員看不到這個指示器             | —                                                                                                            | `annotation-workspace-page.review.test.tsx`、`action-row.test.tsx`（CI）               | 通過                             |
| 同上                    | 沒存下來時不說會自動存             | —                                                                                                            | `submit-consequence.test.tsx`                                                          | 通過                             |
| 同上                    | 不能動手的畫面沒有操作列           | 畫面                                                                                                         | `ruled-card.test.tsx`、`submitted-review-card.test.tsx`                                | 通過                             |
| 同上                    | 左欄依資料分組                     | —                                                                                                            | `unit-column.test.tsx`                                                                 | 通過                             |
| 同上                    | 摘要只出現一次                     | —                                                                                                            | `unit-column.test.tsx`                                                                 | 通過                             |
| 同上                    | 表頭帶人數                         | —                                                                                                            | `unit-column.test.tsx`                                                                 | 通過                             |
| 同上                    | 項目不重複識別碼                   | —                                                                                                            | `annotation-review-unit.spec.ts`（CI）                                                 | 通過                             |
| 同上                    | 選取標在兩個層級                   | —                                                                                                            | `unit-column.test.tsx`                                                                 | 通過                             |
| 同上                    | 標記員視角不分組                   | —                                                                                                            | `sample-column.test.tsx`（CI）                                                         | 通過                             |
| 同上                    | 只列他的單位                       | —                                                                                                            | `test_review_workspace_units.py`、`test_reviewer_share.py`                             | 通過                             |
| 同上                    | 一組被切在兩頁                     | —                                                                                                            | `test_review_workspace_units.py`、`unit-column.test.tsx`                               | 通過                             |
| 同上                    | 左欄多他裁定過的單位               | API：左欄與清單相同                                                                                          | `test_review_list.py`                                                                  | 通過                             |
| role-settings           | 語系切換即時更新                   | —                                                                                                            | role-settings 的測試，本單只改一句字（CI）                                             | 通過                             |
| 同上                    | 裁定爭議的說明涵蓋所有情況         | 對過語系檔、規格與原型，三處相同                                                                             | `role-settings-read.test.tsx`                                                          | 通過                             |
| task-members            | 審核指派區塊恆為唯讀               | —                                                                                                            | `test_review_workload.py`、`review-assignment-panel.test.tsx`（CI）                    | 通過                             |
| 同上                    | 仲裁者有標籤                       | —                                                                                                            | `review-assignment-panel.test.tsx`、`task-members.spec.ts`（CI）                       | 通過                             |
| 同上                    | 審核指派與成員清單一致             | —                                                                                                            | `task-members.spec.ts`（CI）                                                           | 通過                             |
| 同上                    | 改了審核員名冊負荷即時反映         | —                                                                                                            | `task-settings-sections.spec.ts`（CI）                                                 | 通過                             |
| 同上                    | 爭議池與例外池兩列唯讀             | API：0/0，之後每裁定一次數字都對                                                                             | `test_arbitration_numbers.py`、`task-members.spec.ts`                                  | 通過                             |
| 同上                    | 沒有啟用中的審核員                 | —                                                                                                            | `review-settings-editor.test.tsx`、`review-assignment-panel.test.tsx`                  | 通過                             |
| 同上                    | 名冊變了之後負荷只在接工作的人身上 | —                                                                                                            | task-members 的測試，本單沒有改（CI）                                                  | 通過                             |
| task-settings           | 仲裁者人選限審核員                 | —                                                                                                            | `test_task_review_roster.py`、`task-settings-sections.spec.ts`（CI）                   | 通過                             |
| 同上                    | 取消審核員會連帶取消仲裁者         | —                                                                                                            | `task-settings-sections.spec.ts`（CI）                                                 | 通過                             |
| 同上                    | 編輯區講明仲裁者不接新審核         | 對過語系檔與規格                                                                                             | `review-settings-editor.test.tsx`、`task-settings-sections.spec.ts`                    | 通過                             |

「完整的拒絕」與「同時發生」各組的數字見上面兩節。

### 規格頁驗收標準覆蓋

規格頁有四份。每一條恰有一個主責的測試檔；S472、S482 的兩種情況各是一則，同一個檔案。

| 原規格頁 | 驗收標準                              | 去處             | 本次驗到哪裡；主責的測試                                                                                              |
| :------- | :------------------------------------ | :--------------- | :-------------------------------------------------------------------------------------------------------------------- |
| 04-01    | S159 爭議優先序不要求指派             | 已驗證           | API：先待審、再爭議；`test_review_actionable.py`                                                                      |
| 04-01    | S232 三種列不顯示累計耗時             | 已驗證           | 本單補 (3)，API；`test_review_list_activity.py`。(1)、(2) 由 #1478 驗過                                               |
| 04-01    | S233 清單列出四種我的單位             | 已驗證           | 本單補「裁定過的」，API；`test_review_list.py`                                                                        |
| 04-01    | S239 裁定過的單位動作是編輯           | 已驗證           | API；`test_review_list_actions.py`                                                                                    |
| 04-01    | S240 快速審核不開裁定過的單位         | 已驗證           | 畫面；`annotation-list-page.reviewer.test.tsx`                                                                        |
| 04-01    | S241 標記員不能仲裁自己標的單位       | 已驗證           | API、畫面；`review-unit.test.tsx`                                                                                     |
| 04-02    | S236 六個分支恰一個成立               | 已驗證           | 本單補仲裁的版面，畫面；`arbitration-card.test.tsx`                                                                   |
| 04-02    | S245 一致的單位沒有爭議項             | 已驗證           | API；`test_dispute_items.py`                                                                                          |
| 04-02    | S246 爭議項不存起來                   | 已驗證           | API；`test_arbitration_read.py`                                                                                       |
| 04-02    | S247 一致的審核員不進 B               | 已驗證           | API；`test_dispute_items.py`                                                                                          |
| 04-02    | S248 實體改型別拆兩項                 | 已驗證           | API；`test_dispute_items.py`                                                                                          |
| 04-02    | S249 仲裁版面沒有修正控件             | 已驗證           | 畫面；`arbitration-card.test.tsx`                                                                                     |
| 04-02    | S250 B 依來源動態呈現                 | 已驗證           | API、畫面；`arbitration-card.test.tsx`                                                                                |
| 04-02    | S251 採 B 不回填原答案                | 部分驗證 → #1517 | (1) API；`test_arbitration.py`。(2) 例外池                                                                            |
| 04-02    | S252 未全數裁定不得送出               | 已驗證           | API、畫面；`annotation-workspace-page.arbitration.test.tsx`                                                           |
| 04-02    | S253 仲裁定案對所有人可見             | 已驗證           | API、畫面；`test_arbitration_read.py`                                                                                 |
| 04-02    | S254 兩者皆非落入例外池               | 已驗證           | API；`test_arbitration_numbers.py`                                                                                    |
| 04-02    | S255 草稿不入仲裁視野                 | 部分驗證 → #1351 | 讀單位、清單與歷程的資料，測試；`test_arbitration_read.py`。操作紀錄的頁籤                                            |
| 04-02    | S299 配對任務跨段的爭議項不合併       | 已驗證           | 測試；`test_dispute_items.py`                                                                                         |
| 04-02    | S303 配對任務跨段的序列爭議項不合併   | 已驗證           | 測試；`test_dispute_items.py`                                                                                         |
| 04-02    | S304 配對任務跨段的三元組爭議項不合併 | 已驗證           | 測試；`test_final_answer.py`                                                                                          |
| 04-02    | S338 經仲裁的定稿卡有三段             | 已驗證           | 畫面；`final-card.test.tsx`                                                                                           |
| 04-02    | S359 採 A 也能附理由                  | 部分驗證 → #1351 | 送出與存下的理由，API；`test_arbitration.py`。操作紀錄的頁籤                                                          |
| 04-02    | S360 兩者皆非記成仲裁定案             | 部分驗證 → #1351 | 事件與票，API；`test_arbitration.py`。頁籤上的摘要                                                                    |
| 04-02    | S365 有仲裁票後改判入口顯示原因       | 已驗證           | 畫面；`submitted-review-card.test.tsx`                                                                                |
| 04-02    | S369 無法裁決時整個輸出類型一個爭議項 | 已驗證           | API；`test_dispute_items.py`                                                                                          |
| 04-02    | S402 回合結束就不能再改               | 已驗證           | 本次重跑：回合由真的送出、審核而結束；`annotation-answer-lock.spec.ts`                                                |
| 04-02    | S428 試標的裁定理由說明誰會看到       | 已驗證           | 畫面；`arbitration-card.test.tsx`                                                                                     |
| 04-02    | S472 合起來不成立就擋下仲裁           | 部分驗證 → #1351 | 四種的擋下、按下之前的句子與定稿卡，畫面；`annotation-workspace-page.arbitration.test.tsx`。(3)、(4) 操作紀錄的那一列 |
| 04-02    | S474 別人先裁定就換成現在的樣子       | 已驗證           | 畫面；`annotation-workspace-page.arbitration.test.tsx`                                                                |
| 04-02    | S475 審核剛改過就不送出裁定           | 已驗證           | 畫面；同上                                                                                                            |
| 04-02    | S476 沒送出的選擇換單位還在           | 部分驗證 → #1517 | (1) 畫面；`annotation-workspace-page.review-unsaved.test.tsx`。(2) 例外處置                                           |
| 04-02    | S477 關閉頁籤先問沒送出的裁定與處置   | 部分驗證 → #1517 | (1) 畫面；同上。(2) 例外處置                                                                                          |
| 04-02    | S480 裁定與處置理由最多 500 字        | 部分驗證 → #1517 | (1) 畫面、API；`arbitration-card.test.tsx`。(2) 處置理由                                                              |
| 04-02    | S481 裁定後等處置的單位只能看         | 已驗證           | 畫面；`ruled-card.test.tsx`                                                                                           |
| 04-02    | S482 裁定過就前進到別的單位           | 已驗證           | 畫面；`annotation-workspace-page.arbitration.test.tsx`                                                                |
| 04-02    | S483 沒有標的那一側寫不標這一項       | 部分驗證 → #1517 | (1)、(2) 畫面；`ruled-card.test.tsx`。(3)、(4) 例外處置                                                               |
| 04-02    | S484 一次裁定每種輸出類型只存一份快照 | 部分驗證 → #1351 | 存下的事件與快照，API；`test_arbitration.py`。操作紀錄的頁籤                                                          |
| 03-03    | S144 編輯區講明仲裁者不接新審核       | 已驗證           | 字面對過規格；`review-settings-editor.test.tsx`                                                                       |
| 03-03    | S188 爭議池與例外池兩列唯讀           | 部分驗證 → #1517 | 真實的數字，API；`test_arbitration_numbers.py`。處置之後減少                                                          |
| 03-03    | S199 待審核與待仲裁分開列             | 部分驗證 → #1517 | API；同上。處置之後的數字                                                                                             |
| 03-03    | S205 結案被擋要逐項列原因             | 部分驗證 → #1517 | API；同上。處置之後的數字                                                                                             |
| 03-03    | S253 不把三種單位相加                 | 部分驗證 → #1258 | 只驗個數的來源只有一處，測試。標記進度的畫面由 #1258 接；處置之後的數字再到 #1517                                     |
| 06-02    | S39 待啟用的鍵按認不得的鍵拒絕        | 已驗證           | API；`test_arbitration_access.py`                                                                                     |
| 06-02    | S86 裁定爭議的說明涵蓋所有情況        | 已驗證           | 語系檔、規格與原型三處相同；`role-settings-read.test.tsx`                                                             |

接手的 #1517、#1351、#1258 都還開著。`scenario-ledger.json` 已更新 14 筆：S251、S476、S477、S480、S483、S188、S199、S205 → #1517；S255、S359、S360、S472、S484 → #1351；S253 → #1258。另有 22 筆仍指向 #1350、本次整條驗完，由 `ops` 歸檔時結清。

#1351 的本文只寫到 S255 與 S360，S359、S472 的 (3)(4)、S484 要在歸檔時加進去。#1259 接的是負責人的裁定，沒有本單這 44 條裡的條文；沒有仲裁者可以裁時由它收尾。

### 別張交來的驗收

| 來源         | 項目                                                                                       | 結果                                                                                                                                                                        |
| :----------- | :----------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 本單         | 06-02 的權限說明補上第二種情況，規格、語系檔、測試與原型一起                               | 完成：規格 #1511、原型 #1513，語系檔與測試在本單；三處相同                                                                                                                  |
| #729         | 06-02-S39                                                                                  | 完成                                                                                                                                                                        |
| #766         | 03-03-S188 的真實數字                                                                      | 完成；處置之後 → #1517                                                                                                                                                      |
| 兩段各自標   | 04-02-S299、S303、S304                                                                     | 完成                                                                                                                                                                        |
| #1147        | 03-03-S197 以真的仲裁完成一個回合                                                          | 完成：API 3 次、操作測試一次。例外處置完成的回合 → #1517                                                                                                                    |
| #1147        | S199、S205 的真實爭議                                                                      | 完成；處置之後 → #1517                                                                                                                                                      |
| #1147        | 收尾動作都經 `ClosingActionRunner`，跑三支共用的檢查                                       | 完成：`assert_two_last_actions_complete_once`、`assert_review_counts_hold`（`test_arbitration_round_end.py`）、`assert_last_action_replays`（`test_arbitration_replay.py`） |
| #1147        | `finish-round` 換成真的動作                                                                | 完成：`e2e/` 裡已經找不到 `finishRound`、`finish-round`                                                                                                                     |
| 規劃         | 爭議與例外的個數接同一個來源；S253                                                         | 個數完成；S253 的畫面 → #1258                                                                                                                                               |
| 規劃         | 裁定寫入歷程，帶起算時間與輸出類型；提供仲裁資格與仲裁過                                   | 完成                                                                                                                                                                        |
| 規劃         | 爭議中的單位成為仲裁者可處理的                                                             | 完成                                                                                                                                                                        |
| 規劃         | S428 那一行；原型的那一行                                                                  | 完成；原型由 #1513 補上                                                                                                                                                     |
| 規劃         | 指到 #781 的四處                                                                           | 完成：程式與主規格都沒有了，只剩資料表字典的一列變更紀錄                                                                                                                    |
| #774         | 經 `record_history` 寫入；以真的資料重跑「誰看得到什麼」                                   | 完成：`test_history_reader_arbitration.py`                                                                                                                                  |
| #1419        | 從試標走到正式標記，全程只用畫面，看到真的 IAA                                             | 完成：`trial-to-official.spec.ts`，讀過，沒有寫進資料庫的步驟；CI 也通過                                                                                                    |
| #1327        | 最後一個爭議解決時寫 `settled_at`；重新加入的人不能仲裁審過的；新增票之前先鎖名額          | 完成：前兩項 API；第三項 `test_the_slot_is_locked_before_the_unit`                                                                                                          |
| #1228        | S236 的版面；「他裁定過的」接進同一個條件                                                  | 完成；S469 已由 #1478 整條驗完                                                                                                                                              |
| #1228        | 要不要加部分索引                                                                           | 完成：加了「誰裁定」的一個（`clarification.md` Q6）；待仲裁的個數量過，不另加                                                                                               |
| #1478        | S232 的 (3)、S233 的丁；累計耗時不給                                                       | 完成                                                                                                                                                                        |
| #1478        | 04-01-S126～S129、S176 換成真的爭議再跑                                                    | 完成：後端的測試改用真的送出，API 也看過；操作測試走真的裁定                                                                                                                |
| #1229        | 最新的審核當 B、共用鍵與責任鏈；有票之後擋改判；第二順位；定稿卡與流程的路線；待仲裁的個數 | 完成                                                                                                                                                                        |
| #1229        | 試標送出時拿著任務的鎖多久                                                                 | 量過：送出仲裁拿著鎖最久 1.70 秒，整個動作 2.63 秒，都在上限內，不改                                                                                                        |
| #1319、#1229 | S402 以真的審核結束回合重跑                                                                | 完成                                                                                                                                                                        |

移到 #1517 的：處置例外的 04-02-S313、「自資料集排除」仍算已解決、自訂答案的作答控制項。

### Decision Table

| 動作     | 資料狀態               | 名冊與身分                         | 輸入                  | 結果                               | 驗證       |
| :------- | :--------------------- | :--------------------------------- | :-------------------- | :--------------------------------- | :--------- |
| 裁定     | 爭議中、沒有人裁定     | 仲裁者、不是當事人                 | 全部 A 或 B，合得起來 | 定稿，存一份最後的答案             | API、畫面  |
| 裁定     | 同上                   | 同上                               | 有任何兩者皆非        | 仍是爭議中，換到下一個             | API、畫面  |
| 裁定     | 同上                   | 同上                               | 合不起來              | 擋下，指名                         | API、畫面  |
| 裁定     | 同上                   | 同上                               | 有 `null`             | 擋下，指名                         | API、畫面  |
| 裁定     | 同上                   | 標記過、審過、不在名冊、沒有勾仲裁 | 完整                  | `409`                              | API        |
| 裁定     | 任何                   | 自己還欠標記                       | 任何                  | `409`，先於那個單位的任何事實      | API        |
| 裁定     | 已裁定                 | 同一個人                           | 相同；不同            | `200` 不寫入；`409` 已經有人裁定   | API        |
| 裁定     | 已裁定                 | 別的仲裁者                         | 相同或不同            | `409` 已經有人裁定，換成現在的樣子 | API、畫面  |
| 裁定     | 待審、已定稿、審核改過 | 仲裁者                             | 完整                  | `409` 審核改過                     | API、畫面  |
| 改判     | 爭議中、沒有票；有票   | 原審核員                           | 不同的內容            | 成立；`409`                        | API        |
| 標記完成 | 有爭議或例外；都定稿   | 專案負責人                         | —                     | 逐項說明；成立                     | API        |
| 打開     | 已裁定、等處置         | 五種審核員                         | —                     | 只能看，字各自正確                 | 畫面       |
| 降版     | 有票；沒有票           | 維運                               | —                     | 拒絕而不改；成立，資料逐筆相同     | 兩種資料庫 |

### 升版、降版與退回前一版

兩種資料庫都用真的走出來的任務（4 個爭議中、1 個已定稿、其餘待審，一個有草稿）各走一遍，結束碼 0：

1. **沒有裁定時**：降到 `9c1e5b7a3d42` 再升回 `c4a7e19d5b83`，每一張表的每一列都相同；中間以 `main` 的後端讀得到。SQLite 的完整性與外鍵檢查沒有問題
2. **有裁定時**：降版失敗，寫出「4 ruling(s) on 2 unit(s), 1 final answer(s) and 2 event(s) …… nothing was changed」，資料與版本不變
3. **資料庫不動，後端退回 `main`**：
   - 仲裁定稿的單位仍是定稿卡，沒有結果與依據
   - 等專案負責人的單位，原審核員改判得到 `500`，每一張表都沒有變。這是資料庫擋下的
   - 沒有人裁定的爭議照常改判，待審的照常審
   - 清單仍寫「仲裁」，打開只能看
4. **再回到這一版**：結果與依據都在，退回期間留下的爭議裁得了

和 `CHANGELOG.md` 寫的相同。

### 畫面對照

對照的是維護者看過的[爭議與仲裁的畫面](https://claude.ai/artifact/JyqHUsiVH4ErjYuf6ZNkN6)與原型。截圖沒有提交。

| 區塊               | 來源                            | 視窗寬度             | 畫面狀態             | 預期                                               | 實際                                            | 結果                  |
| :----------------- | :------------------------------ | :------------------- | :------------------- | :------------------------------------------------- | :---------------------------------------------- | :-------------------- |
| 仲裁卡             | 圖 V1、V8；`#state-arbitration` | 1470、1024、768、375 | 選了 B               | 標題、說明、試標那一行、摘要、逐項；理由在選項上面 | 相同；試標那一行恰一次，正式標記沒有            | 相符                  |
| 三個選項           | 圖 V7                           | 同上                 | 選中與沒選           | 靠左、放不下就折行；選中的是綠色                   | 每一顆都在卡片裡，字沒有被切                    | 已核可例外 E2（高度） |
| 理由欄             | 圖 V1                           | 1470、390            | 空的、500 字         | 佔滿一項的寬；滿了寫出上限                         | 相同                                            | 已核可例外 E3         |
| 會不列入的關係     | 圖「關係跟著實體離開」          | 1470                 | 對實體選 B           | 最後一項下面一行，隨選擇變                         | 字相同                                          | 相符                  |
| 合不起來           | 圖 V6                           | 1470、390            | 按了送出             | 那幾項的選項下面各一句，錯誤色                     | 相同，沒有整張卡的紅框                          | 相符                  |
| 兩種沒有送出的通知 | 圖 V4                           | 1470                 | 別人先裁；審核改過   | 上方的通知；(1) 換成只能看的，(2) 留著選的         | 相同                                            | 相符                  |
| 只能看的卡         | 圖 V2                           | 1470、375            | 等專案負責人         | 資訊色的框、摘要、逐項；沒有按鈕                   | 相同                                            | 相符                  |
| 原審核員的卡       | 圖 V2                           | 1470                 | 有票                 | 「已有仲裁票」取代修改的按鈕，下面逐項             | 相同                                            | 相符                  |
| 別的審核員         | 圖 N1                           | 1470                 | 有票                 | 「未指派給你」下面是逐項                           | 相同                                            | 相符                  |
| 標記過它的仲裁者   | 圖 V9                           | 1470                 | 爭議中               | 資訊色的框，標題與一句原因                         | 相同                                            | 相符                  |
| 橫幅               | 圖 V2                           | 1470、375            | 等專案負責人         | 錯誤色，一行                                       | 相同，375 也是一行                              | 相符                  |
| 定稿卡             | 圖 N3                           | 1470、375            | 仲裁定稿，有關係離開 | 原答案、結果、依據、歷程，離開的關係一列           | 順序與字相同。圖裡的右欄「操作紀錄」由 #1351 做 | 相符                  |
| 關閉頁籤           | 圖 V5                           | 1470                 | 有沒送出的選擇       | 標題、個數與單位、兩顆按鈕                         | 相同                                            | 相符                  |

實體在本單寫成「BODY「左心房」(6, 9)」，圖裡是「左心房 (6,9) / BODY」。這是審核卡一直用的寫法（#1228 起），所有的卡一致，不是本單的差異。

樣式比對（正式建置，`http://localhost:5489`；`style-map.json` 的代號換成我自己造的單位，仲裁者與原審核員各登入一次）：

```text
$ node scripts/compare-prototype-impl.mjs map-arb.json --frontend http://localhost:5489
TOTAL: 52 element(s), 0 difference(s), 0 data colour(s), 30 exception(s), 0 error(s)
exit 0
$ node scripts/compare-prototype-impl.mjs map-own.json --frontend http://localhost:5489
TOTAL: 4 element(s), 0 difference(s), 0 data colour(s), 4 exception(s), 0 error(s)
exit 0
```

例外全部是 `ui-design.md` 的 E1、E2、E3，依據分別是 F6 取值通則與維護者 2026-12-22、2026-12-29 的裁定。

其他畫面狀態：讀取中是骨架，沒有「送出仲裁」；`500` 有「重試」，按了就恢復；標記員與專案負責人貼上網址是「找不到這個任務」。只用鍵盤在兩種瀏覽器都做得完，焦點外框看得到；少選一項時焦點到那一項。送出中斷時選的還在，再按一次是同一個結果；結果回來時已經換到別的單位，不會被帶走。沒有主控台錯誤；瀏覽器的儲存空間、網址沒有權杖、答案與理由。

### 待維護者確認

無。N1 到 N3 維護者 2026-12-29 看過並同意。`clarification.md` 的 Q3 到 Q12 由主 session 依授權裁定，維護者可覆核。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                       | 結果 |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | 八種輸出類型分兩種任務走同一條路，測試另有名稱是虛構的輸出類型，沒有改核心程式                                                                                                                                 | 通過 |
| 6 測試集答案不外露 | 標準答案、受保護欄位、切分都帶記號，再換一份不同的比對：標記員的 248 個回應、仲裁者、審核員、負責人與外人的每一個回應、錯誤與 `DEBUG` 紀錄檔都沒有。標記員的瀏覽器收到的回應裡沒有爭議、仲裁、姓名與審核員的值 | 通過 |

### 已知限制

- **裁成「兩者皆非」的單位，在 #1517 做好之前沒有人能收尾**；沒有仲裁者可以裁的，在 #1259 做好之前也一樣，回合會一直開著。所以兩張合併之前不發版，`CHANGELOG.md` 已寫
- **名冊發布之後不能改**：仲裁者被移除又重新加入時，不再是仲裁者。這是既有的規則（`TASK_NOT_DRAFT`）；可能因此沒有人能仲裁，由 #1259 收尾
- **退回前一版只用來止血**：見上面第 3 點
- **試標送出仲裁時拿著任務的鎖**：二十萬筆最久 1.70 秒（SQLite），同一個任務的其他送出要排隊
- PostgreSQL 還沒有收統計時，二十萬筆的試標送出仲裁只記下時間、不判斷（#1479 Q7）；量到最久 2.02 秒

### DoD

| 項目                | 指令與結果（提交）                                                                                                                                                                                                    | 結果        |
| :------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------- |
| 後端，SQLite        | 本單相關的整合測試檔、`tests/unit/task` 與兩個單元測試檔，`pytest -n 2`：5,439 通過、3 略過，結束碼 0（`478708fdf`）                                                                                                  | 通過        |
| 後端，PostgreSQL 17 | 同樣的整合測試檔，再加歷程的那一檔，0 略過。第一次 357 通過、2 失敗（缺陷 3，已修正）；整批重跑 363 通過，結束碼 0（`478708fdf`）                                                                                     | 通過        |
| 後端，PostgreSQL 16 | 同一批：363 通過、0 略過，結束碼 0（`478708fdf`）                                                                                                                                                                     | 通過        |
| 靜態檢查            | `ruff check`、`ruff format --check`、`mypy --strict`（645 檔）、`lint-imports`（16 條）、`pytest -m lint tests/lint`（614 通過）都是 0                                                                                | 通過        |
| 前端                | `pnpm exec vitest run --maxWorkers=2`，本單相關的 41 個檔：1,106 通過，結束碼 0；`lint`、`typecheck`、元件重用都是 0；正式建置成功（`c8a4fcbed`）                                                                     | 通過        |
| 操作測試            | 仲裁、從試標到完成、作答鎖定、說明檔案四個檔：26 通過，結束碼 0；滑桿 10 次（`e4d5278a9`）、關閉預覽 10 次都通過；`test:static` 66 通過（`478708fdf`）                                                                | 通過        |
| 完整的測試          | [CI 52675548624](https://github.com/label-suite/label-suite/actions/runs/52675548624)（`c8a4fcbed`）：後端兩種資料庫、前端、涵蓋率、契約、`compose`、操作測試第 2 到 6 段與矩陣那一段都通過；第 1 段 212 通過、1 失敗 | 等下一次 CI |
| migration           | 兩種資料庫都真的升、降、再升，見上                                                                                                                                                                                    | 通過        |
| 契約                | `pnpm api:sync` 結束碼 0，沒有差異                                                                                                                                                                                    | 通過        |
| 腳本                | `pnpm test:scripts`：1,470 通過，結束碼 0                                                                                                                                                                             | 通過        |
| 文件與規劃          | `check:specs`、`check:er`、`openspec validate annotation-arbitration --strict` 都通過；沒有改 `docs/specs/`、原型與 token                                                                                             | 通過        |
| 授權文件            | `endpoint-authorization.mdx` 和實際放行的角色、遮蔽相同                                                                                                                                                               | 通過        |
| 發版說明            | `CHANGELOG.md` 有仲裁一條、升版要先停後端、有票之後不能降版、等 #1517 與 #1259                                                                                                                                        | 通過        |

分支之後 `origin/main` 多了 #1530（只改規格文件），合併前要再併入一次。

### 人工驗收步驟（留作紀錄）

用專案的 QA 環境（SQLite，不設 `DATABASE_URL`），流程見 `docs/development/workflow/qa-team.mdx`。以下的步驟依畫面的規則寫成，QA 環境本次沒有跑過。

1. **啟動**：先後執行 `pnpm run qa reset`（會清空舊的 QA 資料）、`run accounts`、`run task`、`run members`、`run trial`、`run annotate`，前面都加 `pnpm run qa`，再 `pnpm run qa start`。前端 `http://127.0.0.1:5373`；後端的埠由 `pnpm run qa status` 看
2. **登入**：用 Chromium。審核員與仲裁者（`qa-arbiter@example.com`）的帳號、密碼在 `.qa/accounts.json`。兩人各用一個瀏覽器設定檔
3. **造出爭議**：審核員，側欄「審核作業」→ 那個任務 → 第一個單位。把答案改掉、按「修正」、寫一句理由，按「送出審核」；第二、三個單位也這樣做
4. **看得到誰能裁**：仲裁者打開同一個任務的清單
   - 三列狀態是「爭議中」，按鈕是「仲裁」。審核員自己的清單上，同樣三列是「編輯」
   - 按「快速審核」：開到第一個爭議中的單位
5. **裁定而定稿**：中間的卡是「爭議仲裁」，有標記員的答案，每一項有理由欄與「A · 標記員」「B · 審核員」「兩者皆非」
   - 不選就按「送出仲裁」：「請完成所有爭議項目的裁定」，焦點到沒選的那一項
   - 全部選 B 再送出：「仲裁已送出」，停在原單位，換成「審核已定稿」，依序有「標記員原答案」「最終結果」「定稿依據：仲裁採用審核員答案」
6. **兩者皆非**：第二個單位選「兩者皆非」並送出
   - 換到下一個，不會回到這個單位
   - 從左欄點回去：「這個單位已經裁定，還有 1 項等專案負責人處置。」，沒有任何按鈕
   - 審核員打開它：沒有「修改我的審核」，寫「這個單位已有仲裁票，無法再修改你的審核。」
   - 專案負責人看任務詳情的「成員管理」：「最終例外池 1 項待處置」
7. **刻意試的失敗路徑**
   - 兩個人同時：仲裁者打開第三個單位並選好，先不送；審核員改自己的審核再送出；仲裁者按「送出仲裁」→「審核員剛才改了審核，這次沒有送出。請重新載入，看過新的審核再裁定。」，選的還在
   - 仲裁者選了一項就關閉頁籤：「放棄還沒存下來的審核內容？」，列出那個單位
   - 以標記員登入，打開被裁定的那一筆：只說不能再改，沒有爭議、仲裁或任何人的姓名
   - 視窗縮到手機寬，換英文與深色：按鈕折行，頁面不左右捲
8. **收尾**：`pnpm run qa stop`；資料留在 `.qa/`，不要了就 `pnpm run qa reset`

關係跟著實體離開要有實體與關係的任務，QA 的任務不一定有，看操作測試 `annotation-arbitration.spec.ts` 的「定稿卡和按下之前說的相同」。

### 規格實作進度

`ops` 歸檔時更新三份模組索引，都仍是「部分交付」：

- `docs/specs/04-annotation/index.mdx`：04-01 的 S159、S232、S233、S239～S241 完成；04-02 的仲裁完成，剩 #1517、#1351 的部分與 S402 結清
- `docs/specs/03-task-management/index.mdx`：03-03 的 S144 完成；S188、S199、S205 剩處置之後的數字；S253 在 #1258
- `docs/specs/06-admin/index.mdx`：06-02 的 S39、S86 完成

### 缺陷

產品沒有缺陷。三處測試不穩，都已修正：

1. 關閉說明檔案的預覽偶爾關不掉（`annotation-guideline-files.spec.ts`，04-02-S52、S53）
   - 原因：視窗打開後約 20 毫秒，對話框的程式庫才開始聽旁邊的點擊，測試按得比它早。人按不了那麼快，再按一次就關得掉，所以產品不改（主 session 2026-12-30）
   - 修正：視窗還在就再按一次，註解寫了原因（`f81176f29`）
   - 重驗：兩種地方各 5 次，10 次都通過
2. 拖曳滑桿時標籤要在 100 毫秒內跟上（`annotation-answering-controls.spec.ts`，04-02-S86），CI 量到 101.7 與 141.2 毫秒
   - 原因：機器忙，偶爾有一個畫格晚到。測試取整次拖曳裡最慢的一步，一格晚到就失敗。**不是真的計算 IAA 拖慢的**：從 CI 的報告看，兩次失敗的期間，同一台機器上只有 `role-settings.spec.ts` 在跑，那些測試不會結束回合，也就沒有計算
   - 修正：以一輪為單位判斷。一輪是重新開啟的一頁，依序拖曳 5 次，**每一次**的每一步都要在 100 毫秒內；最多 3 輪，有一輪全部及時就通過。上限沒有放寬，失敗的訊息列出每一輪（`e4d5278a9`）。第一次的修正只看 5 次裡最快的一次，會放過只有第一次拖曳才慢的產品（Codex 指出），已換掉
   - 重驗：10 次都通過。故意晚 150 毫秒，兩種都失敗，都沒有提交：每一次拖曳都晚時，三輪的每一次是 200 到 234 毫秒；只有開啟後第一次晚時，三輪的第一次是 199 到 200 毫秒，其他是 51 到 54 毫秒
3. `test_the_other_units_of_a_run_cost_nothing` 的 `no statistics` 兩則，在 PostgreSQL 17 的長時間執行中失敗過一次（`backend/tests/integration/task/test_arbitration_volume.py`）
   - 對應 Scenario：無關的單位變多時不多查
   - 原因：測試要的是「資料庫從來沒有統計過」。別的測試把資料表清空之後，PostgreSQL 的背景整理（autovacuum）可能剛好在空的時候統計，之後就一直當成空的
   - 為什麼不是產品：這時讀的是整次執行一遍，不是每一個單位一遍；沒有統計的二十萬筆在 GitHub 量過，在上限內
   - 修正：後端加一個共用的準備步驟，先忘掉所有統計、測試期間不自動統計，九個看查詢計畫的檔案都用它（`b3ffcf71b`）。看過：它在每一則建立資料之前執行，結束後恢復，不改斷言
   - 重驗：在 PostgreSQL 17 上，每一則之前先把 48 張表都設成「統計過、沒有列、但有頁」。拿掉修正時，試標那一則失敗；有修正時整個檔案 10 則都通過，結束碼 0（二十萬筆的那一則只在 CI 跑）。正式標記那一則拿掉修正也通過，它當初失敗的原因是依現象推斷的

### 觀察

- 仲裁者打開的單位被別人裁定而定稿時，那個單位從他的左欄消失，中間仍是定稿卡。規格 04-02 的左欄只列四種「我的單位」，這一個已經不屬於任何一種
- `check:scenarios` 說 22 條「ledger 可能過期」，是因為 #1350 還開著，歸檔結清就會消失

### 待處理

無
