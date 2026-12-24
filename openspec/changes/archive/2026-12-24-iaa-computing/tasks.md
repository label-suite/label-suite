# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），裁定看 [clarification.md](./clarification.md)。欄位沒有變更（[api-contract.md](./api-contract.md)）。

一位後端，依編號順序做。每個 task 通過檢查就提交一次。

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`DS/` 是 `backend/app/modules/dataset/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作
- **算例只寫在 `specs/iaa-measures/spec.md` 與 sd**，測試逐條照抄輸入與預期值，不得用自己的程式算出預期值
- **編號**：由規格頁來的 Scenario，主責的那一則測試在標題開頭寫 `[05-02-S<n>]`，一個編號只有一則；見最後的對照表
- **兩輪**：碰資料庫的測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **契約不變**：`pnpm api:sync` 之後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出
- **檔案上限 400 行**（空行與 `#` 不算）；`TK/repository/iaa_jobs.py`、`BT/support/iaa.py` 已經接近，新的查詢與工具放新檔
- 程式裡不得出現任何輸出類型的識別（Hard Rule 5）；log、例外與失敗代碼不得帶樣本、作答、標籤、數值或成員（Hard Rule 6）
- 假資料用 `CANARY-` 開頭。改 `docs/` 跑 `pnpm check:specs`，常駐文件的寫法照 `openspec/config.yaml` 的四條
- 全部的測試由 PR 的 CI 證明，本機只跑 task 列出的

## 1. 先量，過得了才往下做

- [x] 1.1 併入當時的 `origin/main` 就開工，**不等任何一張單**。對 #1338、#1280、#1414、#1318、#1327、#1258 各查一次有沒有進來，照 design D10 的「已經進來」或「還沒進來」那一欄做，不停下來。跨模組放行以主規格與 `backend/pyproject.toml` 當時的條數加一，本文件寫的 12 條是以現在的 11 條算的。驗證：issue #1419 的留言寫併入的 commit 與每一張走哪一欄；`uv run lint-imports` 通過 [@backend-developer]
- [x] 1.2 寫大量資料的工具 `BT/support/iaa_volume.py`：用 `BT/support/large_records.py` 的 `write_rows` 與 `BT/support/annotation_volume.py` 的資料集寫法，把一個已結束的試標回合寫進**真的資料表**；參數是筆數、每筆人數、總人數、輸出類型、每人幾個片段、原文字數。片段不重疊、答案是假的、同樣的參數得到同樣的資料，200,000 筆分批寫、不整份放在記憶體。另有 `python -m tests.support.iaa_volume` 的入口。先寫失敗的 `IT/test_iaa_volume_support.py`：小份資料的作答都通過 `check_answer_payload`、筆數與人數正確。驗證：該檔兩輪；「後端檢查」（D2） [@backend-developer]
- [x] 1.3 量測：在暫存目錄寫拋棄式的程式，照 sd §讀作答 的查詢每 100 筆一頁，加上 sd 的公式，**不提交**。SQLite 與 PostgreSQL 各量序列標註與三元組的 1,000、10,000、200,000 筆（每筆 5 人、每人 20 個、原文 2,000 字；序列標註含讀原文長度、數字照原本的寫法），記牆鐘、CPU、行程記憶體最高、語句數與當時的負載。記憶體隨配對數變多，所以另量 10,000 筆、50 人裡每筆 5 人與 1,000 筆、每筆 50 人的多標籤（500 個標籤）。PostgreSQL 另記作答那一句的 `EXPLAIN (ANALYZE, BUFFERS)`，先跑過 `ANALYZE`。數字換掉 sd §量測 的推算。**序列標註 200,000 筆任一種資料庫、閒置時的牆鐘到 270 秒，或任何一次一個行程的記憶體最高超過 512 MB，就停下來**，把數字寫進 issue #1419 等決定，不自己改上限、分頁或公式；三元組的時間也照這個條件。512 MB 含 Python、應用程式與一頁作答；另把每一種算法一格計數的大小記下來，和 750,000 格的上限對一次（sd §記憶體的上限）。驗證：sd §量測 有兩種資料庫的實測數字與跑法（D2；等 1.2） [@backend-developer]
  - 2026-12-24 第一次量時記憶體超過 512 MB；主 session 決定改成一筆一筆解開作答，分頁、格數上限與公式不變，改完再量就在上限內

## 2. 純算法

這一組不碰資料庫，也不接上產品。都放 `TK/iaa_measures/`，收「一筆樣本裡每位標記員的值」，用精確的整數與分數（D1、D3）。

