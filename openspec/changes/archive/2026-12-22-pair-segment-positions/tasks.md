# Tasks

依據：行為看兩份 spec delta，做法看 [design.md](./design.md)（D1 到 D10），畫面看 [ui-design.md](./ui-design.md)，裁定看 [clarification.md](./clarification.md)（Q、P）。

共同約定：

- 路徑縮寫：`TN/` 是 `frontend/src/features/task-management/task-new/`，`PV/` 是 `TN/label-config/preview/`。其餘從 repo 根目錄起算。
- 開工前在這個 worktree 執行一次 `pnpm install`。不新增套件。
- **TDD**：每個 task 先寫會失敗的測試，確認紅燈是因為行為還沒做，再實作。測試與實作同一個 task 交付。
- **單檔測試**：`pnpm --filter frontend exec vitest run <從 frontend/ 起算的路徑>`。
- **每組提交前**都要通過：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`。下文稱「前端全套」。
- **E2E**：`E2E_BASE_URL=http://localhost:5798 E2E_API_URL=http://localhost:8798 pnpm --filter e2e test <檔案>`。先用 `lsof` 確認兩個埠空著，被占用就換；不得連或占用 `5432`、`6379`、`4331`、`5173`、`8000`。
- **提交**：一組一個 commit，只加該組的檔案。不得用 `git stash`、`git reset --hard`、`--amend`。
- **不改的檔案**：`backend/`、`docs/`、`design/`、`frontend/src/api/generated/`、`frontend/src/components/`；#1115 動過的 `TN/task-new-fixtures.test-helper.ts`、`TN/task-new-draft-store.test.ts`、`frontend/src/app/task-new-page.step-two.test.tsx`、`frontend/src/app/task-new-page.config-tools.test.tsx`、兩種語言的 `taskDetail.json`、`docs/diagrams/architecture/frontend-routes.mdx`。
- **大小上限**：每檔 300 行、每個函式 80 行（不計空行與註解）。接近的是 `PV/relation-builder.tsx`（244 行）、`PV/label-preview-panel.tsx` 的 `LabelPreviewPanel`（72 行）、`PV/span-text.tsx` 的 `SpanText`（69 行）、`PV/entity-relation-preview.tsx` 的 `UnifiedBody`（66 行）。`TN/dataset/worker-messages.ts` 已有 290 行，本單不改它。不得放寬上限。
- **單一項目的既有測試不改斷言**，例外只有寫出三元組或三格文字的幾則（4.3 列出）。型別多出的欄位可以補進測試資料。

## 1. 位置的形狀、規則、檢查與文案（畫面還不變）

