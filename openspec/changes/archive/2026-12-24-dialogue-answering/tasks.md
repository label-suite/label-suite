# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)，畫面看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)。

**1.3 已經做完**（2026-12-24）。**其他的 task 都等 #1317、#1403、#1280 與 04-02 的 Q110（分支 `docs/dialogue-without-text`）合併**。

## 怎麼分工

| 線     | 群組              | 只改這些                                                                                                                                                                                                                            |
| :----- | :---------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|        | 1                 | 核對與試量，不留產品程式                                                                                                                                                                                                            |
| 後端   | 2 到 5            | `backend/`、`docs/`（`frontend-routes.mdx` 除外）、`scripts/`、`critical-coverage.json` 的後端清單、`frontend/src/api/generated/`                                                                                                   |
| 前端甲 | 6、10.1、10.3、11 | `SC/`、`AC/`、`PV/`、`e2e/shared/`、`e2e/task-management/`、自己的 `e2e/annotation/` 檔案、`scripts/measure-dialogue-view.mjs`、本 change 的 `style-map.json` 與 `ui-design.md` 的數值                                              |
| 前端乙 | 7、9、10.2、10.4  | `AW/`、`frontend/src/app/`、語言檔、`critical-coverage.json` 的前端清單、`frontend-routes.mdx`、自己的 `e2e/annotation/` 檔案；7.2、7.3 另改 `BT/contracts/` 的兩份案例檔與 `BT/unit/task/test_answer_check.py`，那時後端已不動它們 |
|        | 8、12             | 關卡與整體檢查                                                                                                                                                                                                                      |

一個 worktree，一位後端、一到兩位前端；只有一位前端時照 6 → 7 → 9 → 10 → 11。要動別人的檔案就請他改。各自以路徑 `git add`，不同時提交。每個 task 的檢查通過就提交一次。

### 什麼可以同時做

| 什麼時候       | 後端                | 前端甲                   | 前端乙                                           |
| :------------- | :------------------ | :----------------------- | :----------------------------------------------- |
| 三張單合併之後 | 1.1                 |                          | 1.2                                              |
| 核對完         | 2 → 3 → 4 → 5，依序 | 6.1 → … → 6.8，依序      | 7.1（等 2.2）→ 7.2（等 4.3）→ 7.3（等 3.1）→ 7.4 |
| 關卡 8.1 之後  | 修審查的問題；12    | 10.1；10.3（等 9.4）；11 | 9.1 → … → 9.5；10.2；10.4                        |

- 6 不等後端：元件只收自己的 props，不 import 產生的 client

### 和 #1280 都改的檔案

它先合併，這裡在 `main` 上接著改；兩張不同時做。

| 誰   | 檔案                                                                                                                                                                                                                                                                                                 |
| :--- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 後端 | `TK/service/annotation_workspace.py`、`TK/schemas/annotation_workspace.py`、`BT/unit/task/test_annotation_workspace_schemas.py`、`BT/lint/test_annotation_list_readers.py`、`BT/support/leak_calls.py`、`BT/integration/test_dataset_leak_scan.py`、`backend/openapi.json`、`critical-coverage.json` |
| 前端 | `frontend/src/api/generated/`、兩份 `annotationWorkspace.json`、`e2e/shared/annotation-workspace-page.ts`、`e2e/shared/task_db.py`                                                                                                                                                                   |
| 文件 | `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx`、`data-table-dictionary.mdx`                                                                                                                                                                           |

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`DS/` 是 `backend/app/modules/dataset/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`，`AW/` 是 `frontend/src/features/annotation/annotation-workspace/`，`AC/` 是 `frontend/src/components/answer-controls/`，`SC/` 是 `frontend/src/components/sample-content/`，`PV/` 是 `frontend/src/features/task-management/task-new/label-config/preview/`，`AP/` 是 `frontend/src/app/`。語言檔在 `frontend/src/lib/i18n/locales/{zh-TW,en}/`，字面照 ui §字面
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作
- **編號**：寫在測試標題的開頭（`[04-02-S<n>]`），一個編號只由一個 task 的一則測試主責，見最後的對照表。前面的單標過的，把編號移過來，原來的測試留著。補充的測試只寫 Scenario 名稱
- **兩輪**：`cd backend && uv run pytest -n 2 <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest -n 2 <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- **指定的前端測試**：`cd frontend && pnpm exec vitest run --maxWorkers=2 <檔案>`；下面寫「vitest」都是這樣跑
- **E2E 一次一個檔案、用自己的埠**：`E2E_BASE_URL=http://localhost:5284 E2E_API_URL=http://localhost:8284 pnpm --filter e2e exec playwright test --trace=off <檔案>`，先確認沒有人用；寄信的替身固定在 4319，別的 worktree 正在跑時等它結束
- 本機只跑 task 列出的檔案，**整套測試只在 PR 的 CI 跑**（12.2）。提交後分支上沒有紅的測試
- 行數上限：後端一檔 400、前端一檔 300。已經接近的：`TK/service/annotation_writes.py` 380、`TK/answer_values.py` 366、`DS/column_facts.py` 347、`AW/answering/answer-values.ts` 292、`AW/answering/output-block.tsx` 270、`AW/answering/read-prefill.ts` 264。放不下就把新的部分另放一檔，不改既有的行為
- 不看輸出類型、任務或欄位的名稱（Hard Rule 5）。假資料一眼看得出是假的，記號用 `CANARY-` 開頭。文件只跑 `pnpm check:specs`