- [x] 2.1 `TK/iaa_measures/summary.py` 與 `__init__.py`：共同的結果型別、簡單平均、`std`（除以對數減 1，少於兩對是空值）、第 12 位的四捨五入與負零、sd 原因表的八個代碼依序判斷。先寫失敗的 `BT/unit/task/iaa_measures/test_summary.py`：一對、兩對、略過算不出來的一對；主指標「無法計算」時沒有 `std`；1 到 3 先於公式的原因；巨集平均缺一部分、全缺而原因相同、全缺而原因不同（`no_computable_target`）；`-0.0`。同一檔放五個算法共用的格數計數器（750,000 是一個常數，測試可以給小的數）：恰好到上限可以，要新增下一格的那一刻就丟永久性失敗 `too_many_pairs`，不帶任何內容；同一格再累加不多算。驗證：該檔；「後端檢查」（D1；spec「標準差來自兩兩之間的一致性」「剛好等於門檻時不受尾數誤差影響」） [@backend-developer]
- [x] 2.2 `TK/iaa_measures/nominal.py`。先寫失敗的 `BT/unit/task/iaa_measures/test_nominal.py`：sd 算例 A（`0.5625`、`std` `0.57735026919`）、算例 B（Krippendorff 2011 第 9 頁，逐格抄進測試，`0.743`）、全部相同是 `no_variation`、只有一人標的樣本不影響數值；一對一格，超過就停。驗證：該檔；「後端檢查」（sd §單一標籤） [@backend-developer]
- [x] 2.3 `TK/iaa_measures/label_set.py`。先寫失敗的 `BT/unit/task/iaa_measures/test_label_set.py`：sd 的手算算例與 z 被排除；以完整路徑為標籤；子孫不併進祖先；設定裡沒人選的次數是 0；次數含只有一人標的樣本；恰好 5 次不排除；全部排除是 `all_labels_rare`；某個標籤每個人都選是那個對象的 `no_variation`；格數是「配對 × 用到的標籤」，稀有的也算，超過就停。驗證：該檔；「後端檢查」（sd §多標籤） [@backend-developer]
- [x] 2.4 `TK/iaa_measures/icc.py`，分數以十進位轉成精確值。先寫失敗的 `BT/unit/task/iaa_measures/test_icc.py`：sd 算例 A 到 E；剛好 `-1`（`0.2 0.4`、`0.5 0.3`、`0.4 0.2`）；`1 2 – –`、`– – 3 4` 無解；只有一筆共同樣本；所有分數相同；三個維度缺一個的平均 `-1.071428571429`；大於 1 時直接給變異數成分測；整數與小數混用；格數是「配對 × 維度」，超過就停。驗證：該檔；把精確值換成浮點數時「剛好 -1」會紅（試過、不提交）；「後端檢查」（sd §單維度、多維度；clarification Q2、P1） [@backend-developer]
- [x] 2.5 `TK/iaa_measures/entry_f1.py`，值是一組合併鍵。先寫失敗的 `BT/unit/task/iaa_measures/test_entry_f1.py`：sd 的手算算例（`0.722222222222`、`0.254587538609`）；完全不同是 `0`、完全相同是 `1`；沒有共同樣本的一對略過；每一對 5 個裡 4 個相同時恰好 `0.8`；一對一格，超過就停。驗證：該檔；「後端檢查」（sd §實體辨識、關係識別） [@backend-developer]
- [x] 2.6 `TK/iaa_measures/unitizing.py`。先寫失敗的 `BT/unit/task/iaa_measures/test_unitizing.py`：累加器跑 sd 的四個手算算例（含三人的 `0.585890909091`）與兩筆各兩段的 `-0.225`；累加器和「逐字元算出整個重合矩陣」的對照程式比，用固定種子的隨機資料，含缺人的連續體，ℓ、ℓ_c、D、S 與 uα 都相同；公開實作 `KrippendorffUnitizedAlpha` 的算例**只測「由五個量算 uα」的函式**，輸入 ℓ_φ = 51.5、ℓ_k = 98.5、D = 117、S = 2541，和 `0.5671992508994135` 差小於 10⁻¹²，測試註明出處、只有一個標籤，以及原始區段有縫、不得餵給累加器；整份只有一種值是 `no_variation`；相鄰的同標籤片段各算一段；每一段人數相同時，合起來等於接成一條長文；片段加倍時走過的步數也只加倍；一對用到的每個標籤各一格，「沒有標」也是一格，超過就停。`0.474` 那個算例不列入，註解寫理由。驗證：該檔；「後端檢查」（sd §序列標註；clarification Q3） [@backend-developer]

