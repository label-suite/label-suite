## 驗收：list-sorting

結論：**通過**（待維護者確認 0 筆）。28 個情境都有證據，沒有缺陷。驗的是 `929cff0e7`；CI 的完整測試那時還在跑，合併前由主 session 確認全部成功。

這一張只做共用的排序：沒有新端點，也沒有列表用它。

### Scenario 結果

測試檔在 `backend/tests/`，斷言逐則讀過，期望的順序都是寫定的，不是用被測的程式算的。

| Scenario                             | 證據                                                                | 結果 |
| :----------------------------------- | :------------------------------------------------------------------ | :--- |
| 名單以外的排序被拒絕                 | `integration/test_list_sorting.py`                                  | 通過 |
| 沒有帶排序時用預設                   | `integration/test_list_sorting.py`                                  | 通過 |
| 名單與能排的欄位對不上               | `unit/test_list_sorting.py`                                         | 通過 |
| 沒有值的列排最後                     | `unit/test_list_sorting.py`                                         | 通過 |
| 不同單位的值分組後才比               | `unit/test_list_sorting.py`                                         | 通過 |
| 固定在最前面的列不隨方向移動         | `unit/test_list_sorting.py`                                         | 通過 |
| 同分時依看得到的欄位                 | `unit/test_list_sorting.py`；破壞 4                                 | 通過 |
| 看得出不同的列不由識別碼決定         | `unit/test_list_sorting.py`、`integration/test_list_sorting.py`     | 通過 |
| 換頁不重複也不漏掉                   | `integration/test_list_sorting.py`；破壞 3                          | 通過 |
| 只有測試集不同的資料順序相同         | `integration/test_list_sorting.py`                                  | 通過 |
| 處理期間資料被改動                   | `integration/test_list_sorting_snapshot.py`（三種改動）             | 通過 |
| 超過一百位成員也依全部的姓名排       | `integration/task/test_member_name_sorting.py`                      | 通過 |
| 規格頁的名稱順序                     | `unit/test_text_order.py`、`integration/test_list_sorting.py`；手排 | 通過 |
| 規格沒寫的字也有固定的位置           | `unit/test_text_order.py`、`integration/test_list_sorting.py`；手排 | 通過 |
| 只有大小寫、全半形或看不見的字元不同 | `unit/test_text_order.py`                                           | 通過 |
| 電子郵件不分大小寫                   | `unit/test_text_order.py`                                           | 通過 |
| 筆劃照台灣的算法                     | `unit/test_han_strokes.py`；查字典                                  | 通過 |
| 同筆劃的字順序固定                   | `unit/test_text_order.py`；手排                                     | 通過 |
| 標點不因為筆劃資料而變成漢字         | `unit/test_text_order.py`；破壞 6                                   | 通過 |
| 樣本 ID 的數字照大小排               | `unit/test_text_order.py`                                           | 通過 |
| 位數很多與開頭是 0 的樣本 ID         | `unit/test_text_order.py`                                           | 通過 |
| 名稱在兩種資料庫上的順序相同         | `integration/test_list_sorting.py`                                  | 通過 |
| 由資料庫排時沒有值的列仍在最後       | `integration/test_list_sorting.py`；破壞 1                          | 通過 |
| 要求資料庫排文字時失敗               | `unit/test_list_sorting.py`                                         | 通過 |
| 聲明與資料的版本一致                 | `unit/test_han_strokes_licenses.py`；和官網比                       | 通過 |
| 拿掉聲明時測試失敗                   | `unit/test_han_strokes_licenses.py`                                 | 通過 |
| 資料被改動時測試失敗                 | `unit/test_han_strokes.py`；破壞 5                                  | 通過 |
| 映像裡有資料與聲明                   | 自己建的映像，見下                                                  | 通過 |

### 規格頁驗收標準覆蓋

不適用：沒有改任何一頁的行為，不認領任何一列。03-01 的 S87 到 S97 由 #1371 驗，其他列表由套用的單驗。帳本與模組索引都不必改。

### Decision Table

沒有端點，所以不分系統角色與任務成員身分。

| 值                                            | 由小到大                             | 由大到小 | 驗證             |
| :-------------------------------------------- | :----------------------------------- | :------- | :--------------- |
| 有值                                          | 小的在前                             | 大的在前 | 自動             |
| `null`                                        | 最後                                 | 最後     | 自動，兩種資料庫 |
| 固定在最前面（有值與 `null`）                 | 最前                                 | 最前     | 自動             |
| 不同組                                        | 前面的組在前                         | 同左     | 自動             |
| 同分                                          | 看得到的欄位，方向固定；最後是識別碼 | 同左     | 自動，兩種資料庫 |
| NaN                                           | 程式錯誤                             | 同左     | 自動             |
| 名單以外、空字串、多個欄位、SQL 片段          | `422`，沒有查詢                      | 同左     | 自動，兩種資料庫 |
| 文字、小數、可能不是 UTC 的時間要求由資料庫排 | 組查詢時失敗                         | 同左     | 自動             |

### 手排的名稱

35 個，先用手寫下順序，再打亂 50 次交給程式排，每次都相同：