## 1. 核對與試量

- [x] 1.1 併入 `origin/main`，核對後端並把「相同／不同／沒有」寫進 issue #1318：#1317 與 #1280 之後的 `TK/item_fields.py`、`TK/answer_check.py`、`TK/service/item_texts.py`、`TK/service/annotation_writes.py`、`TK/prefill_sources.py`、`DS/column_facts.py`、兩個 `BT/lint/` 的檢查；規格頁（#1403 與 Q110 的版本）48 條與每一句字面，兩種語言，逐字和 `specs/`、ui §字面 比。`specs/` 照每份開頭寫的底重新複製，不一致就停下回報。驗證：`pnpm check:specs`、`pnpm check:er`、`pnpm exec openspec validate dialogue-answering --strict` 通過，而且沒有「Archive would refuse」 [@backend-developer]
- [x] 1.2 核對前端，補進同一則：ui §元件樹 每一個「沿用」與不是元件的檔案、`AW/submission/`、上面列的行數、`AP/annotation-workspace-page.*.test.tsx`。跑 `node scripts/compare-prototype-impl.mjs openspec/changes/dialogue-answering/style-map.json --prototype-only`，不同時校正 `style-map.json`，要改 `ui-design.md` 時回報。驗證：結束碼 0，輸出補進核對表（等 1.1） [@frontend-developer]
- [x] 1.3 **先試 20,000 則**（D5）。結果（2026-12-24）：全部放在頁面裡做得到；Chromium 一塊，打開 0.76 秒、標一筆 0.07 秒、切換 0.20 秒，都在上限內；要先改的三件事在 6.4，沒有查到的在 11.1；數字、機器與做法在 issue #1318，沒有提交檔案 [@frontend-developer]

## 2. 後端：題目一則一則給

- [x] 2.1 純函式：新增 `TK/item_turns.py`（`item_turns`、`turn_places`、`ItemTurn`），共用 `scalar_text`；案例檔 `BT/contracts/item_turn_cases.json`（設定＋值 → 欄位）。先寫失敗的 `BT/unit/task/test_item_turns.py`：跑全部案例，含沒有文字、不是物件、一則文字都沒有（都是文字、都是清單、都是空物件、文字子欄位都沒有值）時是空的清單、只有一則有文字時每一則都在、只有空白也算有文字、約 524,000 個元素時不建立每一則、數字與布林當文字、只有空白的發言者與編號（含 `U+FEFF`，空白照瀏覽器的算法，見 sd）、編號重複、回覆自己、互相回覆、`1` 與 `"1"`、20,000 則不會變成兩兩比較。**同一次**把它加進 `critical-coverage.json` 的 `answer-isolation` 與 `BT/lint/test_annotation_list_readers.py`。驗證：該檔；`node --test scripts/tests/check-critical-coverage.test.mjs`；「後端檢查」（D1） [@backend-developer]
- [x] 2.2 接進題目：`TK/item_fields.py`（四種 `format`）、`TK/schemas/annotation_workspace.py`（`turns`、`ItemTurnData`）、`TK/service/annotation_workspace.py`。先改 `BT/unit/task/test_annotation_workspace_schemas.py` 的名單與 `BT/unit/task/test_item_fields.py`，並寫失敗的 `IT/test_workspace_dialogue.py`：「對話串一則一列」與「沒有發言編號就用第幾則」的平台那一半、「對話串只顯示指到的子欄位」「對話串的欄位整欄就是文字」「清單裡都是文字」與「整串沒有文字只寫一次沒有內容」「只有一則有文字就照常列出」的平台那一半（空的 `turns`、回應不到 2 KB）、沒有設定時清單裡的清單是 `json`、「兩萬則的對話串全部給」、配對的一邊是物件陣列。左欄的摘要不變。跑 `pnpm api:sync` 並一起提交。驗證：該檔、`IT/test_annotation_workspace_item.py`、`test_annotation_workspace_items.py` 兩輪；`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_components.py`；`pnpm --filter frontend typecheck`；「後端檢查」（等 2.1；D1） [@backend-developer]

## 3. 後端：檢查對話串的位置

