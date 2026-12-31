# Proposal

## Why

審核員的標記清單會另外補讀很大的答案，一個行程一次只算一筆，其他人排隊。排隊沒有期限，而瀏覽器 30 秒就放棄：幾位審核員同時打開答案很大的任務時，排在後面的人看到整張清單「載入失敗」（#1524）。標記結果（#1258）會共用同一個位置，不先修會更常發生。

## What Changes

- **期限**：補讀一筆在授權通過之後，於從收到請求起 25 秒剩下的時間內一定回答（`rollback` 自己卡住時例外），其中最多排隊 5 秒；輪不到回 `503 TASK_ANNOTATION_ANSWERS_BUSY`
- **離開就讓位**：讀的人換頁、關掉或逾時，還沒開始的不讀，已經開始的在要下一份作答之前停下，算到一半的那一步做完才讓出位置，所以不會有兩筆同時在算
- **只影響那一筆**：忙碌時那一筆寫明並自動再試，6 次都不行或讀取失敗才給「重試」；其他列照常，不再換掉整張清單
- **同一筆有好幾列**：那一句與「重試」只在第一列；沒讀到時統計是「—」
- **兩頁共用**：後端的位置與期限、前端的再試與兩種字，都做成 #1258 直接用得到的檔案

沒有 **BREAKING**，沒有遷移。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `review-unit-list`：「很大的答案不擋住清單，也不寫錯的統計」的補讀失敗改成只影響那一筆；另加期限、離開讓位與畫面怎麼說三條

## Impact

- **後端**：`backend/app/modules/task/` 的 `service/item_places.py`、`service/review_item.py`（新）、`service/review_list.py`、`service/review_list_answers.py`、`router/review_list.py`、`router/common.py`、`router/exports.py`（只搬一個常數）、`errors.py`；`backend/app/main.py`；`backend/app/i18n/`
- **前端共用層**：`frontend/src/lib/busy-retry.ts`、`frontend/src/components/large-answer/`、`frontend/src/lib/i18n/locales/{zh-TW,en}/common.json`。因此不和其他產品程式單平行做
- **前端功能**：`frontend/src/features/annotation/annotation-list/review/`
- **契約檔**：`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`frontend/src/api/generated/`
- **量測**：`scripts/measure-annotation-reads.mjs` 的 `review-large`，新的兩項放 `scripts/large-answer-reads.mjs`
- **角色與權限**：不變

### 依賴與合併

- 在 #1259 之後：同一個模組、同一份契約檔與量測腳本。#1479、#1525、#1350、#1517、#1483 都已合併
- 擋住 #1258。它要用的名稱：`ItemPlaces.run`、`ItemPlace.check`、`ReaderLeftError`、`CLIENT_LEFT`、`RequestStart`、`TaskAnnotationAnswersBusyError`、`app.state.item_places`、`readWhenFree`、`LARGE_ANSWER_TIMEOUT_MS`、`BusyNote`、`UnreadNote`

## 驗收範圍

規格 04-01 的 S238（既有，#1478 已結清，本單不能弄壞）。新的行為由 #1525 在規格頁補兩列（`clarification.md` Q1），共 3 列：S238、S243、S244。

## 需求來源

- 規格 04-01 §審核員的處理狀況與逐列統計 第 69 條、§卡控機制、§邊界情況、Q68、Q73
- [維護者裁定 2026-12-29](https://github.com/label-suite/label-suite/issues/1524)；#1258 的 V22、V27
- `backend-agent-rules`、`frontend-agent-rules` F1、F5、F9
