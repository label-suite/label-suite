# Design

## Context

設定檢查已經是一條共用路徑：建立任務、儲存任務設定、啟動時檢查預設與範本，都走 `validate_output_settings` 的 `_dimension`；前端有另一份檢查器，兩端讀同一份案例清單（`backend/tests/unit/task/output_settings_cases.json`）。畫面上，設定欄位的錯誤今天只在面板最下方一行，且 `FieldProblem` 只拿到第一個問題。後端類別與流程見 [system-design.md](system-design.md)，端點與規則代碼見 [api-contract.md](api-contract.md)，畫面見 [ui-design.md](ui-design.md)。動機見 [proposal.md](proposal.md)，不在此重述。

## Goals / Non-Goals

**Goals:**

- 「間距不大於最大值減最小值」一條規則，前後端同名同序、答同一份案例清單（system-design §規則定義）。
- 設定欄位的錯誤兩處顯示，新增任務與任務詳情共用同一個面板（ui-design §欄位與訊息）。
- 小數不被浮點誤差誤判。
- 三種輸出類型的「允許無法判定」關不掉，三個入口（畫面、設定檔、直接送平台）結果相同（system-design §接手的八條 A）。
- 輸出欄位每一筆都有值才預填（同上 B）；位置以字元計，換算只在一處（同上 C）。

**Non-Goals:**

- 不改 `docs/specs/`、PRD、`design/prototype/`、`design/system/tokens/`；不遷移既有資料；不替「最大字數」「最多可選數量」新增專用句子；不替發布加重驗關卡（clarification Q5、Q9）。
- 不做標記工作區那一側的預填與位置（#778）。
- 不新增端點、錯誤碼、資料表（api-contract、system-design §資料模型異動）。回應只多兩個欄位：`BooleanField.alwaysOn` 與 `getTaskDataset` 每一欄的 `emptyListCount`。

## Decisions

1. **用整數比較，不用浮點。** 依最長小數位數把三個數換成整數再比（system-design §規則定義 1、2）。替代方案：容差比較（例如差小於 1e-9）。不選，因為容差要挑一個數字，前後端各自實作時邊界容易不一致；整數比較沒有容差，答案由輸入決定。最小值與最大值的比較一起改，避免同一個維度的兩條規則用兩種算法。
2. **超過 20 位小數退回浮點，兩端一致。** 理由與界線見 system-design 規則 6；顯示的差四捨五入到 15 位有效數字（clarification Q8），案例清單放一個極長小數固定兩端答案相同。替代方案：拒絕超過 20 位的輸入。不選，因為這會新增一條規格沒有的卡控。
3. **規則掛在欄位種類 `dimension`、`dimension_list` 共用的檢查上，不看任務類型。** 符合 Hard Rule 5（system-design §分層與類別）。
4. **新代碼 `step_exceeds_range` 沒有參數，訊息由前端依自己的語系檔產生並自己算差。** 後端訊息固定英文、不帶數值（api-contract §規則代碼）。替代方案：後端回差值參數。不選，因為前端本來就持有三個數，多一個參數就多一個要保持一致的來源。
5. **前端問題清單由「第一個」改成「全部」。** `stepTwoProblems` 本來就回全部，宿主把全部傳進面板，彙總仍只取第一個（ui-design §元件樹）。每個控制項只顯示依代碼順序的第一個問題，所以同欄位多問題不會堆疊。
6. **欄位下方訊息沿用共用的 `FieldError`，不新增元件。** 加 `overflow-wrap:anywhere` 與 `min-w-0`，一次解決兩處的長名稱（ui-design §響應式與 a11y，clarification Q7：換行不截斷）。`aria-describedby` 改指欄位自己的訊息，不再指向最下方彙總（clarification Q1）。
7. **已存草稿一打開就檢查；已發布任務凍結不檢查。** 新增任務還原草稿後本來就立刻檢查，任務詳情照同一套（clarification Q4）。發布不呼叫設定檢查，本單不加（clarification Q5）。
8. **預覽滑桿的停點由前端自己算，拖曳與鍵盤共用。** 停點是最小值、每次加一個間距、最後一格是最大值（ui-design §預覽滑桿的停點）；原生滑桿的間距只會停在最小值加整數倍，到不了最大值，所以拖曳改成連續移動、放開落到最近的停點。替代方案：保留原生間距、只在數字框允許最大值。不選，因為規格 S228 要求滑桿最後一格停在最大值。
9. **端對端與元件測試分工。** 建立端點存不下間距過大的草稿，所以「已存草稿一打開就顯示」與「已發布凍結」由元件測試以替代回應證明；端對端只測編輯中改成過大再改好（clarification R1）。
10. **契約要改，重新產生，不手改。** `BooleanField` 多 `alwaysOn`，`getTaskDataset` 的每一欄多 `emptyListCount`，所以兩份 `openapi.json` 與前端的 client 都有差異；間距的規則代碼不在契約裡，不造成差異。`error-codes.mdx` 與 `endpoint-authorization.mdx` 不改（api-contract §常駐文件異動）。`backend-modules.mdx` 的「規劃中」由後端依程式改成現況。

