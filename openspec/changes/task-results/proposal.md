# Proposal

## Why

任務詳情的「標記結果」只有一句「這個分頁尚未開放」。標記進度（#1258）看得到誰做到哪裡，但看不到同一筆樣本大家標得一不一樣、審核到哪一個狀態，也不能篩選或排序；審核歷程（#1531）與匯出（#1260）都要放在這張表裡。

本單（#1556）2026-12-31 由 #1258 拆出：主 session 依維護者的授權裁定，維護者可覆核。

## What Changes

- **兩層的表**：一筆樣本一列，展開是每一份作業；五顆篩選按鈕、樣本 ID 與完成時間可以排序。全部唯讀
- **分布與評分的上下界**：直接用 #1478 已經建好、審核員清單在用的那一份算法，兩頁的數字相同，寫法各自照自己的頁；補驗 04-01-S191
- **誰看得到答案**：接 #1258 的唯一出口與「自己還沒送出的那一筆」。多的是：分布也不給、看的人自己的草稿照給而不著色、別人的草稿只說是草稿
- **排序看不出測試集**：依樣本 ID 排序要多存兩個排序值，由本單自己的 migration 加在 #1338 的表，由既有的補齊指令補
- **很大的樣本**：放不下的標出來，由 `getTaskAnnotationResult` 補一筆樣本，統計仍由平台從全部的作答算；一次只算一筆，用 #1524 的名額，期限 25 秒；忙碌與沒讀到只影響那一格；補回來的版本不同就整列重讀
- **網址**：認領 `ar_` 開頭的參數
- **端點**：兩個新的讀取 `listTaskAnnotationResults`、`getTaskAnnotationResult`；`getTaskAnnotationAnswer`（#1258）加欄位

沒有 **BREAKING**。

## Capabilities

### New Capabilities

- `annotation-results`：標記結果分頁。兩層的列、完成狀態、五個篩選、兩欄排序與它看不出測試集、五種呈現方式的分布與上下界、審核狀態、兩種空狀態、`ar_` 參數、唯讀與讀取的上限

### Modified Capabilities

- `annotation-answer-access`（#1258 建）：標記結果接同一個出口；自己的草稿、整筆樣本的補讀、版本、期限與一格一頁
- `annotation-answer-format`：看的人自己的草稿以草稿的規則讀
- `task-detail`：尚未開放的分頁只剩工時紀錄；加上 `ar_` 參數
- `database-migration`：`task_item_search_text` 的兩個排序值
- `backend-code-boundaries`：讀自己草稿的資料層與算分布的程式的界線

`task-detail` 的 MODIFIED 是照 #1258 做完之後的樣子寫的；#1258 歸檔之後要再和主規格逐條對一次。

## Impact

- **後端**：`backend/app/modules/task/` 的 `router/annotation_results.py`、`service/annotation_results.py`、`repository/annotation_results.py`、`repository/annotation_answers.py`、`answer_bands.py`（新）；`service/answer_access.py`、`service/stored_answers.py`、`repository/stored_answers.py`、`result_order.py`（#1258 建）；`repository/review_viewers.py`、`answer_statistics.py`、`item_summary.py`、`service/search_texts.py`、`repository/search_texts.py`
- **資料**：一個 migration，加兩欄，可以還原；既有的列由補齊指令補
- **前端**：`frontend/src/features/task-management/task-detail/results/`（新）、`answers/`（#1258 建，本單加）、`frontend/src/lib/fixed-digits.ts`
- **執行期**：預設順序每次都要彙總全部作業，是最大的效能風險，所以最先量
- **共用層**：`frontend/src/lib/`、`taskDetail.json`，不和其他產品程式單平行做

### 依賴與合併

等 #1258 與 #1524；擋住 #1531 與 #1260。

## 驗收範圍

規格 03-03 的 24 列：S298、S301–S304、S306、S308–S310、S394–S396、S398、S484–S486、S488–S491、S514–S517。另有移交的 12 條：

| Scenario                                 | 本單驗                                | 來自         |
| :--------------------------------------- | :------------------------------------ | :----------- |
| S227、S254、S419、S492、S493、S494、S495 | 標記結果那一半                        | #1258        |
| S28、S72                                 | 兩個分頁的參數                        | #763         |
| S155                                     | 標記結果那一半；匯出 → #1260          | #764         |
| 規格 03-02 的 S254                       | 標記結果；審核員的項目內容 #1228 已驗 | #1200、#1228 |
| 規格 04-01 的 S191                       | 任務詳情那一側                        | #1478        |

S394、S395 的審核歷程與 S484 (4) 交 #1531；S254 的工時紀錄交 #771。

### 不做的事

審核歷程、審核員篩選的選項（#1531）；匯出（#1260）；改 `docs/specs/`、`design/prototype/` 與 design token。

## 需求來源

- 規格 03-03 §標記結果 第 1–20、27–47 條；§網址與畫面狀態同步 第 1–9 條；§載入中、空的與載入失敗 第 1、4–6 條；§不同螢幕寬度的呈現；Q42、Q92、Q102、Q128、Q138–Q140
- 規格 03-01 §篩選按鈕、§表頭排序；規格 04-01 §審核員的處理狀況與逐列統計 第 70、71、73 條、Q59；規格 05-03 §誰讀得到什麼
- #1258 的規劃與 `clarification.md`；`AGENTS.md` Hard Rule 5、6