- [x] 1.1 `SpanRange` 加 `segment`（數字或 `null`），相交只比同一段，吸附保留段落（D2）。先寫失敗的測試：兩段同起訖不相交、同一段照舊、`null` 對 `null` 照舊、吸附後段落不變。單一項目的呼叫處先補 `null`，讓型別通過。路徑：`TN/label-config/span-rules.ts`、`TN/label-config/snap-selection.ts`、各自的 `.test.ts`，以及型別要求補值的 `PV/` 檔案。驗證：兩個測試檔通過，`typecheck` 通過 [@frontend-developer]
- [x] 1.2 Worker 讀出 `segment` 與關係的位置，接收端**同時**照新形狀比對（D1、D3；Q6、Q8）。先寫失敗的測試：缺少與 `null` 記成 `null`、數字照原值、`"0"`、`true`、物件記成 `"invalid"` 且整欄仍認得出來；關係收文字、只有 `text` 的物件、帶起訖的物件；只有起點或沒有 `text` 時認不出來；Worker 對這幾種資料的輸出都能通過接收端；多一個不認得的欄位仍無效。`prefilledTriples` 先只取關係的文字，畫面不變。`prefilledSpans` 與 `prefilledTriples` 把範圍和兩個對象的 `segment` 帶下去，不再補固定的 `null`：預覽的型別只有數字或 `null`，這兩個函式就是收窄的地方，數字照原值，`null` 與 `"invalid"` 都成為 `null`（後者檢查完不會出現）。測試要驗 `segment` 是 1 的範圍與對象，出來仍是 1。路徑：`PV/prefill-values.ts`、新增 `PV/prefill-values.test.ts`、`TN/dataset/prefill-shapes.ts`、`TN/dataset/prefill-check.ts`、`TN/dataset/prefill-scan.test.ts`、`TN/dataset/worker-messages.test.ts`、`PV/relation-triples.ts`；測試資料要補欄位的還有 `TN/label-config/prefill/plan-prefill.test.ts`、`PV/prefill-previews.test.tsx`、`PV/relation-preview.test.tsx`、`PV/entity-relation-preview.test.tsx`。驗證：這些測試檔通過，摘要上限的既有測試不改斷言 [@frontend-developer]
- [x] 1.3 位置檢查改收輸入欄位數與每個輸入欄位的第一筆（D1、D2）。原因的順序照 `system-design.md` §位置檢查的順序；被拒絕的帶欄位、段落、起訖與原因，不帶標籤或文字；單一項目通過後段落改成 `null`。先寫失敗的測試，標題含 `[03-02-S217]`、`[03-02-S218]`、`[03-02-S219]`、`[03-02-S223]`，並涵蓋：`"invalid"`、負數、小數；一段量不出長度時另一段照查；三元組依第一個對象、關係、第二個對象只列第一個原因；關係沒有位置不拒絕；單一項目忽略段落。`firstInputCell` 改成每個輸入欄位一筆，舊的項目對案例換掉。**`draft-prefill.ts` 與 `prefilled-step-two.test-helper.tsx` 先以一段呼叫，畫面不變（D9）**。路徑：`TN/label-config/prefill/check-prefill-positions.ts`、`check-prefill-positions.test.ts`（同目錄）、`TN/label-config/draft-preview.test.ts`（被拒絕的測試資料補段落與原因）、`TN/draft-prefill.ts`、`TN/label-config/prefilled-step-two.test-helper.tsx`。驗證：該測試檔、`TN/label-config/draft-preview.test.ts` 與 `TN/draft-prefill.test.ts` 通過，`typecheck` 通過 [@frontend-developer]
- [x] 1.4 三種原因的文案與錯誤清單（Q4）。新增 `prefillRejectedInItem`、`prefillRejectedNoSegment`、`prefillRejectedNoSuchSegment`，字照 `ui-design.md` §沒帶入的預標記 的表，`prefillRejected` 一字不改；`PrefillErrorList` 依原因選句子，項目名稱由呼叫端傳入。先寫失敗的測試：中英文四句逐字比對、名稱改了句子跟著變、沒有被拒絕的就不畫。路徑：`frontend/src/lib/i18n/locales/zh-TW/taskNew.json`、`frontend/src/lib/i18n/locales/en/taskNew.json`、`PV/prefill-error-list.tsx`、新增 `PV/prefill-error-list.test.tsx`。驗證：新測試與 `frontend/src/lib/i18n/locales.test.ts` 通過；接著跑前端全套並提交 [@frontend-developer]

## 2. 兩塊的版面元件

- [x] 2.1 算出項目清單的函式與 `SegmentBlock`，通用輸入區塊改用它們（D5）。先寫失敗的測試：單一項目一項、沒有名稱；項目對兩項，名稱依序用自訂名稱、欄位名稱、「句子 A／B」，空白算沒填；沒有資料集時兩項都是範例句；一段太大時只有那一項是 `omitted`。`SegmentBlock` 有小標時是以小標命名的 `role="group"`，小標到內容 8px、長名稱折行不加刪節號。測試標記用 `preview-segment`、`preview-item-name`。路徑：`PV/preview-source.ts`、`PV/preview-source.test.ts`、新增 `PV/segment-block.tsx`、新增 `PV/segment-block.test.tsx`、`PV/generic-input-block.tsx`、`PV/label-preview-panel.test.tsx`。驗證：四個測試檔通過，「項目對的兩個小標」與「句子 A and 句子 B」兩則不改斷言 [@frontend-developer]
- [x] 2.2 `SpanSources`（D4）：依項目清單畫一塊或兩塊，標記與反白依段落分到各塊，圈選回報帶段落；還沒有預覽使用它。先寫失敗的測試：在第二塊圈選回報 `segment` 1 與從第二塊開頭算的起訖；跨塊放開、放在小標上都不回報且 `window.getSelection()` 已清空；一段是 `omitted` 時另一段照常可圈；單一項目只有一塊、沒有小標、回報 `segment` 是 `null`。`SpanText` 只加測試用的 `data-segment`，樣式不改。路徑：新增 `PV/span-sources.tsx`、新增 `PV/span-sources.test.tsx`、`PV/span-text.tsx`、`PV/span-previews.test-helper.ts`（加跨兩個元素的拖曳）。驗證：新測試與 `PV/span-text.test.tsx` 通過；接著跑前端全套並提交 [@frontend-developer]