## 3. 讀真正的作答

- [x] 3.1 `TK/answer_values.py` 加公開的 `answer_entries(presentation, value)`，檢查作答改用它，鍵名仍只有一處。先在 `BT/unit/task/test_answer_values.py` 加失敗的測試：四種形狀各回自己的各筆，文字沒有各筆。驗證：該檔與 `BT/unit/task/test_answer_check.py`；「後端檢查」（sd §元件） [@backend-developer]
- [x] 3.2 讀一頁作答：新檔 `TK/repository/iaa_answers.py` 的 `IaaAnswerRepository.page`，條件與欄位照 sd §讀作答，不 join 審核、仲裁、切分或受保護的表；由 `TK/repository/__init__.py` 匯出；加進 `critical-coverage.json` 的「答案隔離」。先寫失敗的 `IT/test_iaa_answers.py`：草稿與放棄的不讀、被排除的不讀、停用與移除的人照讀、別的回合不讀、超過 100 筆時不漏不重、每一頁語句數相同；攔下實際的 SQL，確認沒有碰受保護的表。驗證：兩輪；「後端檢查」（spec「只用標記員自己的原始作答逐回合計算」） [@backend-developer]
- [x] 3.3 `TK/service/iaa_answer_source.py` 的 `RoundAnswers`：每人每筆先選紀錄、再看有沒有效，數有效標記員與樣本，算 `input_digest`，讀完一頁就結束讀取的交易。先寫失敗的 `IT/test_iaa_answer_source.py`：同一帳號兩段身分、較早的勾「無法判定」、同一時間取 `id` 較小的；整合模式的關係也是缺值；同樣的資料摘要相同、換一份作答就不同、摘要裡沒有內容；計算一頁時沒有開著的交易。會直接讀內容時也加進 `critical-coverage.json`。驗證：兩輪；「後端檢查」（D4；等 3.2） [@backend-developer]
- [x] 3.4 原文長度：`DS/repository/public_items.py` 加同步的讀取，新檔 `DS/service/public_lengths.py` 的 `iter_public_lengths`，和 `DS/service/public_values.py` 共用解開一筆的程式，由 `DS/service/__init__.py` 匯出；新檔 `TK/service/iaa_text_lengths.py`（D5：全部欄位一起轉成文字，再只留輸入）；`backend/pyproject.toml` 加一條放行，註解寫理由與 `#1419`、`D12`；`BT/unit/import_tree.py`、`BT/unit/test_contract_exemptions.py`、`BT/unit/test_module_independence_exemption.py` 改成 12 條；兩個新檔加進 `critical-coverage.json`。先寫失敗的 `BT/integration/dataset/test_public_lengths.py`（受保護的欄位指名了也沒有值、超過 100 筆拒絕、一次只解開一筆）與 `IT/test_iaa_text_lengths.py`（同一筆和 `TK/service/annotation_writes.py` 檢查位置用的文字長度相同：項目對、`1.10`、表情符號、JSON 加參考欄位、超過縮排上限）。驗證：以上兩輪；`uv run lint-imports`；「後端檢查」（spec delta `backend-code-boundaries`） [@backend-developer]

## 4. 接上計算，還不指名

