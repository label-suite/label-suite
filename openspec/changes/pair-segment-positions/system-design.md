# System Design

**本次無後端變更。** 段落只出現在瀏覽器裡的預標記與試標，後端收不到也不存任何位置。以下依程式查證：

| 查證                       | 位置                                                                                  | 結果                                                                                                                                                         |
| :------------------------- | :------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 輸出設定含不含位置         | `backend/app/modules/task/output_settings.json`、`output_settings_parts.py`           | 不含。設定欄位只有標籤、選項、數值、文字等種類；`prefill` 只宣告收哪些形狀（`spans`、`triples` 等名稱），不描述形狀裡的欄位，所以多一個 `segment` 不用改宣告 |
| 建立任務送不送資料集或位置 | `schemas/task_create.py` 的 `TaskCreateFields`                                        | 不送。只有欄位名稱與用途、總筆數、整份設定；沒有宣告的欄位會被拒絕                                                                                           |
| 輸入類型要幾個輸入欄位     | `creation_options.json`，經 `getTaskCreationOptions` 與 `getTaskSettingsOptions` 回傳 | 已有 `inputFieldCount`，兩頁都讀得到，不用加欄位                                                                                                             |
| 範例任務腳本               | `scripts/sample-tasks/`                                                               | 不受影響。答案欄位一律不設為輸出，不會被當成預標記                                                                                                           |

## 分層與類別

後端沒有新增或修改的類別，不畫 Class Diagram。前端需要的技術約定如下；元件怎麼拆見 `ui-design.md`。

### 位置的形狀

