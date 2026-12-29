# Tasks

依據：行為看 `specs/`，選擇看 [design.md](./design.md)（下稱 D），做法看 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)（下稱 ac），畫面看 [ui-design.md](./ui-design.md)（下稱 ui），預設看 [clarification.md](./clarification.md)（A-n）。

## 怎麼分工

| 線   | 群組   | 只改這些                                                                                                    | 什麼時候開始       |
| :--- | :----- | :---------------------------------------------------------------------------------------------------------- | :----------------- |
| 後端 | 1      | 契約：`backend/`、`openapi.json`、`frontend/src/api/generated/`                                             | #1228 合併之後     |
| 後端 | 2 到 4 | `backend/`、`docs/diagrams/`（`frontend-routes.mdx` 除外）、`scripts/`、`critical-coverage.json` 的後端清單 | 依序               |
|      | 5      | 關卡，不改功能                                                                                              | 群組 4 之後        |
| 前端 | 6      | `frontend/src/`（`api/generated/` 除外）、`frontend-routes.mdx`                                             | 5.1 通過之後，依序 |
|      | 7      | 關卡，不改功能                                                                                              | 群組 6 之後        |
| 前端 | 8      | `e2e/`、本 change 的 `style-map.json` 與 `ui-design.md` 的數值                                              | 7.1 通過之後       |
|      | 9      | 只檢查與併入                                                                                                | 全部完成後         |

一個 worktree，**同時只有一位**，照編號做。以路徑 `git add`，不用 `git stash`、`--amend`。每個 task 的檢查通過就提交一次。前端發現契約要改時停下來，由後端改完、提交，前端再接。

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`，`AL/` 是 `frontend/src/features/annotation/annotation-list/`，`APP/` 是 `frontend/src/app/`。語言檔在 `frontend/src/lib/i18n/locales/{zh-TW,en}/`
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作
- **編號**：寫在測試標題的開頭（`[04-01-S<n>]`），一個編號只由一個 task 的一則測試主責，見最後的對照表；補充的測試只寫 Scenario 名稱
- **兩輪**：`cd backend && uv run pytest -n 2 <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest -n 2 <檔案>`（本機 `docker run postgres:16`，用自己的埠），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- **前端測試**：`cd frontend && pnpm exec vitest run --maxWorkers=2 <檔案>`
- **標記員沒有變**：改到共用檔案的 task 另跑標記員那一側的測試，斷言一條都不改：後端 `IT/test_annotation_item*.py`、`BT/lint/test_annotation_list_readers.py`；前端 `src/features/annotation/annotation-list` 與 `src/app/annotation-list-page*.test.tsx`
- **契約零差異**：`pnpm api:sync` 之後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出
- **E2E 用自己的埠，一次一個檔案**：`E2E_BASE_URL=http://localhost:5378 E2E_API_URL=http://localhost:8378 pnpm --filter e2e exec playwright test --trace=off <檔案>`
- **完整的測試只在 CI 跑**。本機只跑 task 列出的檔案
- 讀內容的檔案寫好的那個 task 就加進 `critical-coverage.json` 的 `answer-isolation`；假資料的記號用 `CANARY-` 開頭

## 1. 契約先定