- [x] 3.1 規則與案例檔：`TK/answer_check.py` 的 `places` 與 `answered_item`，`not_markable` 取代 `not_answerable_yet`；`BT/contracts/answer_check_cases.json` 的 `items` 加 `fields`、新增 `dialogueCases`，舊的「還不能作答」案例移出 `cases`，舊鍵先留著（D10）；`answer_value_cases.json` 的 `sameEntry` 加對話串。先寫失敗的 `BT/unit/task/test_answer_check.py`：「對照對話串的每一則」「對話串收得下的作答」「繞過畫面在原始內容上標記」、造出來的類型、「沒有物件的清單可以在原文上圈選」（現在是擋下的，兩邊都改成收）、新舊兩種寫法的題目相同、一萬筆標記不會變成兩兩比較；`BT/unit/task/test_answer_values.py`：「對話串的位置從那一則算」。案例檔另有一則文字都沒有的那一筆：帶 `utterance` 是 `segment_missing`，沒有起訖也沒有所屬發言的實體照收。驗證：以上；vitest `src/features/annotation/annotation-workspace` 不改就通過；「後端檢查」（等 2.2；D2、D8、D10） [@backend-developer]
- [x] 3.2 兩個寫入：`TK/service/annotation_writes.py` 接 `answered_item`、拿掉 `_is_conversation`，`TK/service/problems.py` 的句子。先寫失敗的 `IT/test_annotation_writes_dialogue.py`：上面三個 Scenario 經真的路由、「定位不到的實體照樣存」的平台那一半、「對話串可以圈選之前存的草稿」、對話串任務裡一段文字的那一筆、沒有設定對話串欄位時只收「無法判定」、拒絕時什麼都沒有寫入。驗證：該檔、`IT/test_annotation_writes.py`、`test_annotation_writes_invalid.py`、`test_annotation_readback.py` 兩輪；`grep -rn "not_answerable_yet\|is_conversation" backend/app` 沒有輸出；`pnpm api:sync` 之後逐欄核對兩個寫入，差異一起提交；「後端檢查」（等 3.1） [@backend-developer]

## 4. 後端：預填

- [x] 4.1 整欄的紀錄：`DS/column_facts.py` 與 `DS/service/column_facts.py` 的 `unplaced: true`（成立時才寫，形狀照舊是 `other`），讀預填時帶出文字與 `utterance` 的原字；`BT/contracts/prefill_source_cases.json` 加案例，新增任務認不得的寫在既有的 `browser` 裡。先寫失敗的 `BT/unit/dataset/test_column_facts.py`：「實體的清單有的沒有起訖」「以前記下的紀錄照樣讀得到」、和有起訖的混在一起、合併兩個檔案（有一個記著就算有）、形狀和加記號之前逐字相同。驗證：該檔與 `BT/unit/task/test_prefill_source_cases.py`；vitest `src/features/task-management/task-new/dataset`；`BT/integration/dataset/test_column_facts_read.py`、`test_column_facts_stored.py` 兩輪；「後端檢查」（等 3.2；D4） [@backend-developer]
- [x] 4.2 哪一欄可以用：`TK/prefill_sources.py` 多一個參數（哪些輸出類型可以沒有位置，由呼叫端從登錄讀出來），`TK/service/item_texts.py` 接上。先寫失敗的 `IT/test_workspace_prefill_dialogue.py`：「一般文字的任務不變」「以前匯入的對話串資料集」、宣告加對話串才認得、「宣告的欄位就是對話串欄位」（每一則有沒有指到的 `label`，值是 `CANARY-label`；有起訖與沒有起訖各一次）、「不從輸出欄位預填實體」「預填只讀宣告的欄位」「宣告欄位沒有用途也不預填」的平台那一半、虛構的輸出類型。驗證：該檔、`IT/test_workspace_prefill.py`、`test_workspace_prefill_declared.py` 兩輪；「後端檢查」（等 4.1；D4） [@backend-developer]
- [x] 4.3 給出去的樣子：`TK/service/item_texts.py` 的 `prefills_of` 把編號換成第幾則，`TK/schemas/annotation_prefills.py` 的起訖可以是空值、加 `text` 與 `utterance`。先寫失敗的測試，放同一檔：「預標記以發言編號寫屬於哪一則」的平台那一半、「三元組的三個部分各自換」、題目是 `text` 或 `raw_turns` 時、`1e400` 與很長的編號、換不到時本文與 log 找不到寫的內容。`pnpm api:sync` 一起提交。驗證：該檔、`IT/test_workspace_prefill_content.py` 兩輪；`pnpm --filter frontend typecheck`；「後端檢查」（等 4.2；D3） [@backend-developer]

## 5. 後端：隔離、量測與文件