- [x] 4.1 介面與結果格式：`TK/iaa_calculation.py` 的 `IaaOutcome` 加 `std`、`annotator_count`、`item_count`、`targets`（都有預設值），新增 `IaaTarget`，`IaaRequest` 加凍結的整份設定；`TK/service/iaa_computation.py` 寫第 2 版的 `per_output`、沒有自動指標的略過；`TK/iaa_calculators.py` 的 `for_output` 照 sd §誰指名算法 的四步，對照表與 `selector_for` 移到新檔 `TK/service/iaa_registry.py`，`TK/service/__init__.py`、`TK/tasks.py` 與測試改 import。先改成失敗的 `BT/unit/task/test_iaa_calculation.py`、`test_iaa_calculators.py`、`IT/test_iaa_computation.py`：自由文字不列入、只有自由文字時算法識別是 `none`、有指標沒有算法與不在名單上的都是 `calculator_unavailable`、替身打開時照舊；非有限的 `std` 與對象的值被拒絕；替身的 `std` 與兩個計數是空值。驗證：以上與 `IT/test_iaa_{eager,retry,overdue,schedule,isolation,task_retries}.py` 兩輪；「後端檢查」（D8、D9；spec delta `iaa-calculation` 的兩條 MODIFIED） [@backend-developer]
- [x] 4.2 五個實作：新檔 `TK/service/iaa_answer_calculators.py`，把讀取接到 2 的累加器，標籤的選項用 `TK/answer_settings.py` 的 `answer_rules`、維度用 `dimension_names`、同一筆用 `merge_key`；登進 `TK/service/iaa_registry.py`，**`TK/output_types.json` 還不改**。資料工具放新檔 `BT/support/iaa_answers.py`（一個已結束的回合與每人每筆的作答，直接寫資料表）。先寫失敗的 `IT/test_iaa_measures_labels.py`（05-02-S92、S93、S94、S128、S209）、`IT/test_iaa_measures_scores.py`（S127 與 ICC 的情境）、`IT/test_iaa_measures_entries.py`（S198 到 S202，每一則至少兩筆樣本；uα 兩筆的 `0.833333333333`；項目對的 `-0.225`；`answer_out_of_text`；把上限設成小的數時是 `too_many_pairs`，回合算失敗、沒有重試、沒有結果；對話串的序列標註照 D10，#1318 還沒進來是 `unsupported_position`，已經進來是每一則各一段）。驗證：三檔兩輪；移掉合併鍵的段落或發言時 S198、S199、S202 會紅（試過、不提交）；「後端檢查」（等 4.1、3.4） [@backend-developer]
- [x] 4.3 誰算進去：新檔 `IT/test_iaa_measures_inputs.py`，涵蓋 spec「只用標記員自己的原始作答逐回合計算」的十個 Scenario（05-02-S111 到 S114、03-03-S227、04-02-S101、例外池、移除後又加入、兩份作答、整合模式）與「沒有定義時是無法計算並記下原因」裡 S95、S212、S222、全部相同、評分沒有定義。審核員的修正以現有的歷程資料寫入；例外池還沒有資料表時，以讀取的 SQL 沒有碰它證明，並在測試註明。有錯就在這個 task 修。驗證：兩輪；「後端檢查」（等 4.2） [@backend-developer]

## 5. 在登錄檔指名，概覽有真的數值

- [x] 5.1 `TK/output_types.json` 七種加 `iaa_calculator`，自由文字不加（D9）。先改成失敗的 `BT/unit/task/test_output_types.py`、`test_iaa_calculators.py`：每一種有指標的都有指名，沒有指標的都沒有；`BT/lint/test_answering_no_type_names.py` 的清單加 `TK/iaa_measures/` 與本單每個新檔；`IT/test_iaa_computation.py` 加「名單多一種輸出類型時只改登錄資料」。原本靠「沒有算法」的測試改用自己的登錄內容。驗證：以上與 `BT/unit/task`、`IT/test_iaa_*.py`、`IT/test_task_output_type_catalog.py` 兩輪；「契約不變」；「後端檢查」 [@backend-developer]
  - 「名單多一種輸出類型時只改登錄資料」已在 4.1 寫進 `IT/test_iaa_measures_labels.py`，不再抄一份
- [x] 5.2 概覽與就緒：新檔 `IT/test_iaa_overview_results.py`（03-03-S370、S371、S372、S376、剛好等於門檻、兩人完全相反是未通過、舊結果的自由文字不顯示）與 `IT/test_iaa_quality_ready.py`（05-02-S96、S115 到 S118，用 `BT/support/lifecycle.py` 的真端點），結果都由真正的作答算出來。預期不必改產品程式；要改 `TK/round_agreement.py` 或 `TK/run_progress.py` 才會過時停下來回報。驗證：兩檔與 `IT/test_task_overview_agreement.py`、`IT/test_task_cycle_closure.py` 兩輪；「後端檢查」（等 5.1） [@backend-developer]

## 6. 重新排入與再量一次