- [x] 1.1 併入最新的 `origin/main`，確認 #1228 已在裡面，沒有就停下。逐項核對並把「相同／不同」寫進 issue #1478，**不同就停下回報**：(1) 維護者對 #1477 兩題的回答和 A-1、A-2 是否相同，不同就照該表的「只改這一處」改本 change；(2) `ReviewerShareRepository._parts`、`review_units`、`unit_state`、`ReviewViewerReader`、`own_open_items`、`review_branch`、`annotator_names`、`ReviewAnnotatorData`、`REVIEW_OWN_ITEM_PENDING`、前端的 `annotatorName`、`OwnAnnotationFirst` 都還在；(3) #1258 有沒有先建 `TK/answer_statistics.py`、`answer_names.py`，有就改用那一份，2.1 只補它沒有的測試；(4) #1229 有沒有先合併，`reviewer_share.py` 以它的為底；(5) 規格的 60 列沒有改寫；`specs/` 的 MODIFIED 與 REMOVED 和 `openspec/specs/` 逐條比，只差本單改的字。驗證：`pnpm check:specs && pnpm check:er`；`pnpm exec openspec validate reviewer-list-rows --strict` [@backend-developer]
- [x] 1.2 兩個端點與欄位：`TK/schemas/review_list.py`、`TK/router/review_list.py`（`list_review_units`、`get_review_item`，用 `ReviewGrant`；`search`、`timeZone` 的檢查沿用 `router/annotation_list.py` 那一段，搬到 `router/common.py` 共用）、`TK/service/review_list.py` 的骨架：清單先回空的一頁、補讀先丟 `NotFoundError`。先寫失敗的 `BT/unit/task/test_review_list_schemas.py`（欄位名單、可不可以是空值）與 `IT/test_review_list_access.py`：「每一種身分讀審核員的清單」、`422` 的每一種、標頭；兩個操作登記進 `BT/support/leak_calls.py`、`leak_scene.py` 與 `BT/unit/test_leak_scan_rules.py`。驗證：以上兩輪；`BT/integration/test_dataset_leak_scan.py` 兩輪；`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_components.py tests/unit/test_openapi_tags.py`；標記員沒有變；「後端檢查」（ac；D1；等 1.1） [@backend-developer]
- [x] 1.3 重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：契約零差異；`operationId` 是 `listReviewUnits`、`getReviewItem`；`pnpm --filter frontend typecheck`（等 1.2） [@backend-developer]

## 2. 後端：純函式

- [x] 2.1 `TK/answer_names.py` 與 `TK/answer_statistics.py`，照 sd §標記分布統計 與 #1258 `system-design.md` 的同名一節，**不寫 `band_of`**；#1258 已經建好就沿用。先寫失敗的 `BT/unit/task/test_answer_names.py`（階層路徑、兩個同名而不同節點、單一標籤原樣、找不到就失敗）與 `BT/unit/task/test_answer_statistics.py`：五種呈現方式、母體標準差、同次數的順序、無法判定不計入、只有一位、關係依名稱合計等於逐種相加、超過分份的門檻時結果相同（門檻可注入，測試用很小的數）、`probe_output` 五種各跑一次。**計數不留關係的文字**：每一筆關係只留 10 位元組的摘要，依加入的順序排在一起，讀完才數，超過 200,000 筆時依摘要分成幾份數（理由與實測見 sd §標記分布統計）；`BT/lint/test_answer_reader_only.py`：兩個檔案不匯入 `service/`、`repository/`、`schemas/` 與資料庫，附會失敗的反例。驗證：以上；「後端檢查」（D4；等 1.3） [@backend-developer]
- [x] 2.2 `TK/answer_excerpt.py` 與 `TK/answer_tones.py`。先寫失敗的 `BT/unit/task/test_answer_excerpt.py`：每一種呈現方式與它的分段、「詞與關係一行一個」的五種（18、18、18 個字元時第三個取前 4 個加「…」；20、20、20 個時第二個後面接「…」，沒有第三個）、40 個碼位算各段的總和、階層路徑、一個與好幾個維度、40 與 41 個碼位、表情符號、半個代理字元、5 MiB 的作答不組出整段、`probe_output`；`BT/unit/task/test_answer_tones.py`：3 與 5 都是 `within`、1、1、5 是 `over_one`、1、5、5、5 是 `over_one_and_half`、全部 0.1 是 `within`、剛好 1 與 1.5 倍、取最嚴重的維度、無法判定是 `None`。驗證：以上；「後端檢查」（D4、D5；等 2.1） [@backend-developer]
- [x] 2.3 `TK/search_rules.py` 加 `unit_state_names`、`annotator_words`，`RowRule.of` 多收狀態的字。先寫失敗的 `BT/unit/task/test_search_rules.py` 增補：三種狀態的整句字、兩種語言、英文 `finalized` 同時找到兩種、姓名與短碼、已刪除、`with_code=False`。標記員的斷言不改。驗證：該檔；`BT/contracts/test_list_labels.py` 不改也通過；「後端檢查」（D8；A-1；等 2.2） [@backend-developer]

## 3. 後端：讀取