- [x] 5.1 隔離：先寫失敗的 `IT/test_dialogue_isolation.py`：「只差受保護內容的兩份對話串」（外框、左欄、題目、兩個寫入與每一種拒絕，比對前不排序；常駐的反例）、「只渲染輸入欄位」的回應那一半；記號放在 sd §權限檢查點 列的每一個位置，含宣告對話串欄位本身時的 `CANARY-label`，掃本文、標頭與 log；`BT/integration/test_dataset_leak_scan.py` 加一個對話串任務，不加例外；`BT/lint/test_answering_no_type_names.py` 的名單加本單的後端檔案。驗證：兩輪；「後端檢查」（等 4.3） [@backend-developer]
- [x] 5.2 量平台的兩個數字（D5）：`scripts/measure-annotation-reads.mjs` 與 `BT/support/annotation_volume.py` 加「兩萬則的對話串」（1 MiB、5,000 個標記），讀題目與送出各量；先在 `scripts/tests/measure-annotation-reads.test.mjs` 寫失敗的判斷。後端限 1 GB、2 顆 CPU，主機閒置時量，兩種資料庫各 3 次取中位數，另記最長（主 session 2026-12-24 同意由 5 次改成 3 次：最慢的約是上限的六分之一）；500 則也量；另讀兩筆約 524,000 個元素的：`[1,1,…]` 的回應不到 2 KB；只有一則有文字的只記時間、回應大小與記憶體，不設上限（D12）。**超過 2 秒先改寫法再量，仍超過就停下回報**，不截斷。驗證：`node --test scripts/tests/measure-annotation-reads.test.mjs`；結束碼 0，數字寫進 PR，留給 `acceptance.md`（等 5.1） [@backend-developer]
- [x] 5.3 依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx`：`utterance` 什麼時候一定有、`public_column_facts` 多的那一個記號，拿掉「規劃」；ER 不變。沒有 migration，`uv run alembic heads` 不變。驗證：`pnpm check:er && pnpm check:specs`（等 4.3） [@dba]
- [x] 5.4 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉本單的「規劃中」；`backend-modules.mdx` 規劃段的「不略過也不截斷」改成現在的規則：至少有一則有文字時每一則都給、不截斷，一則文字都沒有時給空的 `turns`（D12）。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致，逐欄核對三個操作。驗證：`pnpm check:specs`；`pnpm api:sync` 後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出；`BT/integration/test_exported_document.py` 兩輪；「後端檢查」（等 5.2、5.3） [@backend-developer]

## 6. 前端甲：共用的元件（可平行：和 2 到 5、7）

- [x] 6.1 **只搬家**：`PV/dialogue-thread.tsx` 搬到 `SC/dialogue-thread.tsx`，字與「還有幾則」由使用的那一頁給，`PV/preview-content.tsx` 改匯入；同名測試 `SC/dialogue-thread.test.tsx` 先鎖住現在的結構與 class。自成一個提交，不加任何樣子。驗證：vitest `src/components/sample-content src/features/task-management/task-new` 既有的斷言一條都不改；E2E `e2e/task-management/task-new-preview-look.spec.ts`、`task-new-dialogue.spec.ts` 不改就通過，證明新增任務的樣式逐項相同；「前端檢查」（D6） [@frontend-developer]
- [x] 6.2 連點三下：`AC/span-text.tsx`（必要時另放 `AC/triple-click.ts`），第三下選整段、換掉第二下那一筆。先寫失敗的同名測試「連點三下選到整段」：一般文字、配對、新增任務的試標，先選標籤與後選標籤各一次；尾端落在下一段開頭不算跨段。驗證：vitest `src/components/answer-controls src/features/task-management/task-new/label-config`；同 6.1 的兩支 E2E；「前端檢查」（等 6.1；D7） [@frontend-developer]
- [x] 6.3 工作區的樣子：`SC/dialogue-thread.tsx` 的 `look="full"`、`SC/speaker-color.ts`、`SC/raw-value.tsx`。先寫失敗的同名測試：`[04-02-S121]`、`[04-02-S122]`、「頭像的對比」（八色、兩種主題照 token 算）、縮排與回應標記照 props 畫、「很長的名字與編號」的 class、名字開頭是表情符號、內容是 HTML 時只當文字、`RawValue` 可以收合與選字；不給 `look` 時 6.1 的斷言不改。驗證：vitest `src/components/sample-content`；「前端檢查」（等 6.2） [@frontend-developer]
- [x] 6.4 **很長的對話要先做對的三件事**（D5），還不接圈選。(1) `AC/source-text.ts` 的 `textAt`、`textsAt`、`textOf`、`nameOf` 先依第幾則建一次索引，結果不變。(2) 新增 `AC/turn-marks.ts`，把標記依則分好一次，沒有變的那一則沿用同一個陣列；`SC/dialogue-thread.tsx` 的 `look="full"` 每一列只在自己的內容或標記改變時重畫，給它的處理函式固定不變。(3) 看不到的那幾列用 `content-visibility: auto`，預估高度等於一行字那一列真的高度，只寫在一個地方。先寫失敗的同名測試：5,000 個標記、20,000 則時每個標記只看一次（數次數，不數秒）、只改一則的標記時其他則的陣列是同一個、500 則時改一則只重畫那一則、不給 `look` 時 6.1 的斷言不改。真的高度由 10.2 在瀏覽器量。驗證：vitest `src/components/answer-controls src/components/sample-content`；「前端檢查」（等 6.3） [@frontend-developer]
- [x] 6.5 在各則裡圈選：`AC/source-text.ts`（第幾則、編號、發言者）、`AC/span-sources.tsx`、新增 `AC/dialogue-sources.tsx`、`AC/selection-tray.tsx`；對照反白與文字的純函式 `AC/turn-selection.ts`。先寫失敗的同名測試：`[04-02-S460]`、跨發言、選到名字或編號、尾端落在下一則開頭、只選到「沒有內容」、一則文字都沒有時只有一句而且沒有按鈕、只重畫有改變的發言（500 則，數每一則畫了幾次）、一次只有一句。驗證：vitest `src/components/answer-controls`；「前端檢查」（等 6.4；D2、D9） [@frontend-developer]
- [x] 6.6 鍵盤與手指：`AC/use-span-cursor.ts`、`AC/finger-selection.ts`、`dialogue-sources.tsx`。先寫失敗的同名測試：同一時間只有一則的 `tabindex` 是 0、上下鍵跳過沒有文字的發言、按住 `Shift` 停在邊界、換則時取消還沒完成的選取、「手指調整到另一則」。驗證：同 6.5；既有的 `span-keyboard.test.tsx`、`span-touch.test.tsx` 斷言不改（等 6.5） [@frontend-developer]
- [x] 6.7 兩種顯示與數量：`dialogue-sources.tsx` 的兩個按鈕、新增 `AC/mark-notes.tsx`、`AC/marked-span-list.tsx` 沒有位置的列、位置寫成 `#編號`。先寫失敗的同名測試：純文字時不畫而照樣能圈選、有名稱的一組按鈕、只重畫有標記的那幾則、沒有位置時沒有空括號、編號重複時各記第幾則、「兩種數量分開寫」。驗證：同 6.5（等 6.6） [@frontend-developer]
- [x] 6.8 四個控制項接上：`AC/sequence-control.tsx`、`entity-control.tsx`、`relation-control.tsx`、`entity-relation-control.tsx`、`relation-builder.tsx`；`readOnly` 時沒有游標、提示與刪除，顯示按鈕照常。先寫失敗的同名測試：「對話串上刪除實體只帶走同一則的三元組」、沒有起訖的實體不能填進 `E1`、只能看時的樣子；新增任務與一般文字的斷言不改。驗證：vitest `src/components/answer-controls src/features/task-management src/features/annotation/annotation-workspace`；「前端檢查」（等 6.7） [@frontend-developer]