- [x] 6.1 替身的回合重新排入：新檔 `TK/service/iaa_recompute.py`（`IaaRecomputeService`）；查詢與狀態推進放新檔 `TK/repository/iaa_recompute.py`（`IaaRecomputeRepository`），共用的 SQL 建構函式只留在 `TK/repository/iaa_jobs.py`，新檔 import 它、不另抄；送出的參數和 `TK/service/iaa_schedule.py` 共用一個函式；`TK/tasks.py` 加 `requeue_stand_in_iaa_rounds`，`backend/app/worker.py` 登記在 `fail_overdue_iaa_jobs` 之後。先寫失敗的 `IT/test_iaa_recompute.py`：spec delta「替身算過的回合換成真正的結果」的五個 Scenario；任一步改不到列就整筆 rollback；和人工重試同時發生時只成立一次（PostgreSQL 兩條真的連線）；送出時沒有開著的交易；記失敗時資料庫也不能用；log 只有 sd 那幾個欄位。改 `BT/unit/task/test_iaa_task.py`、`BT/unit/test_worker_assembly.py`、`BT/unit/test_run_daily_jobs.py` 的清單。驗證：以上兩輪，`IT/test_iaa_{schedule,retry,eager}.py` 不改就過；「契約不變」；「後端檢查」（D6；等 5.1） [@backend-developer]
- [x] 6.2 用正式的程式再量一次：1.2 的資料，經 `IaaComputationService.run`，兩種資料庫，七種輸出類型的 10,000 筆，序列標註與三元組的 200,000 筆，另加 1.3 的兩種人數，七種都量；記同樣的數字，寫進 sd §量測 與 issue #1419。停下來的條件同 1.3，270 秒與 512 MB 都算；另跑一次剛好在 750,000 格以下的維度，那是一格最大的一型。新檔 `IT/test_iaa_volume.py` 守住不隨筆數變的事：200 筆與 2,000 筆的語句數只差頁數的倍數，同時留在記憶體的作答不超過一頁。驗證：該檔兩輪；數字與跑法已寫下（D2；等 5.1） [@backend-developer]

## 7. 從試標走到正式標記

- [x] 7.1 新檔 `IT/test_iaa_trial_to_official.py`：照 sd §測試的審核來源 的四步，替身關著、以行程內執行；試標、作答、讀概覽、開始正式標記都走真的端點，審核用 `BT/support/closing.py` 的 `FixedReviews`，不改產品的 `REVIEW_PROGRESS`，也不改 `closing.py`。概覽的數值要等於手算的值，結果沒有 `stand-in/1`。檔頭註明真的從畫面走一遍由 #1350 驗。驗證：兩輪；「後端檢查」（D7；issue #1419 §驗收條件 第 2 項；等 5.2） [@backend-developer]
- [x] 7.2 真的算法經真的佇列：`IT/test_iaa_queue_redis.py` 加一則，標 `redis`，由 CI 的 `backend-redis` 執行。`worker_app(..., stand_in=False)`、真的 Redis 與真的 worker 從 `scoring` 取走；任務有單一標籤與自由文字，用 `BT/support/iaa_answers.py` 寫三位標記員真正提交的作答（同 spec「被移除的標記員的既有標記仍計入」）。斷言回合與工作都是完成、結果只有單一標籤、數值恰好 `0.5625`、`std` `0.57735026919`、算法識別是 `nominal-alpha/1`，不是 `stand-in/1`；佇列的訊息只有工作識別。原本用替身的那一則留著。先寫測試：把 `TK/output_types.json` 的指名拿掉時會紅（試過、不提交）。驗證：`cd backend && TEST_REDIS_URL=redis://... uv run pytest -m redis tests/integration/task/test_iaa_queue_redis.py` 0 skipped；「後端檢查」（spec delta `iaa-calculation`「真佇列與行程內執行的結果相同」；等 5.1） [@backend-developer]

## 8. 隔離

- [x] 8.1 新檔 `IT/test_iaa_measures_isolation.py`：spec「各標籤與各維度的值存下來而不給任何角色」「計算碰不到答案，紀錄不含內容」的五個 Scenario。標準答案、切分與受保護欄位換掉之後結果內容與摘要相同；七種各走一次算完、無法計算、算失敗與重新排入，log、例外與失敗代碼沒有 `CANARY-`、數值、樣本與成員的識別；標記員的回應用 `BT/support/leak_calls.py` 全部走一次。每一種搜尋都先在放了 `CANARY-` 的樣本上證明會失敗。驗證：該檔、`IT/test_iaa_isolation.py`、`BT/lint/test_answer_isolation_paths.py` 兩輪；本單每個列進 `critical-coverage.json` 的檔案分支覆蓋率 90% 以上；「後端檢查」（等 6.1） [@backend-developer]
  - 執行紀錄那一條放在 `IT/test_iaa_measures_logs.py`，兩檔共用的搜尋在 `BT/support/iaa_leaks.py`

## 9. 文件與收尾

