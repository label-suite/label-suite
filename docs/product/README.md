# 產品測試用的範例資料與任務設定

這個目錄是**手動測試的素材**，從原始 repo 複製而來。它不是規格、也不是需求來源——規則一律以 [`docs/specs/`](../specs/) 為準。

同一層的 [使用者故事地圖](story-map.mdx) 不是測試素材：它把規格依使用者活動串成 story，並標出每個 story 屬於 [產品路線圖](roadmap.mdx) 的哪個 Epic。

## 出處（釘住版本，不是浮動引用）

| 項目 | 值 |
| :--- | :--- |
| 來源 repo | [`singyichen/label-suite`](https://github.com/singyichen/label-suite) |
| commit | `faf8335686863fdcf516a1c93ecd3aa49b40cf6d`（2026-11-04） |
| `example-data/` 目錄 tree | `8a84949848171d923e079d5b498aaabb948e23a1` |
| `task-configs/` 目錄 tree | `5038ce58bd6cd688782aeab78ea59ab76de29065` |
| 取得日 | **2026-11-17** |
| 複製方式 | 逐檔取用 GitHub Contents API 並**逐檔比對 git blob sha**，33 個檔全數相符 |

`faf8335` 與 [`design/system/handoff/manifest.json`](../../design/system/handoff/manifest.json) 的 `referenceDesignDocs` 釘住的是同一個 commit。

**要引用這裡的內容當事實之前，先重新比對來源。** 原始 repo 會動；本目錄是某一天的快照，不會自動跟著更新。

## 兩個目錄

### `task-configs/`（16 個）

任務型別設定。16 個檔裡有 **15 個**是 `{ task_category, input_type, typical_tasks, outputs[] }` 四個頂層鍵，`outputs[].config` 放該輸出型別的細節（例如 `single_label` 的 `label_options` 與色票）。

**例外是 `absa-va.json`**，它多兩個鍵：`cross_utterance: true` 與 `input_format: { type: "dialogue_sequence", … }`。它的 `input_type` 仍是 `single_item`，但那個 `input_format` 表示它要的是對話序列的呈現方式——只看下面那句 `input_type` 的通則會把這個設定裝錯。

這組檔是**原始專案**那個「設定」的長相，可以拿來理解硬性規則 5（**任務型別由設定驅動，新增一種不得改核心程式**）想保護的是什麼。本專案的設定契約以後端 `backend/app/modules/task/` 的 `validate_task_config` 為準，這組快照**不能直接通過**（例如多了 `task_category`、`typical_tasks`，輸出類型仍用舊名）——所以它是參考，不是本專案的規格；要拿來建任務，請用下面[「一個指令建好 16 個測試任務」](#一個指令建好-16-個測試任務)的轉換。

| `task_category` | 檔 |
| :--- | :--- |
| `classification` | `single-label`、`multi-label`、`multi-label-hierarchical`、`nli`、`review-flow-dry-run`、`review-flow-official-single`、`review-flow-official-multi` |
| `sequence` | `entity-recognition`、`relation-identification`、`sequence-tagging`、`medical-ner-re`、`absa-va` |
| `regression` | `single-dim`、`multi-dim` |
| `generation` | `free-text`、`mrc` |

`input_type` 除 `nli` 是 `item_pair` 外，其餘都是 `single_item`。

### `example-data/`（17 個）

範例資料集。**欄位依任務型別而異，沒有共通形狀**——`id`／`text` 這兩個欄位也不是每個檔都有（`mrc` 用 `article_id` 與 `question`，`nli` 用 `ID` 與 `Premise`／`Hypothesis`，`multi-dim` 用 `source`／`translation`）。

**答案欄位每個檔不一樣**，共 71 筆資料，逐檔實測如下（2026-11-17）：

| 答案欄位 | 檔 |
| :--- | :--- |
| `gold_label` | `single-label`、`review-flow-dry-run`、`review-flow-iaa-failed`、`review-flow-official-single`、`review-flow-official-multi` |
| `gold_labels` | `multi-label`、`multi-label-hierarchical` |
| `gold_entities` | `entity-recognition` |
| `gold_triplets` | `absa-va` |
| `gold_answer` | `free-text` |
| `gold_score` ／ `gold_scores` | `single-dim` ／ `multi-dim` |
| `answer` | `mrc` |
| `Label`（大寫） | `nli` |
| `spans` | `sequence-tagging` |
| `entities`、`triples`、`relation_types` | `medical-ner-re`、`relation-identification` |

**只有 5 個檔用 `gold_label`。**任何想「把答案欄拿掉」的程式都必須照這張表處理，只找 `gold_label` 會在 12 個檔留下標準答案。

檔名與 `task-configs/` **成對**，配成一組使用：`task-configs/<name>.json` 是設定，`example-data/<name>.json` 是餵給它的資料。

**唯一的例外**：`example-data/review-flow-iaa-failed.json` 在 `task-configs/` **沒有對應檔**。

它配哪一個設定，**本目錄無法回答**——來源 repo 沒有任何文件說明，資料本身也不指向特定設定（三個 `review-flow-*` 設定在 `task_category`、`input_type` 與 `label_options` 上完全相同，只差 `typical_tasks` 的敘述）。兩個可觀察到的事實供判斷：

- 它的 id 是 `oif-01`…`oif-05`，和 `review-flow-official-multi` 的 `ofm-01-reviewer-corrects-b`…**不是同一組資料**。
- IAA 至少需要兩位標記員才算得出來；`review-flow-official-multi` 的 `typical_tasks` 寫 **1 標記員**，`review-flow-dry-run` 寫 **3 標記員**。

所以要用它測試時，請自行決定載哪一個設定。**上一版的 README 曾斷言它沿用 `official-multi`，那是沒有依據的推測，已移除。**

## 一個指令建好 16 個測試任務

`pnpm run sample-tasks` 把兩個目錄轉成現行格式，檢查過後登入本機的前端，逐一送出帶資料集的建立請求，把 16 個任務建好。**只對本機環境執行**：前端位址必須在 `localhost`、`127.0.0.0/8` 或 `::1`；瀏覽器從開第一頁起就只能連這些位址，前端呼叫的 API 或任何轉址只要指向別台機器，請求一律擋下、整次執行中止，帳密不會送出。

```bash
# 先起本機前後端（例如 pnpm run dev），並準備一個有「建立任務」權限的帳號
SAMPLE_TASKS_BASE_URL=http://localhost:5173 \
SAMPLE_TASKS_EMAIL=<帳號 Email> SAMPLE_TASKS_PASSWORD=<密碼> \
pnpm run sample-tasks
```

| 參數 ／ 環境變數 | 作用 |
| :--- | :--- |
| `SAMPLE_TASKS_BASE_URL` | 本機前端位址，預設 `http://localhost:5173` |
| `SAMPLE_TASKS_EMAIL`、`SAMPLE_TASKS_PASSWORD` | 建任務的帳號；不寫進任何檔案 |
| `--check` | 只轉換與檢查，不登入、不送請求 |
| `--only single-label,nli` | 只建列出的幾個 |
| `--headed` | 顯示登入用的瀏覽器畫面 |

指令依序做三件事：

1. **轉換**：讀這兩個目錄、**不改原始快照**，把結果寫到不進版控的 `scripts/sample-tasks/out/`（每次執行重寫）。轉換內容：移除 `task_category`、`typical_tasks` 與 `absa-va` 的 `input_format`、`cross_utterance`；`single_dim`／`multi_dim` 改為 `single_dimension`／`multi_dimension`；`multi-label` 補標籤的 `id`、`children`，`multi-label-hierarchical` 補末層的 `children`；`nli` 補 `item_names`，`free-text`、`mrc` 補兩段標記說明，`medical-ner-re`、`absa-va` 補 `snap_unit`；`absa-va` 的資料補成 2 筆；`entity-recognition`、`medical-ner-re`、`relation-identification` 的實體 `type` 改為 `label`、三元組改為 `e1`／`rel`／`e2`，結束位置由「含最後一個字」改成「不含」。
2. **檢查**：帶位置的資料逐筆核對 `text[start:end]` 等於標示的文字；16 份設定逐一通過後端的 `check_first_step` 與 `validate_task_config`。任一項不過就停，不開瀏覽器。
3. **建立**：以真正的登入頁登入，再從同一個瀏覽器逐一送出 `createTask`：設定、欄位用途、來源檔、欄位分類與個資審查。不走新增任務的畫面：16 個任務的欄位分類已經寫在指令裡，不必逐一點選；走畫面的路由 E2E 檢查。平台不收沒有資料集的建立。平台數出來的筆數要和檔案相同，不同就算失敗。任務名稱是 `[範例] <檔名>`。

**重跑**：已有同名任務的就略過，**從不刪除**任何任務；要重建某一個，先在畫面上自行刪除再跑。以前建立、還沒有資料集的同名任務也會略過，所以升級後要先刪除它們，再跑一次才會有資料集；或在任務詳情編輯「基本資料」補上。

**欄位用途**：每份資料只把題目欄設為「輸入」（`mrc` 的 `background`、`multi-dim` 的 `source` 設為「佐證」），答案欄沒有用途，不當成預標記。

**欄位分類**：下面[「標準答案與硬性規則 6」](#標準答案與硬性規則-6)說的每一個答案欄都標成「受保護：標準答案」，另外 `free-text` 的 `reference`、`absa-va` 的 `incomplete_annotations` 與 `nli` 的 `Evidence` 看得出答案，也標成標準答案；其餘是「可公開」。檔案裡多了沒有分類過的欄位時，指令停下並指名，不會當成可公開送出。個資審查填「沒有個資或敏感內容」。資料定版後綁在任務上，補齊成員與審核名冊就能發布。

**測試**：轉換、位置核對、本機限制、登入與建立請求（對一個假的前端與 API 跑）都在 `pnpm run test:scripts` 裡。對真的本機前後端整段跑一次（起在空閒的連接埠、用拋棄式資料庫，跑完自行關閉）要另外執行：

```bash
node --test scripts/tests/sample-tasks-stack.e2e.mjs
```

`review-flow-*` 三組只建立任務，不推進審核流程；`example-data/review-flow-iaa-failed.json` 沒有對應設定，不納入。

## 標準答案與硬性規則 6

`example-data/` 的 **17 個檔、71 筆資料全部帶標準答案**（欄位名見上表）。

`AGENTS.md` 硬性規則 6 的原文是：

> **No test-set answer exposure** — anything an annotator can reach must never include ground-truth answers.

**規則沒有「在產品裡」這個限定。**而 `label-suite/label-suite` 目前是 **PUBLIC**，所以標註員打開 GitHub 就讀得到這些檔——不需要經過產品。照字面讀，這個目錄落在規則的範圍內。

**本目錄存在，是維護者 2026-11-17 在知情下的決定**，依據是：這些是原始 repo 已經公開發布的自撰示範資料（餐廳與電商評論之類），不是任何真實任務的測試集，所以洩漏的不是誰的評估基準。**這是風險接受，不是「規則不適用」**——不要把這段當成規則有例外。

兩條實際要守的線：

1. **不要把這裡的任一檔當成線上測試集的來源。**檔案本身就在公開 repo 裡，後端遮蔽擋不住這條路徑。
2. 真的要拿它們當測試集時，答案欄必須在送到標註員之前拿掉，而且要照上面那張表逐欄處理——那是後端的責任，不是靠這個目錄的擺放位置。

[Issue #383](https://github.com/label-suite/label-suite/issues/383) 要把本 repo 轉為私人；那之後第 1 條的理由會變，但規則本身不變。

## 和本專案其他東西的關係

- 規格以 [`docs/specs/`](../specs/) 為準；本目錄不定義任何規則。
- 畫面以 [`design/prototype/`](../../design/prototype/) 為準；本目錄不含任何畫面。
- 原始 repo 的 `design/system/` 在本專案是**參照，不是依據**（`.claude/skills/design-handoff/SKILL.md` 的**輸入表**，不是鐵律那三條）。本目錄沿用同樣的態度：它是素材，不是任何規則的來源。