> （空的）、`(測試)`、`—破折`、`、頓號`、`あべ`、`🙂林`、`007`、`0號`、`10班`、`2班`、`２班b`、`Amy`、`amy陳`、`Ángel`、`Bob`、`ｂｏｂｂｙ`、`Zoë`、`丁語彤`、`王小明`、`王柏翰`、`李`、`林佳蓉`、`張三`、`郭台`、`陳`、`陳 a`、`陳Amy`、`陳思妤`、`黃`、`楊`、`蔡`、`龔`、`𰻝𰻝`、`々`、資料沒有的字（U+3FFF0）

- 規格 03-01 第 2 條與 S89：數字、英文不分大小寫、中文依筆劃由少到多，相符。同筆劃的「張、郭、陳」（11 劃）照字碼
- 第一次手寫時有兩處寫錯：`007` 要在 `0號` 前面（數字在漢字之前）、`—` 的字碼小於 `、`。照規則改正的是手寫的那一份，不是程式
- 數字一個字一個字比，所以「10班」在「2班」前面。規格只有樣本 ID 要照大小

筆劃和萌典（教育部國語辭典）比 14 個字，全部相同：丁 2、王 4、凹 5、李 7、林 8、洪 9、張 11、郭 11、陳 11、黃 12、葉 13、臺 14、蕭 16、龔 22；其中「陳」在 Unihan 是 10。

### 刻意打破規則

一次一條，看測試變紅再放回去，做完工作區乾淨。

| #   | 改壞什麼               | 紅了幾則 |
| :-- | :--------------------- | -------: |
| 1   | 拿掉 `NULLS LAST`      |        8 |
| 2   | 資料庫的順序沒有識別碼 |       28 |
| 3   | 記憶體的順序沒有識別碼 |        8 |
| 4   | 同分的方向跟著選的方向 |        3 |
| 5   | 筆劃表少一個字         |        4 |
| 6   | 標點照來源的筆劃排     |        1 |

### 授權與映像

- 自己建的映像（`docker build backend`）裡有 `/app/app/core/data/HAN_STROKES_LICENSES.txt` 與 `han_strokes.tsv`，內容和 repo 逐位元組相同；聲明有全字庫的機關、年份、名稱、版本與授權網址，Unihan 的著作權，與 Unicode License v3 全文。在映像裡查「陳」是 11 劃
- Unicode 授權全文和今天的 <https://www.unicode.org/license.txt> 相同（不計空白）
- 全字庫的聲明和 <https://data.gov.tw/license> 附件「顯名聲明」今天的字面逐字相同，機關、年份、名稱與版本都填了

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                           | 結果 |
| :----------------- | :----------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | 兩個新檔案沒有任何任務或輸出類型的內容                             | 通過 |
| 6 測試集答案不外露 | 只差測試集的三份資料，測試集先寫或後寫，四種排序的列與總數都相同   | 通過 |
| 9 輸入             | 名單以外的七種值都是 `422`，沒有送出列表的查詢，也沒有帶回送來的值 | 通過 |

### DoD

| 項目                                                                                      | 結果                                                                                                                     |
| :---------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- |
| 這一張的 8 個測試檔，SQLite                                                               | 174 passed                                                                                                               |
| 其中碰資料庫的 3 個，PostgreSQL 16                                                        | 39 passed，0 skipped                                                                                                     |
| 沒有改到的                                                                                | `git diff origin/main...HEAD` 在 `backend/app/modules`、`frontend`、兩份 `openapi.json`、`docs/specs`、`design` 都是空的 |
| `pnpm api:sync`                                                                           | 沒有差異                                                                                                                 |
| `mypy --strict`（新檔）、`lint-imports`、`pnpm check:specs`、`openspec validate --strict` | 通過                                                                                                                     |
| migration、畫面                                                                           | 不適用，都沒有                                                                                                           |
| 全部的測試、覆蓋率、建置                                                                  | 由 PR 1453 的 CI 證明                                                                                                    |

### 待維護者確認

無。`clarification.md` 的 Q1 到 Q3 由主 session 依授權決定，維護者可覆核。

### 人工驗收步驟（留作紀錄）

沒有畫面可以看，要看順序時：

1. `cd backend && uv run python`
2. `from app.core.text_order import text_key`，再 `sorted(["陳","beta","丁","2026","林","Alpha","王"], key=text_key)`
3. 看到 `['2026', 'Alpha', 'beta', '丁', '王', '林', '陳']`
4. 刻意要試的：`sorted(["陳","郭","々","。甲"], key=text_key)`，看到「。甲、郭、陳、々」
5. 要看兩種資料庫：`uv run pytest tests/integration/test_list_sorting.py`；設 `TEST_DATABASE_URL=postgresql+asyncpg://…` 再跑一次

### 缺陷

無。

### 沒有查到的

- 沒有真的列表用它，所以從畫面到資料庫的整條路、契約的 `sort` 參數與翻頁，要等 #1371 與其他列表的單才驗得到
- 5,000 列停頓不到 100 毫秒沒有重量，機器太忙。數字是後端開發者量的，在 issue #1370：最長 79 毫秒；實際的列表若有更多同分的欄位，要自己再量
- 沒有從官網重新下載來源檔再產生筆劃表，只比了雜湊與 14 個字；開發者的 `--check` 輸出在 issue
- 罕用字與各地寫法不同的字，照全字庫的結果，沒有逐字查

### 待處理

無。
