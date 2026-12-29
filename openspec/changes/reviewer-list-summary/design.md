# Design

## Context

#1478 給了審核員的列，#1229 讓單位的狀態真的會變，也已經有「可處理」的推導。本單補上任務層級：摘要、還沒有人送出的樣本與快速審核。大部分是把既有的數字接到同一個地方。做法在 `system-design.md`（下稱 sd），欄位在 `api-contract.md`，畫面在 `ui-design.md`（下稱 ui）。

## Goals / Non-Goals

**Goals:**

- 30 條驗收標準，扣掉 S159（#1350）與 S144、S158 在儀表板的那一半（#736）
- 個數、「全部送出」、「可處理」、IAA 的判斷與摘要的句子各只有一份
- 200,000 筆在上限內，通用的計畫也是
- #1478 可以發版（#1229、#1350、#1259 自己的限制照舊）

**Non-Goals:**

- 儀表板與挑任務卡片上的摘要（#736；本單只拿掉那張卡上空的進度條）；仲裁（#1350）；新的索引、migration、共用元件、token

## Decisions

### D1 審核員自己的三個端點

sd S1；`api-contract.md` §端點總覽。標記員的讀取不准碰到整次執行的計數，由靜態檢查守住，所以卡片多讀一次而不是放寬檢查。

- **放棄**：在 `getAnnotationTask` 加審核員的欄位
- **代價**：卡片要等兩個讀取；任一個失敗都當成卡片失敗

### D2 可處理的推導搬出來共用

sd S2、§快速審核。條件與順序是 #1229 的，本單只把「一個快照裡讀個數與下一個、組成回應」搬到 `ReviewActionableReader`。#1350 只改 `reviewer_share.py` 一處，三個呼叫端一起變。

- **放棄**：前端用清單的第一列。清單有篩選與分頁，而且列是載入時的

### D3 個數扣掉被排除的

sd S3、§單位的個數。`state_counts` 的說明本來就這樣寫，現在還沒有會用到的動作；摘要和清單要一致，所以在這裡改對，回合完成與結案跟著對。

- **放棄**：只在摘要扣。完成的判斷會等一個已經不在的單位

### D4 每次都確認單位沒有缺，再說有沒有完成

sd S4、§缺了審核單位、§徽章「已完成」；規格 Q62。`slot_counts` 每次都讀：已送出的比單位多就是 `500`，用的是回合完成檢查那一條；同一個結果再用來判斷有沒有送齊。它的查法由 #1229 改好（`70f6bb1b0`），本單只用。

- **放棄**：全部定稿才問。唯一的單位不見時沒有人發現；剩下的都定稿時會誤寫「已完成」
- **代價**：每次讀摘要都走一次整次執行的名額；三個時間點都量

### D5 尚未送出的筆數用減的

sd S5、§尚未送出的樣本。剛發布時幾乎每一筆都算，逐筆問最貴。三項都從這次執行出發，排除表只以名額的鍵查，不隨別的任務變大。一則測試拿逐筆問的結果比。

- **放棄**：從排除表出發。它收著所有任務的排除，沒有執行可以篩選

### D6 一頁入口用一般的分頁

`api-contract.md` §listUnsubmittedItems。兩頁之間有人送出時可能跳過一筆，重新整理就補回來。

- **放棄**：帶上一頁最後一筆當起點。多一種分頁的寫法，換來的只是少跳一筆

### D7 句子與連結放在共用層

ui §元件樹；規格 02-01 第 5 條要兩頁同一個字串，而 `features/` 不能互相匯入。`frontend/src/lib/review-summary.ts` 組句子，`frontend/src/lib/annotation-address.ts` 組快速審核的去處，字在 `common`。#736 直接用。

- **放棄**：先放在標記的 feature，#736 再搬。搬的時候字與測試都要再改一次

### D8 IAA 的寫法由平台決定種類

sd S6、§IAA；`clarification.md` Q3。平台回 `value`、`passed`、`unavailable` 或 `null`，畫面不數輸出類型。兩位小數的進位和任務詳情相同（`Intl.NumberFormat`）。

### D9 按下去才推導，不快取

ui §快速審核。畫面載入時的結果可能已經被別人處理掉。推導到打開之間又變了，由工作區照自己的規則說明。

### D10 卡片只有一份 DOM，寬窄用格線排

ui §卡片裡的順序。`TaskSummaryLayout` 多一格 `note`，排在動作之後；並排時以格線放回左半。

- **放棄**：CSS 的 `order`，看到的順序和 Tab 不同；依寬度掛載不同的 DOM，改變視窗寬度時會丟掉焦點
- **代價**：並排時 Tab 先到「快速審核」，再到左半的入口