- [x] 9.1 常駐文件依實作更新：`docs/diagrams/architecture/backend-modules.mdx`（§試標 IAA 計算 與類別圖、§dataset、每日工作與設定的表、測試共用、§已知限制 換成最大回合的時間界線與 750,000 格的上限，§失敗代碼 加 `too_many_pairs`、`answer_out_of_text`、`unsupported_position`、決策紀錄）；`docs/diagrams/architecture/data-table-dictionary.mdx` 的 `task_trial_iaa_result`（第 2 版的鍵、拿掉 `small_sample` 與 `method_note`、決策紀錄），ER 沒有變更；`docs/development/architecture.mdx` §非同步任務 拿掉三個沒有安裝的套件；`docs/development/workflow/local-development.mdx` §每日工作 加手動重新排入與重複到 `complete=true`。uα 哪些對過、哪些沒有、多段合併是本專案的延伸，寫進 backend-modules。驗證：`pnpm check:specs`、`pnpm check:er`（等 6.2） [@backend-developer]
- [x] 9.2 `scenario-ledger.json`：sd §常駐文件異動 列的 13 筆與新增的 `05-02-S93`、`S94`、`S95`、`03-03-S227`，照 `clarification.md` §移出本次的驗收標準；整條驗完的（05-02-S198 到 S202、S209）結清，還有另一半的改指接手的 issue，前端與後端都有測試的寫主責。驗證：`node scripts/check-scenario-coverage.mjs --page 05-02,03-03,04-02` 對下表的編號沒有 `EXPIRED`、`NO_OWNER`、`EXEMPT_WITH_TESTS`、`UNKNOWN_ID`（等 7.1） [@backend-developer]
- [x] 9.3 最後一次併入 `origin/main`，照 design D10 對六張單再查一次，這段時間才進來的改走「已經進來」那一欄。**#1318 進來了就在這裡把長度改成每一則各一個**（`TK/service/iaa_text_lengths.py`、`TK/service/iaa_answer_calculators.py`、`IT/test_iaa_text_lengths.py`、`IT/test_iaa_measures_entries.py`），拿掉 `unsupported_position` 與它的測試；沒有進來就在 issue #1318 留言，寫明由它接手這一步與要改的檔案。跨模組放行的條數以合併後的為準，spec delta 不符時回報由 `planner` 改。驗證：issue #1419 的留言同 1.1 的寫法；受影響的測試兩輪；「後端檢查」 [@backend-developer]
  - 2026-12-24：#1338、#1280、#1414、#1318 都已併入，走「已經進來」那一欄；長度改成每一則各一個，`unsupported_position` 已拿掉。#1327 與 #1258 還沒進來
- [x] 9.4 收尾：重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致（預期沒有差異）；跑全部的 `BT/unit/task`、`IT/test_iaa_*.py`、`IT/test_task_overview*.py`、`IT/test_task_lifecycle*.py` 兩輪與「後端檢查」；`pnpm exec openspec validate iaa-computing --strict`。驗證：以上都通過，工作區乾淨 [@backend-developer]

## 驗收列由哪個 task 主責

| 編號                                                 | 主責 | 本單驗到哪裡                |
| :--------------------------------------------------- | :--- | :-------------------------- |
| 05-02-S92、S127、S128、S198–S202、S209               | 4.2  | 整條                        |
| 05-02-S93、S94                                       | 4.2  | 計算；畫面的清單 #784       |
| 05-02-S111–S114                                      | 4.3  | 整條                        |
| 05-02-S95、S212、S222                                | 4.3  | 計算；原因文字與徽章 #784   |
| 03-03-S227                                           | 4.3  | IAA；完成率與標記分布 #1258 |
| 04-02-S101                                           | 4.3  | IAA；差異比對 #1229         |
| 05-02-S96、S115–S118                                 | 5.2  | 整條                        |
| 03-03-S370、S371、S372、S376                         | 5.2  | 由真正的作答得到的數值      |
| issue 的驗收條件「從試標走到正式標記，全程不用替身」 | 7.1  | 從畫面走一遍 #1350          |

## 哪些檔案和別張單共用

`TK/service/__init__.py`、`TK/repository/__init__.py`、`TK/tasks.py`、`TK/answer_values.py`、`TK/output_types.json`、`backend/app/worker.py`、`backend/pyproject.toml`、`critical-coverage.json`、`scenario-ledger.json`、`DS/service/public_values.py`、`BT/unit/import_tree.py`、三份常駐文件。只加自己的幾行；先後見 D10。