- [x] 3.1 哪些列與動作：`TK/repository/reviewer_share.py` 的 `state`、`count`、`within_share`；`TK/service/review_viewer.py` 的 `branches`；`TK/repository/review_list_answers.py` 的 `slots`（沒有內容）；`TK/service/review_list.py` 組出 `review` 以外的欄位與 `unitCount`。先寫失敗的 `IT/test_review_list.py`：`[04-01-S116]`、`[04-01-S117]`、`[04-01-S174]`、`[04-01-S175]`、`[04-01-S176]`、`[04-01-S177]`、`[04-01-S179]`、`[04-01-S182]`、`[04-01-S233]`、`[04-02-S469]`、「選一個狀態只剩那幾列」「審核員沒有任何單位」；`IT/test_review_list_actions.py`：`[04-01-S126]` 到 `[04-01-S129]`、`[04-01-S132]`。驗證：以上與 `IT/test_reviewer_share.py`、`test_review_workspace_units.py`、`test_review_viewer.py`（斷言不改）兩輪；「後端檢查」（D2；等 2.3） [@backend-developer]
- [x] 3.2 答案、統計與「還沒送出」，**同一次提交**，分支上不出現沒有這條規則的版本：`TK/repository/review_list_answers.py` 的 `submitted`、`TK/service/review_list_answers.py`、`review` 的 `results`、`statistics`。先寫失敗的 `IT/test_review_list_own_pending.py`：「自己沒送出就先不能審那一筆」的平台那一半、「換掉別人的答案，回應逐字相同」（比對前不排序，並比對送到資料庫的句子）「送出之後照常」；`IT/test_review_list_answers.py`：`[04-01-S119]`、`[04-01-S120]`、`[04-01-S191]`、`[04-01-S192]`、`[04-01-S203]`、`[04-01-S230]`、「標籤很多時只列十個」、「分布統計依次數排序」第二種與「詞與關係一行一個」第四、五種的平台那一半、「平台名單以外的輸出類型也畫得出來」、存著的資料壞了是 `500` 而 log 只有識別碼。`BT/lint/test_review_list_readers.py`：「審核清單的越界都被擋下」；`BT/lint/test_annotation_list_readers.py` 的 `REVIEW` 加本單的檔案。`critical-coverage.json` 的 `answer-isolation` 加讀內容的檔案。驗證：以上兩輪；`BT/lint/test_answer_isolation_paths.py`；「後端檢查」（D3、D5；等 3.1） [@backend-developer]
- [x] 3.3 最後動作與累計耗時，只經 `HistoryReader.activity`，照自己那一頁的順序取值。先寫失敗的 `IT/test_review_list_activity.py`：`[04-01-S60]`、`[04-01-S150]`、`[04-01-S232]` 的前兩種、沒有事件時是 `null`、一段耗時都沒有時是 `unknown`（A-3）、一頁 100 列只問一次。`history_reader.py` 不改。驗證：該檔與 `BT/lint/test_history_access.py` 兩輪；「後端檢查」（A-2；等 3.2） [@backend-developer]
- [x] 3.4 搜尋：`TK/repository/reviewer_search.py`、`TK/service/review_list_search.py`；`TK/repository/search_texts.py` 比對文字的兩個方法改成模組函式。先寫失敗的 `IT/test_review_list_search.py`：`[04-01-S196]`、`[04-01-S206]`、`[04-01-S226]`、`[04-01-S236]`、「同名的人不在我的清單上也算」「離開的成員不讓搜尋變慢」「審核員清單的搜尋加篩選翻完每一頁」、完成時間在兩個時區、列號、搜不到答案與統計的數字、少一筆備妥的字是 `500` 而且 log 有指令、自己還沒送出的列照樣搜得到。`BT/contracts/test_list_labels.py` 加三個狀態的整句字與「已刪除的使用者」（前端的字在 6.1 加，這裡先比既有的 `review.state`、`review.pill.finalized`、`review.deleted`）。驗證：以上與 `IT/test_annotation_item_search.py`（不改）兩輪；標記員沒有變；「後端檢查」（D8；等 3.3） [@backend-developer]
- [x] 3.5 放不下的作答：一頁 8 MiB 的上限、`answersDeferred`、`getReviewItem`、一個行程一次一筆。先寫失敗的 `IT/test_review_list_large.py`：「答案很大的那幾筆先顯示載入中」平台那一半（標了的那一筆沒有一部分的統計，其他欄位與其他筆照常）、「放不下的樣本隨後補上」平台那一半（補到的和直接算的相同）、「一般的任務只有一個請求」、「關係全都不同時記憶體不變大」：一筆 20 份各 5 MiB、每一筆關係都不同，在限制記憶體的子行程（`RLIMIT_AS`，只在 Linux 跑），20 份的高點比 2 份多不到 20 MB；`IT/test_review_list_access.py` 加「補讀別人的樣本找不到」；`IT/test_review_list_own_pending.py` 加「那一筆的補讀一樣被擋」。驗證：以上兩輪；契約零差異；「後端檢查」（D6；等 3.4） [@backend-developer]