## 7. 前端乙：讀與寫的規則（可平行：和 5、6）

- [x] 7.1 題目與作答的樣子：`AW/answering/answer-blocks.ts`（`places` 取代 `isPair`、`isTalk`，不再解 JSON）、`output-controls.tsx` 與 `output-starts.ts` 只改讀 `places`、`answer-values.ts`（`segment` 與 `utterance` 互換，沒有起訖的帶著自己的則、清單的順序不動）。先寫失敗的同名測試：讀 `BT/contracts/item_turn_cases.json` 的欄位、`answer_value_cases.json` 的對話串、讀回再存相同、標了又刪掉不算有變更。**對話串與 `raw_turns` 的圈選先維持關著**（`isOpen` 與 `startsOf` 對 `utterance`、`none` 不開），到 9.2 才打開，不然控制項會開在空的文字上；`AP/annotation-workspace-page.answering.test.tsx` 的「對話串的任務」與 `AW/answering/annotation-card.test.tsx` 的同名一組，只把資料換成 `format: "turns"`，斷言不改。`answer-values.ts` 放不下時另放 `AW/answering/dialogue-values.ts`。驗證：vitest `src/app src/features/annotation`；「前端檢查」（等 2.2；D2） [@frontend-developer]
- [x] 7.2 預填怎麼落位：新增 `AW/answering/dialogue-prefill.ts`，接進 `read-prefill.ts`、`output-starts.ts`、`prefill-notes.ts`；案例檔 `BT/contracts/dialogue_prefill_cases.json`。先寫失敗的同名測試跑全部案例：「恰好出現一次就定位」「定位之後才比相交」「對話串任務裡一段文字的那一筆」、沒有所屬發言、文字是空的、一則文字都沒有時沒有起訖的照收而位置記不到、`raw_turns` 時什麼都沒有（含取消「無法判定」之後）、32 萬字與 5,000 個不同的字時，整份對話只走一遍（數次數，不數秒）。同一個 task 在 `BT/unit/task/test_answer_check.py` 加一則，把同一份案例的作答交給 `check_answer`，沒有位置的錯誤。驗證：同 7.1，加 `cd backend && uv run pytest tests/unit/task/test_answer_check.py`（等 4.3、7.1；D3、D8） [@frontend-developer]
- [x] 7.3 送出前的檢查：`AW/submission/check-sent-answer.ts`、`entry-faults.ts`、`answer-faults.ts` 換成對照每一則；`check-sent-answer.test.ts` 改讀 `fields` 與 `dialogueCases`，全部變綠之後把 `dialogueCases` 併回 `cases`、刪掉 `texts`、`isPair`、`isConversation` 三個舊鍵（D10），`BT/unit/task/test_answer_check.py` 只跟著改讀法。`AP/annotation-workspace-page.blocked.test.tsx` 的「對話串的項目還不能送出」在這裡拿掉，因為那個代碼不在了；新的行為由 9.4 驗。先寫失敗的案例。驗證：vitest `src/app src/features/annotation`；`cd backend && uv run pytest tests/unit/task/test_answer_check.py`；「前端檢查」（等 3.1、7.1） [@frontend-developer]
- [x] 7.4 畫不出來的有哪些：新增 `AW/answering/undrawn-marks.ts`，從現在的作答算：沒有起訖的，對話串與一段文字的那一筆都算；重疊只有對話串算，先依則分好一次。先寫失敗的同名測試：「重疊時畫哪一個」三種的規則、相鄰不算、刪掉之後重算、「一段文字的那一筆也說有幾個」的規則、5,000 個標記不會變成兩兩比較。把它、`dialogue-prefill.ts` 加進 `critical-coverage.json` 的前端清單。驗證：同 7.1；`node --test scripts/tests/check-critical-coverage.test.mjs`（等 7.2） [@frontend-developer]