## 3. 四種預覽分兩塊，並接上位置檢查

- [x] 3.1 `LabelPreviewPanel` 把 `inputFieldCount` 與 `itemNames` 交給每個預覽；序列標註改用 `SpanSources`。先寫失敗的測試，標題含 `[03-02-S221]`、`[03-02-S215]`、`[03-02-S222]`：兩塊與小標、「原始文本」只有一個、沒有段落編號；在第二段標 LOC；跨塊不新增；兩段同起訖不算相交，同一段照舊拒絕；改名與清空後標記還在。拒絕說明與清單的文字取自標記所在的那一段。這個預覽把項目名稱傳給 `PrefillErrorList`，測試給一筆超出範圍的，驗句子帶名稱。清單列的 key 改成包含順序（D6），測試兩段同起訖有兩列、刪一列另一列還在、沒有重複 key 的警告。路徑：`PV/marked-span-list.tsx`、`PV/marked-span-list.test.tsx`、`PV/output-preview-props.ts`、`PV/label-preview-panel.tsx`、`PV/sequence-tagging-preview.tsx`、`PV/sequence-tagging-preview.test.tsx`、`PV/label-preview-panel.test.tsx`。驗證：三個測試檔通過 [@frontend-developer]
- [x] 3.2 單獨的實體辨識改用 `SpanSources`，`useEntityMarks` 的吸附取圈選那一段的文字。先寫失敗的測試，標題含 `[03-02-S220]`：在第二段建立實體、第一段同樣的字沒有標記；在另一塊圈新的取代前一塊的反白；跨塊放開後反白與作用中的類型不變；這個預覽把項目名稱傳給 `PrefillErrorList`，超出範圍的句子帶名稱。路徑：`PV/entity-recognition-preview.tsx`、`PV/use-entity-marks.ts`、`PV/entity-recognition-preview.test.tsx`。驗證：該測試檔通過 [@frontend-developer]
- [x] 3.3 關係識別與整合預覽改用 `SpanSources`；既有實體去重的 key 帶段落（D7）。先寫失敗的測試：兩段同起訖的既有實體都有高亮；整合預覽只有一組類型 chip 與一個「目前選取」，兩塊都在白底框裡；跨塊放開後「目前選取」與 E1 不變；四種預覽在項目對都是兩塊、單一項目都是一塊；這兩個預覽把項目名稱傳給 `PrefillErrorList`，超出範圍的句子帶名稱。路徑：`PV/relation-preview.tsx`、`PV/entity-relation-preview.tsx`、`PV/relation-preview.test.tsx`、`PV/entity-relation-preview.test.tsx`、`PV/label-preview-panel.test.tsx`。驗證：三個測試檔通過 [@frontend-developer]
- [x] 3.4 帶入時以真正的輸入欄位數與每段的內容呼叫位置檢查（D9）；項目名稱已由 3.1 到 3.3 傳進錯誤清單。先把「項目對的預標記位置對到第一個輸入欄位」那一則換成新行為，確認紅燈，再接上。新測試的標題含 `[03-02-S217]`、`[03-02-S218]`、`[03-02-S219]`、`[03-02-S223]`，從資料一路驗到兩塊的標記、錯誤清單的整句與「下一步」可以點；另驗兩端跨段的三元組、改名後句子跟著變、`SECRET-GOLD` 不出現在錯誤清單。`inputFieldCount` 取自選項，不比對 `item_pair`（Hard Rule 5）。路徑：`TN/draft-prefill.ts`、`TN/draft-prefill.test.ts`、`TN/label-config/prefilled-step-two.test-helper.tsx`、`PV/prefill-previews.test.tsx`。驗證：兩個測試檔通過；接著跑前端全套並提交 [@frontend-developer]

## 4. 實體、三元組與列上的位置

