# Tasks

目標是建立指標與預設門檻的登錄表，並在抽樣設定顯示、填寫與重設目標門檻（issue #1115）。行為見 `specs/`，契約見 [api-contract.md](./api-contract.md)，畫面見 [ui-design.md](./ui-design.md)，做法見 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd）。

共同約定：

- **TDD**：每個 task 先寫會失敗的測試，再實作到通過，一起交付。測試的說明寫 spec 的 Scenario 名稱；完整驗證規格頁 Then 的測試在標題開頭帶 `[03-03-S<n>]`。
- 路徑相對於 repo 根目錄，`uv` 指令在 `backend/` 執行。不新增套件。
- **兩輪**：同一組後端測試在 SQLite 與 PostgreSQL 各跑一次：`uv run pytest <檔案>` 與 `TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（`docker run postgres:16`），PostgreSQL 0 skipped。
- **後端檢查**：`uv run ruff check . && uv run ruff format --check .`、`uv run mypy --strict app tests/support`、`uv run lint-imports`、`uv run pytest -m lint -p no:xdist tests/lint`、`uv run pytest tests/unit/test_size_limits.py`。
- **前端檢查**：`pnpm --filter frontend lint`、`typecheck`、`test`、`build`。
- **重新產生契約**：`uv run python -m app.scripts.export_openapi`，再到根目錄 `pnpm --filter frontend api:generate`；逐欄對照 api-contract，產物一起提交。之後再跑一次，不得再有差異。
- **不得修改**（#1162 正在改）：`frontend/src/features/task-management/task-new/label-config/`、`frontend/src/components/ui/button.tsx`、`frontend/src/components/ui/tokens-usage.test.ts`、`frontend/src/pages/dev-gallery/`、`e2e/shared/task-settings.ts`、`e2e/task-management/task-settings-edit.spec.ts`。型別檢查或測試若要求改它們，停下回報。
- **E2E 資料**：本單的任務內容與計算 `task-sampling` 寫入次數的函式放新檔 `e2e/shared/agreement-thresholds.ts`，由第一個用到的 task 建立；它 import `e2e/shared/task-settings.ts`，不改那個檔。
- 每個群組一個 commit，由主 session 在檢查通過後依檔案提交。可平行的兩個人不得同時提交，也不得使用 `git stash`。

**誰可以同時做**：只有第 1 與第 2 群組可平行，其餘依群組順序。兩者共用一個 worktree，所以：1.1 的兩個 integration 測試不得在 2.1 已改 model、migration 還沒寫好時執行；2.3 的完整測試等第 1 群組提交後才跑。第 3 群組起不平行，因為 E2E 會用同一個 worktree 的後端。

## 1. 登錄表與生效門檻（可平行，與第 2 群組）

- [x] 1.1 `backend/app/modules/task/output_types.json` 八項都加 `iaa_metric`；`output_types.py` 加 `IaaMetric`、載入檢查與 `OutputTypeCatalog.iaa_metric(key)`。中文名稱取 clarification 引用的 G1，英文取 ui-design §文案。先寫失敗的 `backend/tests/unit/task/test_output_types.py`：八種的名稱與門檻、三種狀態、spec「登錄內容不合規則時服務起不來」的全部案例、`0` 與 `1` 合法、程式原始碼沒有任何輸出類型的識別。同時替既有的替身補 `iaa_metric`：`backend/tests/unit/task/test_creation_options.py`、`test_iaa_calculators.py`（含子行程裡的那一筆）、`test_output_settings.py`，`backend/tests/integration/task/test_task_creation_options_isolation.py`、`test_task_output_type_catalog.py`，`backend/tests/support/iaa.py`。驗證：以上檔案通過，而且 `task-output-type-catalog` 仍恰好三個鍵（D1） [@backend-developer]
- [x] 1.2 新增 `backend/app/modules/task/agreement_targets.py` 的 `AgreementTarget` 與 `effective_targets`。先寫失敗的 `backend/tests/unit/task/test_agreement_targets.py`：有填、沒填、填 `0`、沒有預設門檻但存著舊值、名單以外的類型、順序同輸入。驗證：`uv run pytest tests/unit/task/test_agreement_targets.py`（sd §生效門檻） [@backend-developer]
- [x] 1.3 校正 `docs/diagrams/architecture/backend-modules.mdx` 的登錄與生效門檻（§03-01、§03-03 標記說明、抽樣設定與審核設定），拿掉已完成部分的「規劃中」。跑「重新產生契約」確認零差異、「後端檢查」與 `pnpm check:specs`（D10） [@backend-developer]

## 2. 目標門檻的欄位與 migration（可平行，與第 1 群組）

- [x] 2.1 `backend/app/modules/task/models/tasks.py` 加 `target_agreement_overrides`（NOT NULL、伺服器預設 `{}`、`none_as_null`、欄位註解）；以 `uv run alembic revision -m "add task target agreement overrides"` 建立接在目前 head（`45b142204bb3`）之後的 revision：up 只 `ADD COLUMN`，down 只 `DROP COLUMN`，說明寫明 down 會遺失已填的門檻。先寫失敗的 `backend/tests/integration/test_task_target_agreement_migration.py`：唯一的 head 與前一版、`task` 有列時升級得到 `{}`、存著 `{"entity_recognition": 0.755}` 時降一版再升得到 `{}` 而其他欄不變、`0`／`1`／`0.755`／`1e-7` 存讀相等、不接受 NULL。同時更新寫死 head 或欄位清單的測試：`backend/tests/integration/test_trial_iaa_result_migration.py`、`test_annotation_work_migration.py`、`test_task_creation_migration.py`、`backend/tests/integration/task/test_task_schema.py`；`test_annotation_work_schema.py` 與 `backend/tests/unit/test_check_constraints_match_migrations.py` 也寫到 `45b142204bb3`，確認不需要改。驗證：以上檔案兩輪通過（sd §資料模型異動） [@dba]
- [x] 2.2 依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`：`target_agreement_overrides` 標為已落地並寫上 revision，決策紀錄那一列改成現況。驗證：`pnpm check:er`、`pnpm check:specs` 通過（D10） [@dba]
- [x] 2.3 跑「重新產生契約」確認零差異、「後端檢查」，以及第 1 群組提交後的 `uv run pytest -m 'not redis and not lint'` 兩輪（D9） [@dba]
  - 證據：[CI run 51018295333](https://github.com/label-suite/label-suite/actions/runs/51018295333)（`4778f768`） 的 `backend-sqlite`、`backend-postgres`、`api-contract` 都通過。後端的輸入和前一次相同，所以這次沿用通過紀錄；實際跑完兩輪與「後端檢查」的是 [run 51010775402](https://github.com/label-suite/label-suite/actions/runs/51010775402)（`f680a5f0`），PostgreSQL 沒有略過。

## 3. 選項帶指標與預設門檻

- [x] 3.1 `backend/app/modules/task/schemas/creation_options.py` 加 `TaskAgreementMetricOption` 與 `agreementMetric`，`service/creation.py` 依語言填入。先寫失敗的測試：`backend/tests/integration/task/test_task_creation_options.py`（中英文八種、`{"key", "name", "settings"}` 的三鍵斷言改成四鍵）、`test_task_creation_options_isolation.py`（`probe_output` 的指標；標記員讀建立選項找不到任務資料）；`test_exported_document.py` 新增斷言：`agreementMetric` 只出現在兩個選項端點的回應，沒有任何請求帶它，也就是沒有修改登錄表的操作。後者既有的斷言受影響時一併更新。驗證：以上檔案兩輪通過（spec iaa-metric-registry、task-creation） [@backend-developer]
- [x] 3.2 校正 `backend-modules.mdx` §03-02 與 `docs/diagrams/architecture/endpoint-authorization.mdx` 的兩個選項端點；「重新產生契約」並確認與 api-contract 一致；跑「後端檢查」與 `pnpm check:specs`（D10） [@backend-developer]
- [x] 3.3 替前端的假資料補 `agreementMetric`，讓型別檢查通過：`frontend/src/features/task-management/task-new/task-new-fixtures.test-helper.ts`（中英文八種，與登錄表相同）、`task-new-draft-store.test.ts`。畫面不變。驗證：「前端檢查」通過（D8） [@frontend-developer]

## 4. 設定的讀取與抽樣設定的儲存

- [x] 4.1 讀取：`backend/app/modules/task/schemas/settings.py` 加 `TaskAgreementThresholdData`；`repository/settings.py` 多讀一欄；`service/settings.py` 收 `catalog`、以 `effective_targets` 組出 `agreementThresholds` 與 `wasReset`；`service/guideline_update.py`、`section_update.py`、`settings_update.py` 的組裝函式傳同一份目錄。先寫失敗的 `backend/tests/integration/task/test_task_settings_thresholds_read.py`：spec「每個輸出類型帶目標門檻與生效門檻」、剛建立的任務、替換目錄後補登與拿掉預設門檻、預設門檻由 `0.8` 改成 `0.85` 時沒填的跟著變而填過 `0.9` 的不變、專案負責人與審核員相同；`test_task_create_validation.py` 加「建立請求帶目標門檻被拒」：`422` 而且沒有建立任務。更新 `test_task_settings_sections_read.py` 的 `sampling` 斷言。驗證：三個檔案兩輪通過（D2） [@backend-developer]
- [x] 4.2 儲存：`schemas/settings_sections.py` 加 `TaskAgreementThresholdEntry` 與必填欄；`agreement_targets.py` 加 `check_agreement_thresholds`；`service/problems.py` 加兩個代碼；`repository/sections.py` 與 `service/section_update.py` 寫入門檻並清掉全部重設標記，`-0.0` 存成 `0.0`。先寫失敗的 `backend/tests/integration/task/test_task_thresholds_update.py`：`[03-03-S127]` 與 spec「儲存目標門檻時逐項檢查」其餘四個 Scenario、合法筆數配不合法門檻時什麼都沒存、替換目錄把 `sequence_tagging` 補登為 `0.65` 後儲存 `0.7` 得到 `200` 並讀回 `0.7`、內容沒變時 `revision` 不變、過時的 `revision` 回 `409`；純函式案例加在 `backend/tests/unit/task/test_agreement_targets.py`。替既有的呼叫補欄位：`test_task_sampling_update.py`（含 `sampling` 的整個比對）、`test_task_settings_write_authz.py`、`test_task_sections_error_echo.py`、`test_task_settings_request_size.py`、`test_task_member_writes.py`、`test_task_write_readback.py`。驗證：以上檔案兩輪通過（sd §門檻的檢查、§精度） [@backend-developer]
- [x] 4.3 `backend/tests/integration/task/test_task_settings_isolation.py` 加 spec「標記員讀不到目標門檻與生效門檻」：四次 `403`、找不到 `0.4321`，並以負責人讀得到它當對照；既有的 `test_iaa_isolation.py` 不修改也要通過。驗證：兩個檔案兩輪通過（Hard Rule 6） [@backend-developer]
- [x] 4.4 校正 `backend-modules.mdx` §03-03 標記說明、抽樣設定與審核設定、`docs/diagrams/architecture/error-codes.mdx`（兩個新規則代碼）、`endpoint-authorization.mdx`（設定讀取帶門檻）；「重新產生契約」並確認與 api-contract 一致；跑「後端檢查」與 `pnpm check:specs`（D10） [@backend-developer]
- [x] 4.5 前端的儲存把讀到的目標門檻原樣送回（只列有預設門檻而且有填的），改抽樣筆數不會清掉門檻：`frontend/src/features/task-management/task-detail/settings/sampling/sampling-form.ts`、`use-sampling-save.ts`、`sampling-section.tsx`，假資料 `settings/settings-fixtures.test-helper.ts`。先改 `sampling-form.test.ts`、`use-sampling-save.test.tsx` 的送出內容。驗證：「前端檢查」通過（D8） [@frontend-developer]
- [x] 4.6 E2E 直接呼叫儲存抽樣設定的四處補 `agreementThresholds`：`e2e/task-management/task-settings-sections.spec.ts`、`task-settings-sections-access.spec.ts`、`task-members.spec.ts`、`e2e/public-entry/task-guideline-upload.spec.ts`。`task-settings-sections.spec.ts` 的 `[03-03-S91]` 加上規格的例子（合法筆數配門檻 `1.5`），它與 `task-settings-access.spec.ts` 的 S91 標題、檔頭說明都拿掉「waits for #1115」。驗證：`pnpm --filter e2e exec playwright test` 跑這幾個檔案通過（D8） [@frontend-developer]

## 5. 檢視的指標清單與說明氣泡

- [x] 5.1 在 `frontend/src/features/task-management/task-detail/settings/sampling/` 新增 `agreement-rows.ts`：併出每個輸出類型的呈現資料，以及 D4 的三種格式。先寫失敗的 `agreement-rows.test.ts`：三種狀態、順序、`0.745` → `0.75`、`0.285` → `0.29`、`0.9` → `0.90`、`0.798` 不進位、`1e-7` 與 `1e-22` 寫成完整的小數、名單外的類型也照資料呈現；另加一則標明是 lint 的守門測試：`settings/sampling/` 底下的非測試檔都找不到八種輸出類型的識別。驗證：該檔通過（D4；Hard Rule 5） [@frontend-developer]
- [x] 5.2 新增 `agreement-metric-rows.tsx`，`sampling-view.tsx` 在抽樣筆數與最少標記者數之間畫出來，重設標示以屬性傳入。文案加進 `frontend/src/lib/i18n/locales/zh-TW/taskDetail.json` 與 `en/taskDetail.json`，指標名稱不放語言檔。先寫失敗的 `agreement-metric-rows.test.tsx` 並改 `sampling-view.test.tsx`：spec「抽樣設定逐輸出類型列出指標與生效門檻」的兩個 Scenario、「重設之後標在各自的輸出類型」的檢視那一半、平台回「測試指標甲」時照樣顯示；`frontend/src/lib/i18n/locales.test.ts` 加「語言檔找不到指標名稱」。驗證：以上檔案通過（D6） [@frontend-developer]
- [x] 5.3 把兩份語言檔的 `samplingHelpText` 換成 spec「抽樣筆數的規則放在說明氣泡」的句子，並讓氣泡在 390px 寬時留在畫面內。先改 `sampling-editor.test.tsx` 的字面；E2E 改 `task-settings-sections.spec.ts` 的 `SAMPLING_RULE`，加一則 390px 寬、中英文各一次、量氣泡左右緣，並以 `getComputedStyle` 斷言 ui-design「抽樣筆數的說明氣泡」的樣式（兩個主題）。要改到共用的 `components/ui/tooltip.tsx` 才做得到時停下回報。驗證：以上檔案通過（#1119） [@frontend-developer]
- [x] 5.4 `task-settings-sections.spec.ts` 的 `[03-03-S121]` 改驗完整的順序，標題與檔頭拿掉「waits for #1115」；校正 `docs/diagrams/architecture/frontend-routes.mdx` 的檢視部分。驗證：該 E2E 檔、「前端檢查」與 `pnpm check:specs` 通過（D10） [@frontend-developer]

## 6. 編輯、錯誤與重設標示

- [x] 6.1 `sampling-form.ts`、`use-sampling-save.ts` 與 `settings/settings-edit-store.ts`：草稿與錯誤以輸出類型為鍵、按「儲存」時檢查、只送有填的、以送出的清單把序號對回輸出類型、焦點到畫面順序的第一個錯誤。先寫失敗的 `sampling-form.test.ts`、`use-sampling-save.test.tsx`：D5 的合格寫法（`0`、`1`、`.5`、`1.`、前後有空白、全空白）與不合格寫法（`-0.5`、`-0`、`+0.5`、`1e-1`、`0.8.1`、`.`、`0,5`、`abc`、`1.5`）；**第一個類型留空時** `agreementThresholds.0` 對到第二個；不允許的類型走卡片底部；沒有預設門檻的舊值不送；清空算有變更。驗證：以上檔案通過（D5） [@frontend-developer]
- [x] 6.2 新增 `agreement-threshold-fields.tsx`，`sampling-editor.tsx` 畫在第一列與隔離開關之間；桌面一行兩組、手機一組。同時把第一列兩個標籤改成與門檻標籤相同，並補抽樣筆數的紅色 `*`。文案加進兩份語言檔。先寫失敗的 `agreement-threshold-fields.test.tsx` 並改 `sampling-editor.test.tsx`：`[03-03-S128]`（補登後的回應出現輸入框與提示值）、沒有自動指標、欄位的名稱與 `aria-describedby`、儲存中唯讀、重設標示在輸入框下方、spec「目標門檻按儲存才檢查並在各自欄位說明」的畫面部分。驗證：以上檔案與「前端檢查」通過（D9；ui-design §編輯與檢查） [@frontend-developer]
- [x] 6.3 新增 `e2e/task-management/task-settings-thresholds.spec.ts`：`[03-03-S125]`、`[03-03-S126]`、`[03-03-S148]`、`[03-03-S151]`；`[03-03-S91]` 在畫面上驗：抽樣筆數改成 20、門檻填 `1.5`、按「儲存」，沒有送出，再讀任務設定，筆數與 `revision` 都沒變。S91 的 ID 只留在這一則，`task-settings-sections.spec.ts` 與 `task-settings-access.spec.ts` 那兩則是補充，拿掉 ID；填 `0.755` 存檔後檢視是 `0.76`、再編輯是 `0.755`；清空後回到預設；1470px 與 390px 的排法；門檻錯誤的樣式以 `getComputedStyle` 斷言（兩個主題）。校正 `frontend-routes.mdx` 的編輯部分與 §已知限制。驗證：該檔與 `task-settings-sections.spec.ts`、`task-settings-access.spec.ts` 通過、`pnpm check:specs` 通過（D9） [@frontend-developer]

## 7. 改任務類型時的重設與影響確認

- [x] 7.1 規則：`agreement_targets.py` 加 `ThresholdReset` 與哪些門檻會變的函式；`task_settings_rules.py` 的 `StoredSettings` 帶覆寫、`plan_resets` 多收 `catalog` 並回 `ResetPlan`。先改 `backend/tests/unit/task/test_task_settings_resets.py`（五處呼叫的簽章與回傳）並加：三組選擇各改一組、被取消的、等於預設的、沒有預設門檻的舊值、順序。驗證：`uv run pytest tests/unit/task/test_task_settings_resets.py tests/unit/task/test_agreement_targets.py tests/unit/test_size_limits.py`（D3；sd §重設） [@backend-developer]
- [x] 7.2 `schemas/settings.py` 的 `resets` 改成以 `setting` 區分的兩種項目；`service/settings_update.py` 與 `repository/settings.py` 在同一句 `UPDATE` 清空覆寫、寫標記。先寫失敗的 `backend/tests/integration/task/test_task_thresholds_reset.py`：spec「改任務類型時目標門檻全部清空」的八個 Scenario（其中「只儲存標記設定時，目標門檻與重設標示都不變」最要緊：標記設定與基本資料共用 `_write` 與 `TaskCurrentValues`，儲存標記設定時要傳原本的門檻，不得傳空值）、「基本資料重設的目標門檻標到下一次儲存抽樣設定」的讀取結果、離開任務的類型標記被拿掉；`test_task_basic_info_impact.py`、`test_task_basic_info_update.py`、`test_task_settings_sections_read.py` 不改既有斷言也要通過。校正 `backend-modules.mdx` §03-03 調整任務設定與 §決策紀錄、`error-codes.mdx`、`endpoint-authorization.mdx` 剩下的「規劃」。驗證：以上測試兩輪通過、`pnpm check:specs` 通過（D3、D10） [@backend-developer]
- [x] 7.3 「重新產生契約」並確認與 api-contract 一致（`oneOf` 加 `discriminator`）；更新 `backend/tests/integration/test_exported_document.py` 受影響的斷言；跑「後端檢查」（D8） [@backend-developer]
- [x] 7.4 影響確認列出門檻：`frontend/src/features/task-management/task-detail/settings/impact-plan.ts`、`save-impact-dialog.tsx`、`basic-info/basic-info-section.tsx`、`settings-fixtures.test-helper.ts` 與兩份語言檔。表格照原型改成表頭沒有底色、欄寬隨內容、每列（含最後一列）儲存格下方有線。先改 `impact-plan.test.ts`、`save-impact-dialog.test.tsx`、`basic-info/basic-info-section.test.tsx`：spec「影響確認列出會重設的目標門檻」的三列、新勾類型的名稱、只有抽樣筆數時不變。驗證：以上檔案與「前端檢查」通過（D7） [@frontend-developer]
- [x] 7.5 `e2e/task-management/task-settings-thresholds.spec.ts` 加：填 `0.9` 與 `0.6`、加選生成後儲存，核對對話框、檢視與編輯的重設標示、重新整理後還在、存過抽樣設定後消失；對話框表格與重設標示以 `getComputedStyle` 斷言（兩個主題、兩種寬度）。校正 `frontend-routes.mdx` 剩下的「規劃」。驗證：該檔與 `task-settings-edit.spec.ts`（`[03-03-S92]` 不修改）通過、`pnpm check:specs` 通過（D9、D10） [@frontend-developer]

## 8. 標記員的完整旅程與畫面比對

- [x] 8.1 `e2e/task-management/task-settings-sections-access.spec.ts` 加：任務存著 `0.4321` 時，標記員以網址進不了抽樣設定，讀設定、讀選項與儲存都是 `403`，本文找不到 `0.4321`；審核員看到指標清單而沒有「編輯」。驗證：該檔通過（Hard Rule 6） [@frontend-developer]
- [x] 8.2 以 `openspec/changes/iaa-metric-registry/style-map.json` 比對原型與前端：`node scripts/compare-prototype-impl.mjs openspec/changes/iaa-metric-registry/style-map.json --frontend <網址>`，先依 ui-design §selector 對照 校正 selector。腳本來自 #1170：已合併就先併入 `origin/main`；還沒合併時從它的 worktree 執行並給本單對照檔的絕對路徑，不複製腳本。沒有登記的差異改到相符。驗證：結束碼 0，回報輸出（ui-design §版面與控制項對照） [@frontend-developer]

## 9. 最後的完整檢查

- [x] 9.1 併入最新的 `origin/main`，確認 `uv run alembic heads` 只有一個；依序執行並回報摘要：後端兩輪 `uv run pytest -m 'not redis and not lint'`（PostgreSQL 0 skipped）、「後端檢查」、「重新產生契約」零差異、「前端檢查」、`pnpm --filter e2e exec playwright test task-management public-entry`、`pnpm check:specs`、`pnpm check:er`、`pnpm test:scripts`、`pnpm exec openspec validate iaa-metric-registry --strict`；`git diff --name-only origin/main...HEAD` 沒有共同約定列的「不得修改」檔案、`docs/specs/`、`design/`；常駐文件沒有本單留下的「規劃中」。本機跑不動的項目，寫明改由 PR 的 CI 證明（D9） [@backend-developer]
  - 證據：[CI run 51018295333](https://github.com/label-suite/label-suite/actions/runs/51018295333)（`4778f768`）。`4778f768` 已併入 `origin/main`（`cbd36a2d`），後端兩輪、契約、前端、E2E、`check:specs`、`check:er`、`test:scripts` 對應的 job 都通過；後端兩輪沿用 [run 51010775402](https://github.com/label-suite/label-suite/actions/runs/51010775402)（`f680a5f0`） 的通過紀錄，理由同 2.3。
  - CI 沒有涵蓋、另外在本機確認：`alembic heads` 只有 `8d09a515c4bb`；不得修改的檔案、`docs/specs/`、`design/` 沒有差異；常駐文件的「規劃中」只剩後續的單；`openspec validate --strict` 見 `acceptance.md` §DoD。
  - 沒有證據：`hooks (macos-latest)` 沒有 runner 接手，沒有跑。它不在本項列的檢查裡，Ubuntu 與 Windows 都通過。

## Workflow follow-up

- `acceptance-verifier` 覆蓋 8 條：S125、S126、S127、S128、S148、S151，以及 S121、S91 接手的另一半；確認 S92 已驗的那一半仍通過。
- `ops` 歸檔時依驗收證據結清 `scenario-ledger.json` 指向 #1115 的 8 筆；S91 的主要證據是 `task-settings-thresholds.spec.ts`。
- `ops` 更新 `docs/specs/03-task-management/index.mdx` 的 03-03 實作進度。
- `ops` 移交 #1146：回合留存 `effective_targets` 的指標與門檻，`task_trial_iaa_result` 不另存第二份（sd §移交）；#783、#784、#785 讀同一份登錄表。
- PR 本文與 issue 列出 ui-design「待維護者確認」的項目，以及還沒有人核可過的字面：說明氣泡以外的英文（ui-design §文案，含八個指標的英文名稱），與影響確認的列名「{類型} 目標門檻」。