## 8. 關卡：第一次審查

- [ ] 8.1 併入最新的 `origin/main`，跑「後端檢查」「前端檢查」、`pnpm api:sync` 零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`，推上草稿 PR，CI 全部 `success`；再由主 session 以 `codex exec` 審查群組 1 到 7，特別看：沒有指到的子欄位漏不漏、編號換成第幾則、哪裡還用名稱判斷、兩邊檢查是不是同一份案例、新增任務有沒有變、會不會兩兩比較。Critical 與 High 由寫那段程式的角色修好、重審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 9**（D11） [@backend-developer] （Codex 審查已完成，結果貼在 PR 1451，沒有未解決的發現；CI 還沒全綠，由主 session 在合併前確認，所以留著）

## 9. 前端乙：接進標記工作區

頁面的測試用真的 `QueryClient` 與攔下的請求。每個 task 的驗證都是：vitest `src/app src/features/annotation src/lib/i18n` 與「前端檢查」。

- [x] 9.1 對話串放進題目：`AW/item-texts.tsx`、`AW/question-card.tsx`、`AW/answering/item-answering.tsx`，自由文本的那一塊也是。先寫失敗的 `AP/annotation-workspace-page.dialogue.test.tsx`：`[04-02-S125]`（兩種語言）、`[04-02-S451]`、`[04-02-S454]`、`[04-02-S457]`、`[04-02-S464]`、`[04-02-S468]`（都兩種語言；S468 另以勾「無法判定」送出）、「只有一則有文字就照常列出」、「那一筆是一段文字」「一段文字的那一筆也說有幾個」「單選任務的對話串在題目卡」 [@frontend-developer]
- [x] 9.2 標記區塊：`AW/answering/output-block.tsx`、`control-adapters.tsx`、`output-controls.tsx` 的 `isOpen`、`use-control-words.ts`、兩份 `annotationWorkspace.json`；打開 7.1 先關著的圈選；整合預覽合成一塊；拿掉 `answer.notInTalk` 與 `question.readOnly`，連同 `frontend/src/lib/i18n/index.test.ts` 對後者的斷言；`AP/annotation-workspace-page.answering.test.tsx` 與 `AW/answering/annotation-card.test.tsx` 的「對話串的任務」在這裡拿掉，由這一支取代。先寫失敗的 `AP/annotation-workspace-page.dialogue-marks.test.tsx`：`[04-02-S127]`、`[04-02-S128]`、`[04-02-S129]`、`[04-02-S441]`、`[04-02-S449]`、`[04-02-S450]`、`[04-02-S453]`、`[04-02-S455]`、`[04-02-S456]`、`[04-02-S458]`、`[04-02-S461]`、`[04-02-S465]`（兩種語言）、「還沒存的內容換筆還在」、「虛構的輸出類型在對話串上」。`output-block.tsx` 放不下時把整合的那一塊另放 `AW/answering/unified-block.tsx`（等 9.1） [@frontend-developer]
- [x] 9.3 沒有設定對話串欄位：`output-block.tsx` 的說明與 `RawValue`。先寫失敗的 `AP/annotation-workspace-page.raw-turns.test.tsx`：`[04-02-S130]`（兩種語言）、`[04-02-S446]`（四種乘兩種語言）、`[04-02-S466]`（含取消「無法判定」）、「沒有物件的清單可以在原文上圈選」「配對的一邊是物件陣列」、不能再改時那一句不出現（等 9.2；D8） [@frontend-developer]
- [x] 9.4 被擋與沒帶入的句子：先寫失敗的 `AP/annotation-workspace-page.dialogue-faults.test.tsx`：`[04-02-S443]`、`[04-02-S444]`、`[04-02-S445]`、`[04-02-S462]`（都兩種語言；S443 真的按「送出標記」並確認送出了請求），平台回的 `not_markable`、`segment_missing` 換成對的句子。驗證另加：`grep -rn "notInTalk\|question.readOnly\|not_answerable_yet\|isTalk" frontend/src` 沒有輸出（等 9.3） [@frontend-developer]
- [x] 9.5 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉本單的「規劃」；`BT/lint/test_answering_no_type_names.py` 的前端名單加本單的檔案。驗證另加：`pnpm check:specs`；`cd backend && uv run pytest -m lint -p no:xdist tests/lint/test_answering_no_type_names.py`（等 9.4） [@frontend-developer]

## 10. E2E

- [x] 10.1 準備資料：新增 `e2e/shared/annotation-dialogue.ts`，用產品的操作建立並發布：25 則、3 位以上、有回覆自己與互相回覆、編號重複、`@名字`、有沒指到的子欄位、一筆是一段文字；沒有設定對話串欄位的一個；以 `task_db.py` 既有的 `declare-prefill` 宣告預填。`e2e/shared/annotation-workspace-page.ts` 加各則、兩個按鈕、數量與提示的定位。驗證：每一種各做一次並以端點讀回；`pnpm --filter e2e test:static` [@frontend-developer]
- [x] 10.2 新增 `e2e/annotation/annotation-dialogue-reading.spec.ts`：`[04-02-S119]`（畫面與收到的每一個回應）、`[04-02-S120]`、`[04-02-S126]`、`[04-02-S131]`、`[04-02-S448]`、`[04-02-S459]`、`[03-02-S47]`、「很長的名字與編號」；預估高度：量一行字那一列畫出來的高度，和 `contain-intrinsic-size` 給的相差不超過 2px（不寫死數字），捲到最後一則時那一列停住不跳；375、768、1024、1440 整頁不左右滑。驗證：`--repeat-each=3` 通過（等 9.4、10.1） [@frontend-developer]
- [x] 10.3 新增 `e2e/annotation/annotation-dialogue-marking.spec.ts`，用真的滑鼠與鍵盤：捲到遠處之後，等那一列停住才按下滑鼠（看位置不再變，不用固定時間）；`[04-02-S123]`、`[04-02-S124]`（在第 12、13 則之間拖曳，不捲動就看得到那一句、不蓋住操作列；兩種語言）、`[04-02-S442]`、`[04-02-S452]`、`[04-02-S463]`、「只用鍵盤標完」；手指以裝置模擬做「手指調整到另一則」，沒有真的手機就記下「沒有驗」。驗證：同 10.2（等 10.2） [@frontend-developer]
- [x] 10.4 新增 `e2e/annotation/annotation-dialogue-prefill.spec.ts`：`[04-02-S132]`、`[04-02-S133]`、`[04-02-S135]`、`[04-02-S330]`、`[04-02-S440]`、`[04-02-S447]`、`[04-02-S467]`（從沒有存過的一筆直接送出，另用一筆，不接在 S440 後面）、`[03-02-S280]`（五種）。前面的單標過 S133、S135 的，把編號移過來。驗證：同 10.2（等 10.2） [@frontend-developer]

## 11. 量測、原型對照與第二次審查

- [x] 11.1 正式量（D5）：新增 `scripts/measure-dialogue-view.mjs`，對正式建置開 25、500、20,000 則，量收到回應到可以圈選、放開滑鼠到標記畫好、切換兩種顯示，每個 5 次取中位數、另記最長；一個標記區塊對照 D5 的上限，並和 1.3 的 0.76、0.07、0.20 秒並列，比它慢的寫出原因；兩塊只記數字，和 1.46、0.16、0.33 秒並列；驗「兩萬則的最後一則」。不進 CI。1.3 沒有查到的在這裡補：真的按 `Ctrl+F` 找最後一則的字、一則 100,000 字的紀錄標一筆、Firefox 與 WebKit 各做一次標記與搜尋（只看做不做得完，另記秒數）、手機（沒有真的裝置就用模擬，並寫進「沒有查到的」）。電腦空閒時量，先記平均負載。驗證：數字、機器與指令寫進 PR，留給 `acceptance.md`；**超過 D5 的上限就停下回報，不截斷** [@frontend-developer]
- [x] 11.2 校正 `style-map.json` 的前端 selector，啟動自己的前後端，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/dialogue-answering/style-map.json --frontend <網址>`，除了 ui 兩張例外表沒有其他差異；量不到的照 ui §版面與控制項對照 逐格看，1440 與 390、淺色與深色、中文與英文。再跑一次 6.1 的兩支 E2E，確認新增任務沒有變。驗證：結束碼與輸出回報（等 11.1） [@frontend-developer]
- [ ] 11.3 **第二次審查。** 本機檢查與 CI 同 8.1；主 session 以 `codex exec` 審查群組 9 到 11，特別看：標到的是不是那一則、什麼時候沒說就少了標記、沒有設定對話串時有沒有漏說或多說、焦點與鍵盤、很長的對話會不會整串重畫。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High（等 11.2；D11） [@frontend-developer] （同 8.1）