- [x] 4.1 完全相同的實體只留一筆（D6、Q2）。先寫失敗的測試，單獨的實體辨識與整合預覽各驗一次：類型作用中再圈一次不新增、沒有錯誤、類型保持作用中；先圈再選類型時不新增且反白清掉；不同類型、部分重疊、不同段都照加；帶入的只留第一筆。單一項目與項目對都要有。路徑：`PV/use-entity-marks.ts`、`TN/label-config/span-rules.ts`、`TN/label-config/span-rules.test.ts`、`PV/entity-recognition-preview.test.tsx`、`PV/entity-relation-preview.test.tsx`、`PV/prefill-previews.test.tsx`。驗證：四個測試檔通過 [@frontend-developer]
- [x] 4.2 已標記清單的列加項目名稱（D8、Q5）。先寫失敗的測試：項目對的列依序是徽章、文字、名稱、位置、刪除，名稱只在 DOM 出現一次；兩段同字同起訖的兩列靠名稱分得出來；單一項目的列沒有名稱，DOM 與 class 不變。版面照 `ui-design.md` §已標記清單的列。路徑：`PV/marked-span-list.tsx`、`PV/marked-span-list.test.tsx`、`PV/sequence-tagging-preview.tsx`、`PV/entity-recognition-preview.tsx`、`PV/entity-relation-preview.tsx`。驗證：`PV/marked-span-list.test.tsx` 通過，既有案例不改斷言 [@frontend-developer]
- [x] 4.3 三元組存三個位置，列、三格與「目前選取」都寫出位置；找實體時限定同一段（D3、D7；Q3、Q5、Q7、Q8）。先寫失敗的測試，標題含 `[03-02-S216]`：跨段的三元組逐字比對 spec 的三個元素；圈第二段的「小明」時不拿第一段的，整合預覽與單獨的關係識別各一則；單一項目的列與三格有位置、沒有名稱；沒選時是「—」與「（無）」；帶入的關係沒有位置時沒有空括號，有位置時顯示。三元組的每個元素加測試標記 `relation-triple-end`。版面照 `ui-design.md` §三元組列。既有斷言只改這幾則的文字：`PV/relation-preview.test.tsx` 的 `[03-02-S101]`、「takes a highlighted entity as E1」「兩種三元組寫法都帶得進來」「退回取消上一步」、`PV/entity-relation-preview.test.tsx` 的 `[03-02-S96]`、「takes any selection as the relation trigger」「unticking starts the block over」、`PV/prefill-previews.test.tsx` 的「starts the unified preview from both prefilled columns」；還有別則失敗時停下來回報。路徑：`PV/relation-triples.ts`、`PV/relation-builder.tsx`、`PV/relation-preview.tsx`、`PV/entity-relation-preview.tsx` 與上述三個測試檔。驗證：三個測試檔通過；接著跑前端全套並提交 [@frontend-developer]

## 5. 任務詳情：沒有資料集

- [x] 5.1 為任務詳情的標記設定補測試（Q1、Q9）：項目對的整合預覽是兩塊，文字都是「台積電董事長魏哲家今天出席台北產業論壇」，小標是存著的兩個名稱；在第二塊標一筆，清單寫出名稱與位置；改名時小標跟著變；沒有錯誤清單；單獨的關係識別用「這是一段範例文本，請依目前設定完成標記。」；單一項目仍是一塊。元件與第 3、4 組共用，預期不用改程式，所以先暫時把 `inputFieldCount` 改成 1，確認新測試會失敗，再改回來，並在回報裡附失敗輸出。真的要改時只能改 `label-settings-editor.tsx`。路徑：`frontend/src/features/task-management/task-detail/settings/label-settings/label-settings-editor.test.tsx`、`label-settings-editor.tsx`（同目錄）。驗證：該測試檔通過；接著跑前端全套並提交 [@frontend-developer]

## 6. E2E