### D11 通知走標記工作區的那一條路

ui §讀取失敗的通知。用 `workspaceNotify(showToast)`，位置 `top-center` 只在那裡決定。

- **放棄**：替共用的 toast 加右上角。多一個只有這裡用的位置

### D12 數字和它的回合在同一個回應

sd S8；`api-contract.md` §是不是同一次執行；ui §兩個回應不是同一次執行。卡片的輪次、回合與數字都由摘要畫；入口與清單的列以 `runId` 和摘要比對，不同就重讀。

- **放棄**：三個讀取併成一個端點。清單會跟著每一次換頁重數整次執行
- **代價**：`listReviewUnits` 多一個欄位
- 標記員的卡片與清單也是兩個請求，但卡片的數字與輪次、回合本來就在同一個回應；列可能是另一個回合的。那是既有的行為，不在本單改，另外回報

### D13 契約、後端、前端、E2E 依序

同一個 worktree 只有一位開發者；兩次 Codex 審查是關卡。

## 和其他單的重疊

| 單                   | 重疊的檔案                                                                                                                                                                                           | 怎麼排                                                                                          |
| :------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------- |
| #1229 送出審核       | `service/review_submission.py`、`repository/reviewer_share.py`（只用）、`src/app/annotation-list-page*.test.tsx`、`frontend/src/features/annotation/annotation-workspace/review/` 的定稿卡（只比字） | **它整張先合併**，沒有就不開工                                                                  |
| #1258 標記進度與結果 | `repository/review_units.py`；下方的登記檔。`slot_counts` 本單只用                                                                                                                                   | 誰先都可以，**不能同時做**。後做的留著對方的改動；它在 `slot_counts` 加的 `excluded` 不影響本單 |
| #1350 爭議與仲裁     | `repository/reviewer_share.py`、`service/review_progress.py`（本單只抽出 `require_every_unit`）；S159                                                                                                | 在本單之後；重跑 `IT/test_review_quick_entry.py`                                                |
| #1259 負責人裁定     | 排除已送出的名額                                                                                                                                                                                     | 在本單之後；個數已經會扣                                                                        |
| #736 儀表板區塊      | `ReviewSummaryReader`、`lib/review-summary.ts`、`lib/annotation-address.ts`                                                                                                                          | 在本單之後；另做一次讀多個任務的端點與量測、挑任務的審核員卡片的摘要與進度條（Q1、W4）          |

共用的登記檔：`critical-coverage.json`、`scenario-ledger.json`、`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`frontend/src/api/generated/`、`BT/support/leak_calls.py`、`leak_scene.py`、`volume_cases.py`、`annotation_volume.py`、`scripts/measure-annotation-reads.mjs`、各層的 `__init__.py`、三份常駐文件、`CHANGELOG.md`。後合併的重新產生契約，清單兩邊都留。

共用層：後端 `app/core/` 不改；前端 `lib/` 兩個檔案，`components/` 不改。

## Risks / Trade-offs

- **維護者看過畫面之後改答案** → `clarification.md` 每一題都寫了改哪裡；第一個 task 核對
- **SQLite 每次都數 600,000 個名額，接近上限** → 後端做完就先量，超過停下回報，不存計數
- **#1229 合併前還會改** → 第一個 task 逐項核對用到的函式與 schema
- **已知限制：PostgreSQL 還沒有統計時，最大的試標讀摘要會超過 5 秒**（`clarification.md` Q7）。600,000 個名額、只剩最後 20 筆或全部定稿時量到最慢 7.60 秒，答案正確，只是慢。剛發布時不會（1.14 秒）。平常遇不到，因為那麼多列寫進去之前，表早已符合 autovacuum 再收統計的條件，通常已經收過；PostgreSQL 不保證時間。別的任務的列有這次執行的十倍以上時，可能一直不符合條件，見 sd §花多少
- **已知限制：`slot_counts` 在通用的計畫下會把別的任務的排除走過一遍**（`clarification.md` Q8）。別的任務有 600,000 個時約多 0.1 秒；測試只准這一句、這一張表、一遍
- **`state_counts` 少算讓回合提早結束** → 只扣被排除的名額；「有送出卻沒有單位時不當成沒有」照舊會失敗

## Migration Plan

1. 沒有資料庫遷移
2. 先換後端再換前端；舊前端配新後端可以，審核員的卡片照舊沒有數字
3. 回滾：前後端一起換回，沒有資料要還原
4. `CHANGELOG.md` 只拿掉「Do not release before #1479 is in」；等 #1350、#1259 的那一條留著