照 [ADR-006 D3](../../../docs/development/adr/006-task-config-and-answer-isolation.mdx#d3-序列標記用半開字元-offset-span)，資料集裡項目對的預標記是：

| 標記           | 資料的形狀                                               |
| :------------- | :------------------------------------------------------- |
| 範圍           | `{ "segment": 1, "start": 0, "end": 5, "label": "PER" }` |
| 三元組的每一端 | `{ "segment": 1, "start": 0, "end": 5, "text": "..." }`  |

- `segment` 從 0 起算，是**第幾個輸入欄位**：順序就是資料集欄位的順序，與預覽兩塊、項目對名稱的順序相同（都取 `columnsWithRole(..., "input")`）。
- `start`、`end` 從那一段開頭算，半開區間。
- 單一項目沒有 `segment`；資料帶了也忽略。
- 三元組兩端各有自己的 `segment`，可以不同。
- 試標的範圍在記憶體裡用同一組欄位，單一項目時 `segment` 記成 `null`。判斷相交、重複與「是不是同一個實體」都要先比 `segment`。

### 哪一層決定要不要段落

只看輸入類型的 `inputFieldCount`：大於 1 就要段落，合法的值是 0 到 `inputFieldCount - 1`。不比對 `item_pair` 這個 key，也不看輸出類型的名稱（Hard Rule 5）。

| 層                                               | 負責                                                                                                                   | 不做                                     |
| :----------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------- | :--------------------------------------- |
| Worker（`dataset/prefill-shapes.ts`）            | 讀出 `segment`：缺少或 `null` 記成 `null`；有限的數字照原值；其他記成 `"invalid"`。不因 `segment` 不合法讓整欄認不出來 | 不判斷要不要段落、不讀輸入欄位、不查長度 |
| 主執行緒接收（`dataset/prefill-check.ts`）       | 確認 Worker 回傳的形狀。它用 `exact` 比對欄位，要和 Worker 同時加上 `segment`，否則整份回傳會被當成無效                | 同上                                     |
| 帶入（`draft-prefill.ts`）                       | 從選項取 `inputFieldCount`，連同**每一個**輸入欄位的第一筆交給位置檢查                                                 | 不自己判斷合法                           |
| 位置檢查（`prefill/check-prefill-positions.ts`） | 唯一決定哪一筆不帶入的地方，純函式                                                                                     | 不認得輸入類型或輸出類型的名稱           |
| 預覽                                             | 依 `segment` 把標記畫在那一塊；新圈的範圍記下所在的塊                                                                  | 不重做檢查                               |

### 位置檢查的順序

`inputFieldCount` 大於 1 時，每一筆依序看，第一個不合的就是原因；三元組先看第一個對象再看第二個，任一端不合就整筆不帶入，只列一次。

1. `segment` 是 `null` → 原因 `missingSegment`
2. `segment` 不是 0 到 `inputFieldCount - 1` 的整數（含 `"invalid"`）→ 原因 `unknownSegment`
3. `start`、`end` 不是整數、`start` 小於 0，或 `start` 不小於 `end` → 原因 `outOfRange`
4. `end` 超過**那一段**截斷前的長度 → 原因 `outOfRange`；那一段量不出長度時只略過這一步，另一段照查

- 單一項目只做第 3、4 步，結果和現在相同。
- 被拒絕的每一筆帶：輸出欄位名稱、`segment`、`start`、`end` 與原因，不帶標籤或文字（Hard Rule 6）。
- 帶入的實體完全相同時只留第一筆（待決 2 的建議）。這件事由實體的試標在取初始值時做，不放進位置檢查，因為它看不出是哪一種輸出類型。

## 關鍵情境

四個 Scenario 只差在哪一步不合，所以只畫一張；S217（通過）、S219（段落不存在）、S223（沒記段落）是同一張圖的其他分支。流程全在瀏覽器裡，沒有 Router。

### Scenario: 項目對的預標記超出所在那一段時只拒那一筆

```mermaid
sequenceDiagram
  participant Store as 新增任務的草稿
  participant Worker as 資料集 Worker
  participant Check as 位置檢查
  participant Preview as 預覽
  Store->>Worker: 進入第二步，讀輸出欄位
  Worker-->>Store: 第一筆的預標記，含 segment、start、end
  Store->>Check: 預標記、inputFieldCount、各輸入欄位的第一筆
  loop 每一筆預標記
    alt 沒記段落（S223）
      Check->>Check: 拒絕，missingSegment
    else 段落不存在（S219）
      Check->>Check: 拒絕，unknownSegment
    else 起訖不合法或超出那一段的長度（S218）
      Check->>Check: 拒絕，outOfRange
    else 合法（S217）
      Check->>Check: 保留，段落不變
    end
  end
  Check-->>Store: 保留的與被拒絕的
  Store->>Preview: 保留的畫在各自那一段，被拒絕的列在錯誤清單
  Note over Store,Preview: 不擋「下一步」，也不送到後端
```

## 常駐文件異動

本次無常駐文件異動

`backend-modules.mdx` 只寫 `prefill` 帶形狀名稱，沒有寫位置的欄位，內容仍然正確。

## 資料模型異動

本次無資料模型異動

不需要轉換舊資料：已建立的任務沒有存位置。標記作業資料表寫入作答時的段落由 #778 處理。

## 給使用者的介面說明

本次無共用元件異動

## 權限檢查點

沒有異動。新增任務看 `task.create`，任務詳情的標記設定看 `task.detail.view` 與 `task.detail.edit`，都由後端照舊判定。

測試集答案：預標記只讀用途是「輸出」的欄位，留在建立者自己的瀏覽器裡，不送到後端，標記員到不了。

## 技術待決問題

沒有新增的問題。以下照 `system-analysis.md` 的建議寫，維護者的決定不同時要回來改：

| 待決 | 本文件照建議寫的地方                                                   |
| :--- | :--------------------------------------------------------------------- |
| 2    | 實體辨識與整合預覽裡，完全相同的實體只留一筆                           |
| 3    | 選對象時只在同一個 `segment` 裡找實體                                  |
| 4    | 三種原因分開；字由前端依原因對到文案                                   |
| 6    | 空值算沒記；其他不合法的值算段落不存在，`"0"` 不轉成數字；單一項目忽略 |

## 驗證方式

- `git diff origin/main...HEAD -- backend/ docs/diagrams/` 沒有輸出。
- 重新匯出的 `openapi.json` 與前端產生的 client 沒有 diff。