- [x] 6.1 項目對的測試資料與新增任務的旅程。`premise` 是「王小明睡著了」，`hypothesis` 是「小明今天住在台北」，兩欄都設為輸入。標題各含一個 ID：`[03-02-S221]`（上下順序、等寬、兩段 8px 間距、沒有編號）、`[03-02-S215]`、`[03-02-S216]`、`[03-02-S218]`、`[03-02-S222]`、`[03-02-S223]`。`S222` 用 `page.mouse` 真的拖曳，跨到第二塊與第二個小標各一次，並讀 `window.getSelection()` 確認已清空，之後在第二塊圈選仍可用。`S218` 與 `S223` 驗整句錯誤與「下一步」可以點。路徑：新增 `e2e/shared/fixtures/pair-datasets.ts`、新增 `e2e/task-management/task-new-pair-segments.spec.ts`。驗證：該檔全部通過，並先把 `S215` 的預期位置改錯一次，確認它會失敗 [@frontend-developer]
- [x] 6.2 兩頁的版面：任務詳情用項目對加整合預覽的設定，淺色與深色各一次，驗兩塊的底色與內距、白底框仍在；1470px 時清單列一行、名稱不寬於 96px；390px 時清單列兩行、三元組列折行、位置完整、頁面沒有橫向捲動；項目名稱用 100 個沒有空格的字。新增任務在 390px 再驗一次沒有橫向捲動。路徑：`e2e/shared/task-settings.ts`（加一份項目對的設定）、`e2e/task-management/task-settings-edit.spec.ts`、`e2e/task-management/task-new-pair-segments.spec.ts`。驗證：兩個檔案通過，既有的樣式案例不改斷言；接著提交 [@frontend-developer]

## 7. `[03-02-S210]` 的偶發失敗

- [x] 7.1 只改最後一次讀取的等待方式：`await expect.poll(() => savedRecords(page)).toBe(0)`，和同檔 `S69` 相同，產品程式不改。路徑：`e2e/task-management/task-new-create.spec.ts`。驗證：該則加 `--grep "03-02-S210" --repeat-each=20 --retries=0` 全部通過，單獨提交 [@frontend-developer]

## 8. 收尾檢查

- [x] 8.1 併入最新的 `origin/main`（#1115 要已合併；還沒合併時先做 8.2，等它合併後再做這一項）。有衝突時不得丟掉任何一邊；#1115 動過的檔案以 `main` 為準。重跑前端全套，以及 `task-new-pair-segments`、`task-new-step-two`、`task-new-step-two-handover`、`task-new-create`、`task-settings-edit`、`task-detail-access`、`task-settings-access` 七個 E2E 檔。後兩個證明標記員到不了，不新寫測試（D10）。驗證：全部通過。本機已通過前端全套、`task-new-pair-segments` 與 `task-settings-edit`；`task-new-step-two`、`task-new-step-two-handover`、`task-new-create`、`task-detail-access`、`task-settings-access` 五個檔在合併後的結果由合併前最後一次 CI（`e2e`）證明，沒過就不能合併（歸檔時 `5dad4dd7` 的 [CI](https://github.com/label-suite/label-suite/actions/runs/51039981004) 還沒跑完） [@frontend-developer]
- [x] 8.2 用 `style-map.json` 跑 `scripts/compare-prototype-impl.mjs`：`COMPARE_EMAIL=<帳號> COMPARE_PASSWORD=<密碼> node scripts/compare-prototype-impl.mjs openspec/changes/archive/2026-12-22-pair-segment-positions/style-map.json --frontend http://localhost:5798`，後端要先跑過範例任務腳本。只准校正選擇器與測試標記，不得加例外或改原型的值；有未登記的差異就修程式。路徑：`openspec/changes/archive/2026-12-22-pair-segment-positions/style-map.json`。驗證：離開碼 0，輸出附在回報；8.1 若在這之後才做，要再跑一次 [@frontend-developer]
- [x] 8.3 確認範圍：`git diff origin/main...HEAD --name-only` 沒有 `backend/`、`docs/`、`design/`、`frontend/src/api/generated/` 與共同約定列出的檔案；`pnpm check:scenarios` 的 `03-02` 沒有未對應的 `S215` 到 `S223`；`pnpm exec openspec validate pair-segment-positions --strict` 通過 [@frontend-developer]

## Workflow follow-up

- `design/system/components/` 不用改（design §設計系統文件），所以沒有另一張設計系統 PR。實作中若發現要改，不放進這張程式 PR，另開一張。
- PR 本文寫明：沒記段落的項目對資料集，帶位置的預標記不再帶入。
- 驗收後依 `.claude/agents/ops.md` 更新 03-02 所屬模組索引的實作進度，路徑是 `docs/specs/03-task-management/index.mdx`；這是歸檔階段的異動，不受 8.3 限制。
- 合併後 #1177 接著改同一個資料夾；#778 到 #781 沿用同一套段落判斷。