## 4. 後端：證明、量測與文件

- [x] 4.1 不外露：先寫失敗的 `IT/test_review_list_isolation.py`：「標記員拿不到審核員的清單」「審核員的清單找不到不該說的」「只差答案與切分的資料集清單相同」，兩種語言，本文、標頭與紀錄檔，另有一則常駐的反例證明比對抓得到差異；`IT/test_annotation_list_isolation.py` 的「哪一個角色都看不出測試集」把審核員那一種改讀 `listReviewUnits`。驗證：以上與 `BT/integration/test_dataset_leak_scan.py` 兩輪；「後端檢查」（等 3.5） [@backend-developer]
- [x] 4.2 走過的列：先寫失敗的 `IT/test_review_list_volume.py`，照 `IT/test_review_volume.py` 與 `BT/support/query_plans.py`：「統計還不認得的執行不會每一個單位走一遍」，清單、每一種狀態、搜尋一個詞與一位標記員、補讀；另對試標每筆三份做一次。把任何一句改回合併時會紅，不提交，寫在提交說明。驗證：該檔與 `IT/test_review_volume.py` 兩輪（D7；等 4.1） [@backend-developer]
- [x] 4.3 **量**（A-9）。`BT/support/review_run_volume.py` 收每筆幾位標記員；`BT/support/volume_cases.py`、`annotation_volume.py` 與 `scripts/measure-annotation-reads.mjs` 加「最大的審核清單在上限內」的三種資料與讀取，另一種多 5,000 位離開的標記員，並讓 PostgreSQL 量統計前後；先在 `scripts/tests/measure-annotation-reads.test.mjs` 寫失敗的判斷。主機閒置時才量（平均負載高於核心數的一半就不量），兩種資料庫各三次、取最高，數字寫進 sd §花多少。**超過上限就停下回報**，不加索引、不改上限。驗證：`pnpm test:scripts`；`node scripts/measure-annotation-reads.mjs` 兩種資料庫的結束碼都是 0（D7；等 4.2） [@backend-developer]
- [x] 4.4 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`（§04-01 審核員的清單、§標記歷程 說已經有頁面用讀取出口）、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉本單的「規劃中」；改 `service/annotation_items.py`、`annotation_tasks.py`、`repository/reviewer_share.py` 說明裡過時的 #776、#1478；`CHANGELOG.md` 的升版事項寫「#1479 之前不要發版」（A-8）。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；契約零差異；`BT/integration/test_exported_document.py`；`git grep -n '#776' backend/app` 沒有輸出（等 4.3） [@backend-developer]

## 5. 關卡：後端完成

- [x] 5.1 併入最新的 `origin/main`，跑「後端檢查」、契約零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`，推上草稿 PR，CI 全部 `success`，`answer-isolation` 不低於 90%。再由主 session 以 `codex exec` 審查，特別看：自己還沒送出的那幾筆有沒有任何一條路（篩選、搜尋、筆數、順序、`answersDeferred`、時間、紀錄檔）說得出別人的答案；讀作答之前是不是已經扣掉；和左欄的條件是不是同一份；統計有沒有算到草稿或排除的；短碼會不會說出別的單位；標記員的句子與計畫有沒有變。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 6**（[CI 37 項全部通過](https://github.com/label-suite/label-suite/actions/runs/52468297902)（`59a997a66`）；Codex 後端審查沒有未解決的 Critical 或 High） [@backend-developer]

## 6. 前端

- [x] 6.1 字與網址：`frontend/src/lib/annotation-address.ts` 認得審核員的三個狀態，其他值拿掉；`annotationList` 語言檔加 ui §字面 與原型的字；`AL/review/review-state-word.ts`、`review-state-pill.tsx`。先寫失敗的 `src/lib/annotation-address.test.ts` 增補與 `AL/review/review-state-pill.test.tsx`：`[04-01-S146]`、`[04-01-S148]`；`backend/tests/contracts/test_list_labels.py` 改比這裡真的用的字。驗證：以上；`cd backend && uv run pytest tests/contracts/test_list_labels.py`；`src/lib/i18n`；「前端檢查」（等 5.1） [@frontend-developer]
- [x] 6.2 表格與讀取：`AL/annotation-table.tsx` 的欄位由外面給；`AL/review/review-columns.ts`、`review-table-skeleton.tsx`、`review-row.tsx`、`review-action.tsx`、`use-review-list.ts`；`AL/annotation-list-area.ts`、`use-annotation-list.ts`、`use-annotation-list-params.ts`、`annotation-list-cache.ts`、`annotation-list-card.tsx`（拿掉 `ReviewerBlock`）、`annotation-list-view.tsx`（篩選列與說明的位置）、`annotation-toolbar.tsx`（兩個名稱）。先寫失敗的 `AL/review/review-row.test.tsx`：`[04-01-S118]`、`[04-01-S122]` 到 `[04-01-S125]`、`[04-01-S130]`、「自己沒送出就先不能審那一筆」的元件那一半、選取文字時不換頁、同名與已刪除的姓名；`APP/annotation-list-page.reviewer.test.tsx`：`[04-01-S121]`、`[04-01-S147]`、「審核員打開清單」「有列時說明不換掉清單」「審核員沒有任何單位」、兩種空的、失敗與重試、換頁時留著舊的列、離開頁籤時丟掉快取。原本斷言審核員清單是空的測試照 delta 改。驗證：以上；標記員沒有變；「前端檢查」（D9；等 6.1） [@frontend-developer]
- [x] 6.3 答案與處理狀況：`AL/review/result-tags.tsx`、`distribution.tsx`、`distribution-text.ts`、`lead-time.tsx`；`features/annotation/last-activity.tsx` 收得到第三行。先寫失敗的 `AL/review/result-tags.test.tsx`：`[04-01-S151]` 到 `[04-01-S153]`、`[04-01-S155]` 到 `[04-01-S157]`、`[04-01-S231]`、`[04-01-S234]`、`[04-01-S235]`；`AL/review/distribution-text.test.ts`：`[04-01-S154]`（兩種）、`[04-01-S200]` 到 `[04-01-S202]`、`hasMore`、都空的、`×N` 和名稱的結尾綁在一起；`AL/review/lead-time.test.tsx`：`[04-01-S149]`、`2 分 25 秒`、`2m 05s`、未知、「三種列不顯示累計耗時」前兩種沒有那一行；`result-tags.test.tsx` 加 `[04-01-S237]`（五種；靠左、內距 8px、間隔 6px；只有一個值的標籤維持置中）；`AL/review/review-row.test.tsx` 加 `[04-01-S109]`、`[04-01-S110]`。驗證：以上；`src/features/annotation/last-activity.test.tsx`、`history-action-pill.test.tsx` 不改；「前端檢查」（等 6.2） [@frontend-developer]
- [x] 6.4 補讀：`AL/review/use-deferred-results.ts`，一次一筆，照列的順序。先寫失敗的 `AL/review/use-deferred-results.test.tsx`：「答案很大的那幾筆先顯示載入中」元件那一半、「放不下的樣本隨後補上」、「一般的任務只有一個請求」、骨架的形狀照 ui §九欄、換頁時停掉、`409` 與 `404` 重讀清單一次、失敗時是既有的失敗畫面。驗證：該檔；標記員沒有變；「前端檢查」（D6；等 6.3） [@frontend-developer]
- [x] 6.5 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉本單的「規劃」；改 `AL/`、`src/lib/annotation-address.ts` 說明裡過時的 #776。驗證：`pnpm check:specs`；`git grep -n '#776' frontend/src` 只剩 #1479 還沒做的任務資訊卡；契約零差異（等 6.4） [@frontend-developer]

## 7. 關卡：前端完成

- [x] 7.1 併入最新的 `origin/main`，「前端檢查」、契約零差異、`pnpm check:specs`；CI 全部 `success`。主 session 以 `codex exec` 審查群組 6，特別看：`review` 是 `null` 時有沒有任何地方寫成「（無）」；切換角色、任務與語言時會不會看到別的清單的列；補讀失敗與過期；鍵盤與讀螢幕；標記員的畫面有沒有變；主控台有沒有內容。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 8**（[CI 37 項全部通過](https://github.com/label-suite/label-suite/actions/runs/52468297902)（`59a997a66`）；Codex 前端審查沒有未解決的 Critical 或 High） [@frontend-developer]

## 8. E2E 與畫面

- [x] 8.1 新增 `e2e/annotation/annotation-review-list.spec.ts`，資料由 `e2e/shared/task_db.py`、`annotation-work.ts` 準備：`[04-01-S131]`、`[04-01-S199]`、`[04-01-S204]`、`[04-01-S217]`（兩種、兩種語言，之後他送出自己的標記，那一列就照常）、`[04-01-S238]`（還沒讀完時看那一列，讀完之後換上）、從工作區回來仍在同一個篩選與頁次、比對清單與工作區左欄的列。驗證：以自己的埠、`--repeat-each=3`；`pnpm --filter e2e test:static`（等 7.1） [@frontend-developer]
- [x] 8.2 新增 `e2e/annotation/annotation-review-list-layout.spec.ts`：「九欄在桌面放得下」1440、1024、768、375，中文與英文，淺色與深色，含同名、已刪除、長的姓名、兩種維度的統計、三種狀態、實體與關係、補讀中與停用的列；量每一欄的寬度照 ui §九欄，狀態與原因沒有一行只剩一個字，很長的關係名稱也不讓「×N」自成一行，英文較長的動作徽章最多兩行，補讀中的列高和一般的列相差不到 16px。驗證：同 8.1（等 8.1） [@frontend-developer]
- [x] 8.3 校正 `style-map.json` 的前端網址、步驟與 selector，啟動自己的前後端，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/reviewer-list-rows/style-map.json --frontend <網址>`，除了 ui 的例外表沒有其他差異；其餘照 ui §版面與控制項對照 逐條看。驗證：結束碼 0，回報輸出（等 8.2） [@frontend-developer]

## 9. 收尾

- [x] 9.1 併入最新的 `origin/main`，照 D §和其他單的重疊 逐列對齊；MODIFIED 的條文和主規格逐條比。本機執行並回報摘要：「後端檢查」、契約零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 04-01,04-02`、`pnpm exec openspec validate reviewer-list-rows --strict`；`git diff --name-only origin/main...` 沒有 `docs/specs/`（索引的實作進度除外）、`design/prototype/`、`design/system/tokens/`（2026-12-29：`origin/main` 沒有新的提交；上列檢查都通過） [@backend-developer]
- [x] 9.2 以 PR 的 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：後端兩種資料庫（PostgreSQL 0 skipped）、`coverage`、`frontend`、E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關（[CI 37 項全部通過](https://github.com/label-suite/label-suite/actions/runs/52468297902)（`59a997a66`）。之後只加 `acceptance.md`、兩個 E2E 檔案較嚴的斷言與歸檔，以合併前最後一次的 CI 為準） [@backend-developer]

## 預計的索引異動

`ops` 歸檔時更新 `docs/specs/04-annotation/index.mdx` 的 04-01、04-02 兩列實作進度。

## 編號由哪個 task 主責

| 編號                                                           | task                                                                     |
| :------------------------------------------------------------- | :----------------------------------------------------------------------- |
| 04-01-S116、S117、S174–S177、S179、S182、S233；04-02-S469      | 3.1                                                                      |
| S126–S129、S132                                                | 3.1                                                                      |
| S119、S120、S191、S192、S203、S230                             | 3.2                                                                      |
| S60、S150、S232                                                | 3.3（S232 的前兩種，畫面由 6.3 補充；第三種由 #1350）                    |
| S196、S206、S226、S236                                         | 3.4                                                                      |
| S146、S148                                                     | 6.1                                                                      |
| S118、S121–S125、S130、S147                                    | 6.2                                                                      |
| S109、S110、S149、S151–S157、S200–S202、S231、S234、S235、S237 | 6.3                                                                      |
| S131、S199、S204、S217、S238                                   | 8.1（平台與元件那一半在 3.2、6.2，S238 在 3.5、6.4，以 Scenario 名稱標） |

S109、S110 已由 #1338 標過一半：標記移到 6.3，原來的測試留著、只拿掉編號，並在 `scenario-ledger.json` 結清。S177、S191、S232、S233 交出去的那一部分見 `clarification.md` §移出本次的驗收標準。
