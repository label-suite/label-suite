# Proposal

## Why

標記員送出一筆之後，平台替他找下一筆還沒送出的。現在沿著清單一筆一筆找，200,000 筆只剩最後一筆時要一秒以上。#1317 當時接受了它；本單讓它變快。

## What Changes

- 每一個標記名額記著自己還等不等著送出、排在清單第幾個；送出或排除就清空，配一個只收還沒送出的索引
- 時間上限由 2 秒改成 0.1 秒（200,000 筆、50 位成員）
- 既有的任務由 migration 補上，兩種資料庫都可升可降

找到的是哪一筆不變。沒有 **BREAKING**、沒有契約或畫面的異動。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `annotation-submission`：「送出後說得出下一筆」的時間上限與「做的事不隨清單變長」
- `database-migration`：新增標記名額的位置可升可降

## Impact

- **後端**：`backend/app/modules/task/` 的 `models/assignments.py`、`repository/publications.py`、`repository/annotation_writes.py`、`repository/annotator_share.py`、`service/publication.py`
- **資料**：`task_annotation_assignment` 加一欄與一個部分索引，一個 migration
- **測試與工具**：`backend/tests/support/` 的準備資料、`e2e/shared/task_db.py`、`scripts/measure-annotation-reads.mjs`
- **角色與權限**：不變。**任務設定驅動**：不看輸出類型。**測試集答案**：不讀答案與切分
- **常駐文件**：`backend-modules.mdx`、`data-table-dictionary.mdx` 與 ER 已標為規劃

### 依賴與先後

- #1319 先合併，本單才開始寫程式
- #1258 也改這張表：後做的那一張重接 migration，並維護這個位置

### 引用的需求來源

規格 04-02 §提交之後往哪 第 1、2 條、Q33；規格 03-03 §資料欄位；#1317 `clarification.md` Q12；issue #1483。