以下是接手的八條。做法在 system-design §接手的八條，這裡只寫開發時還要知道的事。

11. **先騰出行數再加程式。** 後端每個檔案最多 400 行（`test_size_limits.py`）。`output_settings.py` 已有 398 行，放不下 `keep_always_on`。先把 `default_settings` 搬到 `output_settings_parts.py`（216 行），原處照樣轉出這個名字，呼叫端不改。`output_settings_rules.py`（323 行）放得下 `_scaled` 與 `always_on_keys`。`settings_update.py` 已有 396 行，不要再加。前端每個檔案最多 300 行：`dataset/worker-messages.ts` 已有 285 行，要省著加；整理的程式寫在 `draft-settings.ts`（112 行）。後端有三個測試檔也快滿了，新的案例放新檔案（檔名見 tasks 第 4 組）。替代方案：登記例外。不選，因為搬一個函式就夠。
12. **`syncEditor` 裡先整理，再判斷要不要重寫設定內容。** 現在設定內容有未儲存的改動時，`syncEditor` 一開始就回傳；整理要放在這個判斷之前，不然那種草稿的開關仍是關的。沒有變就回同一個物件，`unchanged` 的比較才成立。
13. **`setTaskNewOptions` 第一次拿到選項時也要走一次 `update`。** 暫存可能比選項先還原，那時沒有宣告可以整理（system-design A「瀏覽器暫存」）。
14. **`keptOn` 看整理之前的內容。** 整理之後就看不出誰被關過。順序是解析、記下哪幾種寫成 `false`、整理、檢查；檢查沒過就不回 `keptOn`。
15. **找比較的那一行，不找函式名稱。** 「有沒有改變」是 `service/settings_write.py` 的 `new_values` 裡的 `payload == row.config_payload`。改的是這一行，所有用 `new_values` 的儲存都跟著對。`settings.py` 沒有 import `settings_write.py`，所以可以直接用 `stored_settings_of`。
16. **開關卡的外層是 `<label>`。** 固定時點卡片任何地方都不得改值，所以 `onCheckedChange` 不呼叫 `onChange`，不只靠樣式。說明放在 `<label>` 外面。
17. **缺值的欄位只影響 `firstValues`、`selectionCounts`、`errors`。** 只選關係識別時，既有實體也來自預填，所以那一欄有缺值就沒有既有實體，畫面顯示原本的提示。那句提示說「需要資料集裡已有實體」，和「有一筆沒有值」不完全相同；規格沒有另一句，本單沿用。第一步已經說明這一欄不會預填。自由文字另外看 `sources`，所以 `typePrefill` 對沒有第一筆值的類型不給欄位，不然會誤顯示「無法預覽」。
18. **位置的檔案不依賴任何東西。** `text-positions.ts` 只收文字與數字，不 import、不讀設定。#778 搬走時只改 import 的路徑。它自成一組（tasks 第 2 組），不等契約，先做完就能先給 #778 看。
19. **S272 與 S275 的主要證明用真的檔案跑。** 位置與缺值都從 Worker 讀檔開始，元件測試會跳過那一段。S393 也用端對端：建立端點存不進 `false`，由 `e2e/shared/task_db.py` 把存著的值改成 `false`。