## 12. 整體檢查

- [x] 12.1 併入最新的 `origin/main`，照 D §和其他單的重疊 逐列對齊。本機執行並回報摘要：「後端檢查」、`pnpm api:sync` 零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 04-02,03-02`、`pnpm exec openspec validate dialogue-answering --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/prototype/`、`design/system/tokens/`。2026-12-24 做完：#1280 與 #1338 還沒進 `main`，先併它們的 `4b4bc674f`；`docs/specs/` 只有 #1338 帶進來的兩份索引的進度 [@backend-developer]
- [ ] 12.2 推上 PR 後，以 CI 證明整套測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`coverage`、`frontend`、E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關（等 12.1） [@backend-developer] （留著：由主 session 在合併前以 PR 1451 的 CI 確認）

## 48 條的主責測試

沒有寫規格編號的是 04-02。48 條都在本單驗完整。

| 在哪裡驗  | task | 檔案                                                    | 編號                                                                   | 條數 |
| :-------- | :--- | :------------------------------------------------------ | :--------------------------------------------------------------------- | ---: |
| 前端 unit | 6.3  | `SC/dialogue-thread.test.tsx`                           | S121、S122                                                             |    2 |
| 前端 unit | 6.5  | `AC/turn-selection.test.ts`                             | S460                                                                   |    1 |
| 前端頁面  | 9.1  | `AP/annotation-workspace-page.dialogue.test.tsx`        | S125、S451、S454、S457、S464、S468                                     |    6 |
| 前端頁面  | 9.2  | `AP/annotation-workspace-page.dialogue-marks.test.tsx`  | S127、S128、S129、S441、S449、S450、S453、S455、S456、S458、S461、S465 |   12 |
| 前端頁面  | 9.3  | `AP/annotation-workspace-page.raw-turns.test.tsx`       | S130、S446、S466                                                       |    3 |
| 前端頁面  | 9.4  | `AP/annotation-workspace-page.dialogue-faults.test.tsx` | S443、S444、S445、S462                                                 |    4 |
| E2E       | 10.2 | `e2e/annotation/annotation-dialogue-reading.spec.ts`    | S119、S120、S126、S131、S448、S459、03-02-S47                          |    7 |
| E2E       | 10.3 | `e2e/annotation/annotation-dialogue-marking.spec.ts`    | S123、S124、S442、S452、S463                                           |    5 |
| E2E       | 10.4 | `e2e/annotation/annotation-dialogue-prefill.spec.ts`    | S132、S133、S135、S330、S440、S447、S467、03-02-S280                   |    8 |

## Workflow follow-up

- `acceptance-verifier` 覆蓋 48 條，都完整。1.3、5.2、11.1 的數字與 `coverage` 的實測值貼進 `acceptance.md`；沒有真的手機、Safari 沒看過的寫進「沒有查到的」。
- `ops` 更新 `scenario-ledger.json`：48 條結清，S133、S135、03-02-S47 由部分改成完成。
- `ops` 在接手的 issue 加移交清單：
  - #1228：題目的 `turns`、`DialogueSources`、`check_answer` 直接用；別人的作答照第幾則放回去；S336、S352、S353
  - #1319：對話串的 `readOnly` 已做，兩個顯示按鈕照樣能切
  - #1339、#1351：位置寫成 `#編號` 加起訖，編號由 `item_turns` 從那一輪凍結的資料換回來，不存進作答或歷程
  - #1258、#784：沒有所屬發言的實體是合法的；相交只在同一則裡比
- `ops` 更新 `docs/specs/` 的 03、04 模組索引裡 03-02、04-02 的實作進度。
- 歸檔前 #1317 要先歸檔。每份 delta 開頭寫著以哪一張為底；`annotation-saving` 與 `annotation-workspace` 的 REMOVED 加 ADDED 照檔案開頭的說明處理。
- PR 本文列出 BREAKING 的回應形狀、ui §待維護者確認（W1 到 W6），與 `clarification.md` 的決議。