20. **空清單只多數一次，依用途換算只有一處。** 讀檔時不知道用途，所以「缺值」的定義不改，另外數空清單；換算寫在 `outputCounts`（system-design B「先數清楚空清單」）。覆蓋率、缺值那一句與整欄要不要預填都呼叫它，三處不會不同。替代方案：把 `isMissingValue` 改成吃用途。不選，因為認形狀、清單標題與輸入欄位的檢查也用它，改了會動到不相干的地方。
21. **平台與瀏覽器各數一次，靠共用案例保持相同。** 任務詳情沒有檔案可以重讀，數字只能由平台給。`emptyListCount` 是必填的回應欄位，所以契約、client 與任務詳情的對應要一起提交。

## Risks / Trade-offs

- **行為上的破壞性變更**：過去能存的間距過大設定，現在建立與儲存都回 400。已發布任務不重新檢查，所以不受影響；間距過大的草稿只會出現在開發環境（clarification Q5）。回滾：還原前後端兩份程式與案例清單即可，沒有資料遷移。
- **前後端比較不一致**：兩份實作各用 `Decimal`／`BigInt`。緩解：共用案例清單含 0.1 步進、超過 20 位與順序的案例，兩端都要過；後端與前端測試先紅後綠。
- **#1200 還沒合併進 `main`**：它的程式已在本分支，之後只剩小修。本單等它合併並封存才開工，併入後先核對名稱與規格原文（tasks 第 1 組）。契約與 client 一律重新產生；`frontend-routes.mdx`、`backend-modules.mdx` 與語言檔若衝突，兩邊的內容都留。
- **#1200 封存之前，本單的規格還不能封存**：delta 用了它改過的標題「標記設定檔的設定檢查」。`openspec validate --strict` 會通過，但多一行 `Archive would refuse`；併入後要消失。
- **任務詳情也有缺值那一句是解讀**：規格 03-03 沒有禁止，也沒有另外寫；依據是兩頁共用有覆蓋率的欄位預覽（clarification Q11）。寫進 PR 本文讓維護者看得到。
- **欄位下方訊息改變版面**：卡片會多一行高度。緩解：版面預期寫在 ui-design（桌面 1470、手機 390），以比對腳本與 E2E 量測。
- **舊資料庫裡的 `false` 會留著**：直接讀 `config_payload.output_configs` 的程式要先經過 `keep_always_on`。今天沒有別的程式讀這個鍵；#778 要照做。
- **#777（PR 1378）與 #1279 同時改預覽**：`segment-block.tsx`、`evidence-block.tsx` 搬到 `frontend/src/components/sample-content/`，文字框的畫法也抽到那裡；`label-preview-panel.tsx`、`span-sources.tsx`、`preview-content.tsx` 兩邊都改。本單在這幾個檔案只動 `typePrefill`，後合併的一張把兩邊的內容都留下。
- **`null` 與空清單結果不同**：有些工具把「沒有」匯出成 `null`，那一欄就整欄不預填。這是規格寫明的，第一步的說明會寫出筆數。
- **回滾**：接手的八條同樣只還原程式。已經存成 `true` 的設定不會變回 `false`，那是合法的值。
- **資料遷移與 schema**：無。沒有 Alembic migration，SQLite 與 PostgreSQL 都不受影響。
