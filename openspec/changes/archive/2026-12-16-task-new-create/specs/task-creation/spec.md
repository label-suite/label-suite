## ADDED Requirements

### Requirement: 建立任務依新增任務那一格放行且每個請求重看

`POST /api/v1/tasks` SHALL 在每一個請求（含同一次建立的重送）都重新判定呼叫者系統角色在 PRD「新增任務」那一格（`task.create`）的值；格開著才往下，格關閉、缺列或矩陣版本列缺漏回 `403 PERMISSION_DENIED`，沒有有效登入狀態回 `401 AUTH_REQUIRED`。判定 MUST 在讀請求內容之前完成，被擋下的請求 MUST NOT 寫入任何東西，也 MUST NOT 回任何任務。判定不讀任務角色。

來源：PRD §權限矩陣「03 新增任務」；規格 03-02 §使用角色、§建立任務 第 7 條、§卡控機制「建立者的建立任務權限在送出之後被收回」、S201；api-contract §createTask。

#### Scenario: 平台成員與系統管理員建立任務

- **WHEN** 矩陣為初始狀態，平台成員、系統管理員與 Seeder 管理員各以合法內容與各自的 `Idempotency-Key` 送出 `POST /api/v1/tasks`
- **THEN** 三者都回 `201`，`data` 恰好是 `{"taskId": "<UUID>"}`，回應帶 `Location: /api/v1/tasks/<taskId>`

#### Scenario: 權限被收回時重送也擋下

- **WHEN** 平台成員以 key `K` 第一次送出並得到 `201`；接著權限設定把平台成員的 `task.create` 關掉，他以同一個 `K` 與相同內容重送
- **THEN** 重送回 `403`，`code` 為 `PERMISSION_DENIED`、`data` 為 `null`，回應任何地方都沒有第一次建立的任務 ID；資料庫的任務數與重送前相同

#### Scenario: 新增任務那一格關掉時不看請求內容

- **WHEN** 平台成員的 `task.create` 關掉，他送出一個 `payload` 不是 JSON、也缺少 `Idempotency-Key` 的請求；另一次，矩陣上沒有系統管理員 × `task.create` 那一列，系統管理員送出合法的請求
- **THEN** 兩次都回 `403 PERMISSION_DENIED`，不是 `422`；`message` 不含 `task.create` 或角色名稱；沒有寫入任務、設定版本、指引版本、成員資格、重送紀錄或附件

#### Scenario: 沒有登入時回需要登入

- **WHEN** 沒有 access cookie 送出 `POST /api/v1/tasks`；另一次帶的是已停用帳號的 cookie
- **THEN** 兩次都回 `401`，`code` 為 `AUTH_REQUIRED`，什麼都沒寫入

#### Scenario: 驗不過 CSRF 時擋下

- **WHEN** 平台成員帶著 access cookie、但沒有帶 `X-CSRF-Token` 送出合法的建立請求
- **THEN** 回 `403`，`code` 為 `CSRF_FAILED`，什麼都沒寫入

#### Scenario: 任務角色與檢視任務列表那一格不影響建立

- **WHEN** 平台成員的 `task.list.view` 關掉、`task.create` 開著，他在另一個任務只有標記員角色，送出合法的建立請求
- **THEN** 回 `201`；建立的任務裡他是生效中的專案負責人，其他使用者沒有因此得到這個任務的任何角色

### Requirement: 另一個分頁換了帳號時建立被擋下

建立請求 SHALL 接受選用的預期帳號標頭 `X-Expected-Account-Id`；帶了而與目前登入的帳號不同時回 `403 TASK_CREATE_ACCOUNT_MISMATCH`，判定在「新增任務」那一格之後、讀請求內容之前，MUST NOT 寫入任何東西。標頭不是 UUID 回 `422 VALIDATION_FAILED`；沒帶就不核對。

來源：clarification Q6；api-contract §createTask Request、§錯誤；system-design §權限檢查點。

#### Scenario: 另一個分頁換了帳號後建立任務被擋下

- **WHEN** 平台成員 A 進新增任務後，同一個瀏覽器的另一個分頁改以平台成員 B 登入；原分頁以 `X-Expected-Account-Id: <A 的帳號 ID>` 送出合法的建立請求
- **THEN** 回 `403`，`code` 為 `TASK_CREATE_ACCOUNT_MISMATCH`、`data` 為 `null`；沒有任何任務以 B 為專案負責人被建立，重送紀錄與附件也都沒有寫入

#### Scenario: 預期帳號相同或沒帶時照常建立

- **WHEN** 平台成員 A 以 `X-Expected-Account-Id: <A 的帳號 ID>` 送出合法的建立請求；另一次不帶這個標頭
- **THEN** 兩次都回 `201`

#### Scenario: 預期帳號不是 UUID

- **WHEN** 平台成員以 `X-Expected-Account-Id: not-a-uuid` 送出合法的建立請求
- **THEN** 回 `422`，`code` 為 `VALIDATION_FAILED`，什麼都沒寫入

#### Scenario: 新增任務那一格先於帳號核對

- **WHEN** 平台成員 B 的 `task.create` 關掉，原分頁以 `X-Expected-Account-Id: <A 的帳號 ID>` 送出請求
- **THEN** 回 `403 PERMISSION_DENIED`，不是 `TASK_CREATE_ACCOUNT_MISMATCH`

### Requirement: 建立請求的形狀

建立請求 SHALL 是 `multipart/form-data`：恰好一段 `payload`（四個步驟結果的 JSON，只認契約宣告的欄位）、可重複的 `annotatorAttachments` 與 `reviewerAttachments`，加上必填的 UUID 標頭 `Idempotency-Key`。形狀不對回 `422 VALIDATION_FAILED` 並逐欄列出；整個請求超過總量上限回 `413 TASK_CREATE_REQUEST_TOO_LARGE`。兩者都 MUST NOT 寫入任何東西。

來源：api-contract §createTask Request、§錯誤；api-agent-rules A7；`AGENTS.md` Hard Rule 9。

#### Scenario: 缺少或寫錯重送識別

- **WHEN** 平台成員送出合法內容但沒有 `Idempotency-Key`；另一次 `Idempotency-Key` 是 `abc`
- **THEN** 兩次都回 `422 VALIDATION_FAILED`，什麼都沒寫入

#### Scenario: payload 不合契約

- **WHEN** 平台成員分別送出：沒有 `payload` 段、兩段 `payload`、`payload` 不是 JSON、`payload` 多一個 `status: "published"` 欄位、`samplingValue` 是 `true`、多一個名為 `datasetFile` 的表單段
- **THEN** 每一次都回 `422 VALIDATION_FAILED`，`errors` 指出出錯的欄位或段；沒有一次建立任務

#### Scenario: 附件檔名不合法

- **WHEN** 平台成員送出一個檔名是 `../evil.pdf` 的標記員附件
- **THEN** 回 `422 VALIDATION_FAILED`，什麼都沒寫入

#### Scenario: 請求超過總量上限

- **WHEN** 平台成員送出的整個請求比 `payload` 上限加兩組附件上限的總和多 1 位元組
- **THEN** 回 `413`，`code` 為 `TASK_CREATE_REQUEST_TOO_LARGE`，什麼都沒寫入

### Requirement: 建立前在平台端再檢查一次

新的建立（沒有 24 小時內的重送紀錄）SHALL 在寫入前以與畫面相同的規則再檢查一次第一步的選擇、欄位用途、抽樣筆數、說明與附件；任何一項不通過回 `400 TASK_CREATE_INVALID`，`errors` 每個問題一筆，只帶欄位路徑與規則代碼，MUST NOT 回送來的值或附件檔名。抽樣筆數以建立時宣告的資料集總筆數核對。

來源：規格 03-02 §啟動設定 第 7 條、§標記說明 第 5、6 條、§卡控機制「每回合抽樣筆數是 0、負數，或不小於資料集總筆數」「附件不是 PDF…」、§邊界情況「第三步的筆數剛好等於資料集總筆數」；clarification Q1、Q12；api-contract §TaskCreateFields、§附件。

#### Scenario: 平台端擋下不在範圍內的抽樣筆數

- **WHEN** 平台成員以 `datasetRecordCount: 100` 分別送出 `samplingValue` 為 `100`、`0`、`-3` 的建立請求
- **THEN** 三次都回 `400 TASK_CREATE_INVALID`，`errors` 恰好一筆 `{"location": "body", "field": "payload.samplingValue", "code": "out_of_range"}`（另有英文 `message`）；`samplingValue: 99` 時回 `201`

#### Scenario: 平台端擋下不合規則的第一步選擇

- **WHEN** 平台成員送出 `categories: ["classification"]`、`outputTypes: ["single_label", "multi_label"]`；另一次 `outputTypes` 有 `free_text` 而 `categories` 沒有「生成」；另一次 `inputType: "item_pair"` 而 `fieldRoles` 只有一個 `input`
- **THEN** 依序回 `400`，代碼分別是 `single_selection_exceeded`、`output_outside_category`、`input_count_mismatch`

#### Scenario: 錯誤不回送來的值

- **WHEN** 平台成員送出以「CANARY-NAME-4417」開頭、共 101 個字的名稱，`datasetRecordCount: 5000` 而 `samplingValue: 73519`，以及一個名為 `gold-answers-8830.gif` 的標記員附件
- **THEN** 回 `400`，`errors` 依序是 `payload.name` 的 `too_long`、`payload.samplingValue` 的 `out_of_range`、`annotatorAttachments.0` 的 `unsupported_format`；外層 `message` 與每一筆 `errors` 的 `field`、`code`、`message` 都找不到 `CANARY-NAME-4417`、`gold-answers-8830` 或 `73519`

#### Scenario: 平台端擋下不合規則的附件

- **WHEN** 平台成員分別送出：副檔名 `.gif` 的附件、副檔名 `.pdf` 但內容不是以 `%PDF-` 開頭的附件、0 位元組的 `.md`、20,971,521 位元組的 `.png`、標記員那一組 11 個合格附件、超過 10,000 字的審核說明
- **THEN** 每一次都回 `400 TASK_CREATE_INVALID`，代碼依序是 `unsupported_format`、`unsupported_format`、`unsupported_format`、`too_large`、`too_many_attachments`（`field` 是 `annotatorAttachments`）、`too_long`；每一次都沒有寫入任務或附件

#### Scenario: 接受的附件格式

- **WHEN** 平台成員在兩組附件裡各放一個 `.pdf`、`.PNG`、`.jpg`、`.jpeg`、`.webp`、`.md`、`.markdown`，內容都與副檔名相符
- **THEN** 回 `201`

### Requirement: 建立前再驗一次整份設定

建立請求帶的第二步整份設定 SHALL 以第二步那一套整份設定檢查（標籤樹、無法判定、項目對名稱、實體來源記錄）再驗一次；每一個問題在 `400 TASK_CREATE_INVALID` 的 `errors` 裡一筆，路徑以 `payload.config` 開頭、接著整份設定裡的位置，代碼沿用那一套檢查的代碼。同一份設定在畫面上與平台端 SHALL 得到同一份問題清單。

來源：規格 03-02 §什麼時候才能離開第二步 補充條「送出前所有輸出類型的設定再驗一次」；#761 移交；api-contract §TaskCreateFields `config`；task-label-config「整份設定的檢查」。

#### Scenario: 建立前再驗一次整份設定

- **WHEN** 平台成員選了多標籤，送出的 `config` 裡多標籤的標籤樹有一個帶顏色的分支節點，位置是 `outputs[0].config.label_options[0]`
- **THEN** 回 `400 TASK_CREATE_INVALID`，`errors` 有一筆 `field` 為 `payload.config.outputs.0.config.label_options.0.color`、`code` 為 `branch_color`；沒有建立任務

#### Scenario: 實體來源記錄與選擇不一致時建立被擋下

- **WHEN** 平台成員只選了關係識別，送出的 `config` 裡關係識別那一項帶著 `"source_output": "entity_recognition"`
- **THEN** 回 `400`，`errors` 有一筆 `field` 為 `payload.config.outputs.0.config.source_output`、`code` 為 `source_mismatch`

#### Scenario: 設定與第一步的選擇不符時建立被擋下

- **WHEN** 平台成員的 `outputTypes` 是 `["single_label"]`，`config.outputs` 卻是 `multi_label` 那一項
- **THEN** 回 `400`，`errors` 有 `payload.config` 底下的 `selection_mismatch`

### Requirement: 建立時一次完成四件事並建出草稿

通過檢查的新建立 SHALL 在同一個動作裡寫入：任務（狀態草稿、抽樣筆數、資料隔離、強制顯示）、建立者為生效中的專案負責人、第二步設定的第 1 版、兩組說明與附件的第 1 版指引（兩組都空也建）；回 `201`，`data` 只有 `taskId`。建立者以外的人 MUST NOT 因此得到任何任務角色。

來源：規格 03-02 §建立任務 第 1、8 條與補充條、§啟動設定 補充條、§標記說明 第 1–4 條、§邊界情況「第四步只上傳檔案…」「第四步只填說明…」；clarification Q5、Q13；api-contract §Response。

#### Scenario: 建立出來的任務是草稿

- **WHEN** 平台成員以合法內容建立任務
- **THEN** 回 `201`；那個任務的狀態是草稿，名稱與送出的 `name` 相同，任務列表的回應裡它的狀態是草稿

#### Scenario: 建立成功後成為專案負責人

- **WHEN** 平台成員完成四步並建立成功（本單驗資料寫入與任務列表那一半，在任務詳情的成員分頁查看移交 #766）
- **THEN** 那個任務恰好有一筆成員資格：建立者、角色專案負責人、狀態生效中
- **AND** 建立者的任務列表出現這個任務，那一列的 `canDelete` 是 `true`；另一位平台成員的任務列表沒有它

#### Scenario: 抽樣設定在任務詳情看到同一份

- **WHEN** 建立者在第三步把每回合抽樣筆數設成 7、關掉資料隔離，建立成功（本單驗保存那一半，在任務詳情查看移交 #766）
- **THEN** 那個任務保存的抽樣筆數是 7、資料隔離是關，建立者與建立時間記在任務上

#### Scenario: 標記說明存進任務

- **WHEN** 建立者在第四步的標記員那一組填了「先讀完整句」並上傳 `guide.pdf`，審核員那一組空著，建立成功（本單驗保存那一半，在任務詳情查看移交 #766）
- **THEN** 那個任務的第 1 版指引：標記員那一組的說明是「先讀完整句」、附件恰好一個 `guide.pdf`（大小與內容和上傳的相同）；審核員那一組的說明是空字串、附件清單是空的

#### Scenario: 第四步整步可以空著

- **WHEN** 建立者走到第四步，什麼都不填就點「建立任務」
- **THEN** 建立成功；那個任務的第 1 版指引兩組說明都是空字串、兩組附件都是空的，強制顯示是關

#### Scenario: 只填標記員說明也可以

- **WHEN** 建立者只填了「標記說明內容」就點「建立任務」
- **THEN** 建立成功，審核員那一組是空的

#### Scenario: 只填審核員說明也可以

- **WHEN** 建立者只填了「審核說明內容」就點「建立任務」
- **THEN** 建立成功，標記員那一組是空的

#### Scenario: 只上傳檔案不填說明也可以

- **WHEN** 建立者在標記員那一組只上傳了一個附件、說明欄位空著，點「建立任務」
- **THEN** 建立成功，標記員那一組有那個附件、說明是空字串

#### Scenario: 第二步的設定存成第 1 版

- **WHEN** 平台成員送出單一標籤、標籤 `positive` 與 `negative`、`allow_bypass: true`、欄位 `text` 是輸入、`label` 是輸出、`source` 不使用、`datasetRecordCount: 100`
- **THEN** 那個任務的設定版本恰好一個、版本號 1；它記下大分類、輸入類型、輸出類型清單 `["single_label"]`、單一標籤的設定片段、欄位用途只有 `text` 與 `label` 兩個、資料集總筆數 100
- **AND** 以「單一標籤」篩選任務列表時這個任務在結果裡，以「多標籤」篩選時不在

### Requirement: 建立中途失敗就整件事回到原狀

建立過程中任何一步失敗（附件存不進去、寫入或確認失敗、資料庫無法連線）時，系統 SHALL 不留下任務、設定版本、指引版本、成員資格、重送紀錄或這一次的附件檔，回 `500 INTERNAL_ERROR`，回應 MUST NOT 帶任務 ID。

來源：規格 03-02 §建立任務 第 3 條、§卡控機制「建立過程中任何一步失敗」、Q19、S206；upload-storage「已確認的業務結果決定本批檔案的保留或回復」；api-contract §錯誤 `500`。

#### Scenario: 建立中途失敗就全部回到原狀

- **WHEN** 平台成員帶兩個附件送出合法的建立請求，寫入指引版本時資料庫丟出錯誤；另一次，第二個附件寫進共用儲存時失敗
- **THEN** 兩次都回 `500`，`code` 為 `INTERNAL_ERROR`、`data` 為 `null`；查看任務列表沒有多出任務，資料庫沒有任何新的任務、設定版本、指引版本、成員資格或重送紀錄，共用儲存裡沒有這一次的附件

#### Scenario: 失敗之後同一次建立可以再送

- **WHEN** 上一個情境的第一次失敗之後，平台成員以同一個 `Idempotency-Key` 與相同內容再送，這次資料庫正常
- **THEN** 回 `201`，建立恰好一個任務

### Requirement: 同一次建立的重送

同一個人在 24 小時內以同一個 `Idempotency-Key` 重送時：內容（`payload` 與附件的檔名、大小、內容與順序）相同 SHALL 回 `200` 與原本那一個任務、什麼都不寫入；內容不同 SHALL 回 `409 TASK_CREATE_CONFLICT`，不建立新任務、MUST NOT 帶原本那一個的 ID。超過 24 小時當成新的建立。

來源：規格 03-02 §建立任務 第 5、6 條與補充條、§卡控機制 重送三列、S202、S208、S209；clarification Q11；api-contract §Response、§錯誤 `409`。

#### Scenario: 重送相同內容拿到原本那一個

- **WHEN** 平台成員以 key `K` 建立任務得到 `201` 與 `taskId` `T`，接著以 `K` 與完全相同的內容與附件重送
- **THEN** 重送回 `200`，`data` 是 `{"taskId": "T"}`、沒有 `Location`；資料庫只有一個任務，附件沒有多存一份

#### Scenario: 同時送出兩次同一次建立只建一個

- **WHEN** 平台成員以 key `K` 與相同內容同時送出兩個建立請求
- **THEN** 一個回 `201`、另一個回 `200`，兩者的 `taskId` 相同；資料庫只有一個任務

#### Scenario: 重送不同內容回報衝突

- **WHEN** 平台成員以 key `K` 建立任務得到 `201`，接著以 `K` 送出只把 `samplingValue` 從 12 改成 13 的內容；另一次內容相同但把兩個附件的順序對調
- **THEN** 兩次都回 `409`，錯誤外層 `code` 為 `TASK_CREATE_CONFLICT`、`data` 為 `null`，回應任何地方都沒有原本那一個任務的 ID；資料庫仍只有一個任務，它的抽樣筆數仍是 12

#### Scenario: 不同內容就算不合規則也是衝突

- **WHEN** 平台成員以 key `K` 建立任務後，以 `K` 送出 `samplingValue: 0` 的內容
- **THEN** 回 `409 TASK_CREATE_CONFLICT`，不是 `400`

#### Scenario: 重送超過二十四小時不保證同一個

- **WHEN** 平台成員以 key `K` 建立任務 `T`，24 小時又 1 秒後以 `K` 與相同內容重送
- **THEN** 回 `201`，`taskId` 不是 `T`；資料庫有兩個任務，`T` 仍在

#### Scenario: 不同的人用同一個識別各自建立

- **WHEN** 平台成員 A 與 B 各自以同一個 key `K` 送出不同內容
- **THEN** 兩者都回 `201`，各建一個任務，沒有衝突

### Requirement: 建立的請求與回應碰不到答案

畫面送出的建立請求 MUST NOT 含資料集的任何一筆紀錄，只帶欄位名、用途、宣告的總筆數與設定；建立的回應 SHALL 只有 `taskId`，錯誤回應 MUST NOT 帶送來的值、附件檔名、說明文字或內部識別碼。審核員那一組說明與附件與標記員那一組分開保存，這個端點不回任何一組。

來源：`AGENTS.md` Hard Rule 6；PRD §權限矩陣 下方條列；規格 05-03 §匯入前的預覽只屬於匯入前 第 1 條；clarification Q1；api-contract §欄位遮蔽。

#### Scenario: 建立請求不帶資料集內容

- **WHEN** 平台成員上傳一個含 `gold_label` 欄、值為 `GOLD-CANARY-5521` 的資料集（`gold_label` 維持不使用），走完四步並點「建立任務」，記錄送出的請求
- **THEN** 建立請求的 `payload` 與附件裡找不到 `GOLD-CANARY-5521` 或任何一筆紀錄的值；`fieldRoles` 有 `gold_label: "unused"`，`datasetRecordCount` 是資料集的總筆數
- **AND** 之後那個任務保存的設定版本裡也找不到 `GOLD-CANARY-5521`

#### Scenario: 以標記員身分建立任務只拿回自己的任務 ID

- **WHEN** 某任務的標記員（系統角色是平台成員、`task.create` 開著），那個任務的審核員說明含 `REVIEW-CANARY-8812`；他建立一個新任務
- **THEN** 回應的 `data` 恰好是 `{"taskId": "<新任務的 ID>"}`；整個回應找不到 `REVIEW-CANARY-8812`、任何說明文字、附件檔名或別的任務 ID

### Requirement: 第三步的提示與抽樣筆數欄位

第三步「啟動設定」SHALL 依序顯示提示「完成任務建立後，再邀請標記員與審核員加入任務。」與「抽樣設定」框：框內是「每回合抽樣筆數」與它的「?」說明泡泡、一個數字欄位，以及「資料隔離」開關。畫面 MUST NOT 顯示百分比、抽樣分佈的進度條或圖例。

來源：規格 03-02 §啟動設定 第 1–3、6 條與補充條、S175、S186；clarification Q7；ui-design §第三步「啟動設定」。

#### Scenario: 第三步提示成員在建立後邀請

- **WHEN** 使用者進入第三步，查看開頭的提示
- **THEN** 卡片標題「啟動設定」之下第一個元素是提示「完成任務建立後，再邀請標記員與審核員加入任務。」

#### Scenario: 第三步沒有進度條

- **WHEN** 使用者在第三步查看抽樣設定
- **THEN** 只有一個「每回合抽樣筆數」數字欄位，沒有抽樣分佈的進度條、百分比或「總筆數／試標／正式」圖例

#### Scenario: 說明泡泡寫出範圍

- **WHEN** 資料集共 100 筆，使用者以鍵盤聚焦「每回合抽樣筆數」旁的「?」
- **THEN** 泡泡顯示「每回合抽樣筆數要是 1 到 99 之間的整數（資料集共 100 筆，試標只抽其中一部分）。」；按 `Esc` 收起

### Requirement: 抽樣筆數依大分類預填

第一次進入第三步時，每回合抽樣筆數 SHALL 預填「資料集實際總筆數 × 已選大分類中最高的試標比例」四捨五入的值，比例取自建立選項。之後回第一步改了資料集或大分類：使用者沒手改過就依新的值重算；手改過就保留他的值。

來源：規格 03-02 §啟動設定 第 4–6 條、§邊界情況「選了多個大分類」「資料集剛好 2 筆」、S176、S177；Ready gate 落差 1、2；clarification Q10。

#### Scenario: 抽樣筆數自動預填

- **WHEN** 使用者在第一步上傳 100 筆的資料集、只選「分類」的單一標籤，進入第三步
- **THEN** 「每回合抽樣筆數」已預填 12

#### Scenario: 多個大分類取最高比例

- **WHEN** 使用者上傳 100 筆的資料集，選了「分類」的單一標籤與「生成」的自由文字，進入第三步
- **THEN** 預填的筆數是 18，不是 12

#### Scenario: 資料集剛好 2 筆時預填 0 並擋下

- **WHEN** 使用者上傳剛好 2 筆的資料集、選「分類」，進入第三步
- **THEN** 欄位是 0，欄位下方顯示「每回合抽樣筆數至少要 1 筆。」、「下一步」不能點；改成 1 後「下一步」可以點

#### Scenario: 沒手改過時依新的資料重算

- **WHEN** 使用者以 100 筆、選「分類」進到第三步（預填 12），沒改筆數就回第一步改成 200 筆的資料集並加選「生成」，再進第三步
- **THEN** 筆數是 36

#### Scenario: 手改過的筆數不被覆蓋

- **WHEN** 使用者在第三步把筆數改成 30，回第一步把資料集換成 20 筆的資料集，再進第三步
- **THEN** 筆數仍是 30；欄位下方顯示「每回合抽樣筆數要小於資料集總筆數 20 筆，請改成 19 筆以下。」，「下一步」不能點

### Requirement: 抽樣筆數沒過時下一步不能點

每回合抽樣筆數空白、不是整數、小於 1，或不小於資料集總筆數時，第三步的「下一步」MUST NOT 可以點，滑鼠與鍵盤都按不到；原因 SHALL 跟著輸入即時顯示在欄位下方與頁首各一次（頁首只列第一個），欄位標示為無效。筆數合格時兩處的說明都消失。

來源：規格 03-02 §啟動設定 第 7、9 條、§卡控機制「每回合抽樣筆數是 0、負數，或不小於資料集總筆數」、§邊界情況「第三步的筆數剛好等於資料集總筆數」、S178、S185；clarification Q3、Q7。

#### Scenario: 抽樣筆數為零時擋下

- **WHEN** 使用者在第三步把「每回合抽樣筆數」改成 0，查看第三步
- **THEN** 「下一步」不能點；欄位下方與頁首各顯示一次「每回合抽樣筆數至少要 1 筆。」，欄位標示為無效；改成負數 `-2` 時是同一句

#### Scenario: 抽樣筆數不小於總筆數時擋下

- **WHEN** 資料集有 100 筆，使用者在第三步把筆數填 100，查看第三步
- **THEN** 「下一步」不能點；欄位下方與頁首顯示「每回合抽樣筆數要小於資料集總筆數 100 筆，請改成 99 筆以下。」；改成 10 後兩處的說明都消失、「下一步」可以點

#### Scenario: 筆數空白或不是整數時擋下

- **WHEN** 使用者把筆數清空；另一次填 `2.5`
- **THEN** 兩次「下一步」都不能點，欄位下方與頁首顯示「請輸入每回合抽樣筆數（整數）。」；欄位照使用者打的內容顯示，沒有被改成 0 或上一個值

#### Scenario: 不能點的下一步用鍵盤也按不到

- **WHEN** 筆數是 0，使用者用 Tab 移到「下一步」並按 Enter
- **THEN** 停在第三步，什麼都沒有改變

### Requirement: 資料隔離開關

第三步的「資料隔離」開關 SHALL 第一次進入時是開，說明寫「預設啟用，避免試標與正式標記資料混用」（英文 `On by default so dry-run and official-run data don't get mixed.`）；關掉時 MUST NOT 跳確認，建立時照開關的值保存。

來源：規格 03-02 §啟動設定 第 8 條、§資料欄位「資料隔離」、S187；Ready gate 落差 9；clarification Q7、Q9。

#### Scenario: 資料隔離預設開啟

- **WHEN** 使用者第一次進入第三步，查看「資料隔離」
- **THEN** 開關是開的，說明寫「預設啟用，避免試標與正式標記資料混用」

#### Scenario: 關掉資料隔離不跳確認

- **WHEN** 使用者在第三步點「資料隔離」開關
- **THEN** 開關變成關，沒有任何確認視窗；回第二步再回來仍是關

#### Scenario: 英文介面的資料隔離說明

- **WHEN** 介面是英文，使用者進入第三步
- **THEN** 開關的標題是 `Data isolation`，說明是 `On by default so dry-run and official-run data don't get mixed.`

### Requirement: 第四步的兩組說明與附件

第四步「標記說明」SHALL 先顯示「此步驟為選填。不上傳說明，仍可完成任務建立。」，接著上下排的「提供給標記員」與「提供給審核員」兩組，每組有自己的說明欄位、上傳區與附件清單，兩組彼此獨立；最下方是預設關閉的「開始標記前強制顯示」。進第四步時兩個附件清單都是空的。

來源：規格 03-02 §標記說明 第 1–5、7 條與補充條、S193、S194、S197；Ready gate 落差 3、6；ui-design §第四步「標記說明」。

#### Scenario: 兩組附件清單彼此獨立

- **WHEN** 使用者在標記員那一組上傳了兩個檔案，查看審核員那一組
- **THEN** 它的清單是空的

#### Scenario: 附件支援多檔與逐檔移除

- **WHEN** 使用者在一組裡一次上傳 `a.pdf`、`b.png`、`c.md`，移除 `b.png`
- **THEN** 只有 `b.png` 那一列消失，`a.pdf` 與 `c.md` 還在；焦點落在 `c.md` 的移除鈕

#### Scenario: 附件清單的類型標記跟著語言

- **WHEN** 使用者上傳 `a.pdf`、`b.png`、`c.md`，再把介面切成英文
- **THEN** 類型標記依序是「PDF」「圖片」「Markdown」，切到英文後是 `PDF`、`Image`、`Markdown`

#### Scenario: 進第四步時附件清單是空的

- **WHEN** 使用者選了任何輸出類型後第一次進入第四步
- **THEN** 兩組的附件清單都是空的，沒有自動放入的檔案

#### Scenario: 強制顯示預設關閉

- **WHEN** 使用者第一次走到第四步，查看「開始標記前強制顯示」
- **THEN** 是關閉的，說明寫「啟用後，標記員進入作業前必須先閱讀說明」

### Requirement: 附件逐檔檢查

加入附件時 SHALL 逐檔判斷：副檔名不是 `.pdf`、`.png`、`.jpg`、`.jpeg`、`.webp`、`.md`、`.markdown`，或是 0 位元組，算格式不支援；超過單檔上限、或這一組已達個數上限的也擋下。合格的依序加入；同一批有不合格的，發一則不自動消失的錯誤通知，每個被擋下的檔案一行寫出檔名與原因。上限取自建立選項。

來源：規格 03-02 §標記說明 第 5、6 條、§卡控機制「附件不是 PDF…」「圖片不是 PNG…」、S195、S196；Ready gate 落差 5；clarification Q8、Q12。

#### Scenario: 不支援的附件格式被擋下

- **WHEN** 使用者在標記員那一組一次拖入 `a.pdf`、`notes.docx`、`d.md`
- **THEN** 清單多出 `a.pdf` 與 `d.md`；出現一則錯誤通知，寫「「notes.docx」不是支援的格式，沒有加入。附件只接受 PDF、圖片（PNG、JPG、JPEG、WebP）或 Markdown。」，通知不會自己消失

#### Scenario: 不支援的圖片格式被擋下

- **WHEN** 使用者上傳一張 `cat.gif`
- **THEN** 它沒有加入清單，錯誤通知指出 `cat.gif` 與同一句原因

#### Scenario: 空檔案被當成格式不支援

- **WHEN** 使用者上傳一個 0 位元組的 `empty.md`
- **THEN** 它沒有加入清單，錯誤通知寫「「empty.md」不是支援的格式，沒有加入。…」

#### Scenario: 超過大小與數量上限的檔案被擋下

- **WHEN** 標記員那一組已有 9 個附件，使用者一次再選 `big.pdf`（20,971,521 位元組）、`x.pdf`、`y.pdf`
- **THEN** 清單多出 `x.pdf`，共 10 個；同一則通知有兩行：「「big.pdf」超過 20 MB，沒有加入。每個附件最多 20 MB。」與「「y.pdf」沒有加入，這一組的附件已達 10 個。」

#### Scenario: 同名檔案各自一列

- **WHEN** 使用者兩次上傳名稱都是 `guide.pdf` 的檔案
- **THEN** 清單有兩列 `guide.pdf`

### Requirement: 說明字數上限

兩組說明欄位 SHALL 各自以建立選項的字數上限（以字元計）為界；超過時欄位 MUST NOT 截斷使用者的內容，欄位下方與頁首即時顯示「說明最多 {上限} 字，目前 {字數} 字，請刪減後再建立任務。」，欄位標示為無效，「建立任務」不能點，改回上限內後恢復。

來源：規格 03-02 §標記說明 第 2 條；clarification Q12；ui-design §第四步「說明字數」、M4、C2。

#### Scenario: 說明超過上限時擋下建立

- **WHEN** 使用者在「審核說明內容」貼上 10,001 個字
- **THEN** 欄位保留 10,001 個字；欄位下方與頁首顯示「說明最多 10000 字，目前 10001 字，請刪減後再建立任務。」，「建立任務」不能點；刪掉 1 個字後說明消失、「建立任務」可以點

### Requirement: 送出中不能重複送出

按「建立任務」時，畫面 SHALL 先用第二步那一套整份設定檢查再驗一次，沒過就不送出；過了才送出，送出中「建立任務」換成「建立中…」並 MUST NOT 再觸發送出，「上一步」「取消」與第四步的欄位鎖住，結果回來才解開。送出中切到別的頁籤再切回，仍是送出中。

來源：規格 03-02 §建立任務 第 4 條、§卡控機制「建立送出中又點建立任務」、S205；#761 移交；clarification Q14（U2、U3）；ui-design §建立任務。

#### Scenario: 建立中不能重複點

- **WHEN** 使用者點了「建立任務」、請求還沒有回應，再點一次，接著用 Tab 移到它按 Enter
- **THEN** 按鈕文字是「建立中…」、處於等待狀態；只送出了一個建立請求；「上一步」「取消」按不下去，兩組說明欄位不能編輯

#### Scenario: 送出中切走再切回仍在等待

- **WHEN** 使用者點了「建立任務」後立刻點側欄「儀表板」，在請求回應之前切回新增任務頁籤
- **THEN** 「建立任務」仍是「建立中…」、按不下去；只送出了一個建立請求

#### Scenario: 設定沒過時不送出

- **WHEN** 第二步的設定在第一次通過後，因回第一步改了資料集而不再通過整份設定檢查，使用者在第四步點「建立任務」
- **THEN** 沒有送出建立請求；操作列上方顯示「第二步的設定沒有通過檢查：{面板序號}. {輸出類型名稱}：{原因}。請按「上一步」回去修正。」，「建立任務」可以再點

### Requirement: 建立成功後前往任務詳情並清掉暫存

建立成功（`201` 或 `200`）時畫面 SHALL 顯示成功通知「任務建立成功，正在前往任務詳情…」，清掉新增任務保留的內容（含重新整理用的保存），移除新增任務頁籤，以加入瀏覽紀錄的方式前往該任務的任務詳情網址，任務列表的讀取失效重抓。成功之後 MUST NOT 再以瀏覽器提示攔下離開。

來源：規格 03-02 §建立任務 第 2 條、§離開這一頁與重新整理 第 6 條、S203、S210、§已確認決議 Q31（建立成功後按瀏覽器上一頁照規格 07-02 的工作頁籤規則，不另設例外）；clarification Q5、Q14（U3、U9）。

#### Scenario: 建立成功後前往任務詳情

- **WHEN** 使用者完成四步並建立成功，回應的 `taskId` 是 `T`（本單驗導覽那一半；任務詳情頁籤與畫面移交 #763）
- **THEN** 出現成功通知「任務建立成功，正在前往任務詳情…」；瀏覽器以加入一筆瀏覽紀錄的方式前往 `/task-management/task-detail?task_id=T`；工作頁籤列上沒有新增任務頁籤

#### Scenario: 建立成功後暫存清掉

- **WHEN** 使用者建立成功之後再點「新增任務」
- **THEN** 停在空白的第一步，沒有任務名稱、檔案列或任何第三、四步的值；這個瀏覽器分頁裡找不到上一次的保存

#### Scenario: 送出中切走時成功之後回來才前往

- **WHEN** 使用者點了「建立任務」後切到儀表板，建立在他切回之前成功
- **THEN** 成功通知在結果回來時就出現，他仍停在儀表板；切回新增任務頁籤時才前往那個任務的任務詳情

### Requirement: 建立沒有成功時留在第四步

建立回失敗、重送衝突、權限被收回、換了帳號或設定沒過時，畫面 SHALL 留在第四步、已填的內容與附件 MUST NOT 被清掉，在操作列正上方顯示對應的說明並把焦點移過去，「建立任務」可以再按；MUST NOT 換成頁籤內的無權限畫面。

來源：規格 03-02 §建立任務 第 3、6、7 條、Q19、S207；Ready gate 落差 4；clarification Q6、Q8、Q11；ui-design §建立失敗與其他四種狀態。

#### Scenario: 建立失敗後留在第四步

- **WHEN** 使用者在第四步填了說明並上傳一個附件，點「建立任務」，平台回 `500`
- **THEN** 停在第四步，說明與附件都在；操作列正上方顯示「任務沒有建立成功。已填的內容都還在，請再按一次「建立任務」。」，焦點在這段說明；「建立任務」可以再點
- **AND** 網路中斷、逾時、`413`、`422` 與 `403 CSRF_FAILED` 時顯示同一句

#### Scenario: 重送衝突時留在第四步並說明

- **WHEN** 平台對建立請求回 `409 TASK_CREATE_CONFLICT`
- **THEN** 停在第四步，內容都在；說明是「這次建立已經用不同的內容送出過，所以沒有建立新任務。上一次可能已經建立了任務，請先到任務列表確認。」

#### Scenario: 平台端的其他檢查沒過時顯示建立失敗

- **WHEN** 平台對建立請求回 `400 TASK_CREATE_INVALID`，`errors` 只有 `payload.samplingValue` 的 `out_of_range`
- **THEN** 停在第四步，內容都在；說明是「任務沒有建立成功。已填的內容都還在，請再按一次「建立任務」。」，不逐欄顯示

#### Scenario: 平台端的設定重驗沒過時說明是哪一個面板

- **WHEN** 使用者在第一步先勾「序列」的序列標註、再勾「分類」的多標籤（面板 1 是序列標註、面板 2 是多標籤，整份設定的 `outputs` 依同一個順序），畫面上的檢查通過，平台卻回 `400 TASK_CREATE_INVALID`，`errors` 第一筆是 `payload.config.outputs.1.config.label_options.0.color` 的 `branch_color`
- **THEN** 停在第四步，內容都在；說明以「第二步的設定沒有通過檢查：2. 多標籤：」開頭、以「請按「上一步」回去修正。」結尾，原因沿用第二步阻擋列對 `branch_color` 的句子

#### Scenario: 權限被收回時留在第四步

- **WHEN** 平台對建立請求回 `403 PERMISSION_DENIED`
- **THEN** 停在第四步，內容都在，說明是「無權限建立任務」；畫面沒有變成「無法開啟新增任務」

#### Scenario: 換了帳號時留在第四步並說明

- **WHEN** 平台對建立請求回 `403 TASK_CREATE_ACCOUNT_MISMATCH`
- **THEN** 停在第四步，內容都在，說明是「你已在其他分頁切換帳號，這個任務沒有建立。請重新整理後用目前的帳號再試一次。」

#### Scenario: 再按一次時先拿掉說明

- **WHEN** 建立失敗的說明顯示中，使用者再點「建立任務」
- **THEN** 說明先消失、按鈕進入「建立中…」；這次成功就照成功的流程走

### Requirement: 同一次建立帶同一個識別

畫面 SHALL 在第一次按「建立任務」時產生這一次建立的識別，之後的每一次送出（含失敗後再按、重新整理還原後再按）都帶同一個，直到建立成功或離開這一頁；收到重送衝突之後，下一次按才換新的。送出時一併帶上進新增任務時登入的帳號 ID。

來源：規格 03-02 §建立任務 第 5、6 條；clarification Q2、Q6、Q11；system-design §前端要遵守的後端約束。

#### Scenario: 失敗後再按用同一個識別

- **WHEN** 使用者第一次按「建立任務」得到 `500`，再按一次
- **THEN** 兩個請求的 `Idempotency-Key` 相同，`X-Expected-Account-Id` 都是他的帳號 ID

#### Scenario: 衝突之後再按換新的識別

- **WHEN** 使用者按「建立任務」得到 `409`，再按一次
- **THEN** 第二個請求的 `Idempotency-Key` 與第一個不同

#### Scenario: 重新整理後再按仍是同一次

- **WHEN** 使用者按「建立任務」得到 `500`，按 F5 並確認，還原到第四步後再按「建立任務」
- **THEN** 這個請求的 `Idempotency-Key` 與 F5 之前那一個相同

### Requirement: 按 F5 或關閉瀏覽器分頁時由瀏覽器先問

內容和空白的第一步不一樣、而且還沒建立成功時，頁面 SHALL 在使用者按 F5 或關閉瀏覽器分頁時交給瀏覽器原生提示先問一次，文字由瀏覽器決定；內容沒改過或已建立成功時 MUST NOT 攔下。第三步與預填值或預設開關不同、第四步有任何文字、附件或開關打開，都算改過。

來源：規格 03-02 §離開這一頁與重新整理 第 1、4 條、§邊界情況「填了一半按 F5」；#759 clarification Q13；clarification Q4。

#### Scenario: 改過東西時按 F5 由瀏覽器先問

- **WHEN** 使用者在第三步把筆數從預填的 12 改成 13，按 F5
- **THEN** 出現瀏覽器自己的離開提示，不是本頁的「離開此頁面？」；選留下時頁面不變

#### Scenario: 沒改過時按 F5 不問

- **WHEN** 使用者剛進入新增任務、什麼都沒填，按 F5
- **THEN** 沒有任何提示，頁面直接重新載入

#### Scenario: 關閉瀏覽器分頁時由瀏覽器先問

- **WHEN** 使用者在第四步填了說明，關閉這個瀏覽器分頁
- **THEN** 出現瀏覽器自己的離開提示

### Requirement: 重新整理後還原到原本那一步

使用者確認重新整理後，頁面 SHALL 先顯示整頁骨架，讀回保存的內容與建立選項後停在原本那一步，回填任務名稱（含字數計數）、三組選擇、資料集檔案列表與欄位預覽、清單標題、對話串對應、第二步的設定與預覽、第三步的筆數與資料隔離、第四步的說明、附件與強制顯示、這一次建立的識別。資料集或附件沒存下時，其餘照常還原並說明要重選。

來源：規格 03-02 §離開這一頁與重新整理 第 4 條、Q17、S68；Ready gate 落差 7；clarification Q2；ui-design §重新整理後的還原、E11、C3。

#### Scenario: 重新整理後還原到原本那一步

- **WHEN** 使用者填了任務名稱「情感分類」、上傳一個資料集、選「分類」的單一標籤、走到第三步把筆數改成 13，按 F5 並在瀏覽器的確認視窗選繼續
- **THEN** 先是整頁骨架，接著直接停在第三步（不先閃第一步），筆數是 13；回第一步時任務名稱是「情感分類」、字數計數是「4 / 100」，三組選擇、資料集檔案列表與欄位預覽都回填

#### Scenario: 第四步的內容也還原

- **WHEN** 使用者在第四步的標記員那一組填了「先讀完整句」、上傳 `guide.pdf`、打開強制顯示，按 F5 並確認
- **THEN** 停在第四步，說明、`guide.pdf` 與強制顯示都在；之後建立成功時保存的附件與上傳的相同

#### Scenario: 資料集沒存下時其餘照常還原

- **WHEN** 瀏覽器拒絕保存資料集檔案（儲存空間不足），使用者在第三步按 F5 並確認
- **THEN** 停在第三步，筆數與其他已填內容都在；卡片之上顯示「重新整理後需要重新選擇資料集檔案。」，「下一步」不能點；回第一步時檔案列表是空的、上傳區上方同一句，重選資料集後可以往前

#### Scenario: 附件沒存下時其餘照常還原

- **WHEN** 瀏覽器拒絕保存附件，使用者在第四步按 F5 並確認
- **THEN** 停在第四步，說明與強制顯示都在；那一組的清單上方顯示「重新整理後需要重新上傳這一組的附件。」，「建立任務」仍可以點

#### Scenario: 保存讀不回時從空白開始

- **WHEN** 重新整理後保存的內容讀取失敗
- **THEN** 停在空白的第一步，沒有任何訊息

### Requirement: 深色模式、減少動畫與手機

新增任務的四步 SHALL 在深色模式下讓表單、卡片、預覽、提示框、開關與步驟指示器的文字與邊框都看得清楚；系統要求減少動畫時，換步與頁首說明的捲動 MUST NOT 平滑捲動、開關不滑動、過場降到最低；在 390 寬的手機上四步都能完整操作，整頁不需要左右捲動。

來源：規格 03-02 §深色模式與動畫 第 1、2 條、§邊界情況「深色模式下走完四步」「要求減少動畫」、S211、S212、S213；Ready gate 落差 8。

#### Scenario: 深色模式下四步都看得清楚

- **WHEN** 使用者把介面切成深色，走過四個步驟
- **THEN** 每一步的表單、卡片、預覽、提示框、上傳區、附件列與步驟指示器的文字與邊框都符合對比要求；資料隔離與強制顯示的開與關分得出來

#### Scenario: 要求減少動畫時動畫降到最低

- **WHEN** 使用者在系統設定裡要求減少動畫，從第二步按「下一步」到第三步，再在第三步把筆數改成 0
- **THEN** 頁面直接跳到頂端、沒有平滑捲動；頁首說明出現時沒有平滑捲動；切換資料隔離時開關沒有滑動動畫

#### Scenario: 手機能完整操作

- **WHEN** 使用者在 390 寬的手機上走完四個步驟並建立任務；另一次中途點「取消」返回
- **THEN** 四步的填寫與驗證、設定與預覽、抽樣與資料隔離、上傳或略過附件都做得到，第三步的錯誤說明與頁首說明都看得到；整頁沒有橫向捲軸

### Requirement: 第二步的設定在換步、切換頁籤與重新整理時保留

第二步的設定（含階層標籤樹、項目對名稱與實體來源記錄）與設定內容區的草稿 SHALL 保存在本頁，第一次選進的輸出類型用它的預設設定或帶入的值。點「上一步」回第一步再回來、切到別的頁籤再切回、重新整理還原時，設定與草稿 SHALL 原樣還原；回第一步取消某種輸出類型時只移除那一種的設定，其餘保留。預覽上的試標與無法判定的勾選只是畫面狀態，換步或切回後重新開始，MUST NOT 寫進設定、網址、頁籤層或瀏覽器的儲存。

來源：規格 03-02 §業務流程「設定標記方式」A2 與結果、§設定檔工具 補充條（取消輸出類型只移除那一種）、§什麼時候才能離開第二步 補充條、S169；規格 07-02 §切換頁籤與狀態還原；`AGENTS.md` Hard Rule 6；task-new-basics clarification 決議 10；clarification Q2。

#### Scenario: 回第一步再回來設定還在

- **WHEN** 使用者在第二步把 PER 改名成 PERSON、在多維度新增一個維度、在多標籤的樹加一個子節點，並在預覽上試標一段，點「上一步」再點「下一步」
- **THEN** PERSON、新增的維度與子節點都在；預覽上先前的試標已清空

#### Scenario: 取消一種輸出類型只移除那一種

- **WHEN** 使用者在第二步改過單一標籤與單維度的設定，回第一步取消單維度、加選自由文字，再進第二步
- **THEN** 單一標籤的設定照舊，沒有單維度的面板，自由文字的面板是預設值

#### Scenario: 改第一步的選擇只移除被取消的設定

- **WHEN** 使用者在第二步把單一標籤的 positive 改名成「正向」、在多標籤的樹加了子節點 `joy`，回第一步取消多標籤，再進第二步查看設定內容
- **THEN** 設定內容的 `outputs` 只有單一標籤那一項，標籤選項仍有「正向」；沒有多標籤那一項，也找不到 `joy`

#### Scenario: 切回頁籤還原第二步的設定

- **WHEN** 使用者在第二步改了設定、勾了一個「無法判定」並試標幾段，在設定內容區打了字沒儲存，點側欄「儀表板」，再點回新增任務頁籤
- **THEN** 沒有確認視窗；切回後停在第二步，設定都在，設定內容區的草稿與「有未儲存的改動」都在，試標與無法判定的勾選清空，面板的展開狀態依已選的數量重算

#### Scenario: 預覽上的試標不進瀏覽器儲存

- **WHEN** 使用者在第二步把標籤改名成「機密標籤」、在自由文字預覽的作答框打「試答」，讀取這個瀏覽器分頁的 `sessionStorage`、`localStorage` 與 IndexedDB
- **THEN** 都找不到「試答」；新增任務頁籤的網址仍是 `/task-management/task-new`

#### Scenario: 確認離開後第二步的設定與預覽資料一起清掉

- **WHEN** 使用者在第二步把 PER 改名成 PERSON，點「取消」並在確認視窗選「離開」，再從任務列表點「新增任務」，上傳同一個資料集走到第二步
- **THEN** 序列標註的標籤類型回到預設的 PER、ORG、LOC；離開之後、重新上傳之前，本頁保留的內容裡沒有第二步的設定、設定內容區的草稿、帶入的結果，也沒有上一個資料集的第一筆預覽

### Requirement: 新增任務的內容只存在這個瀏覽器分頁並在離開時清掉

本頁保留的內容（含資料集檔案、帶入的彙總、設定內容區的草稿、第三、四步與附件）MUST NOT 寫進網址或頁籤層，只為重新整理還原而保存在這個瀏覽器分頁、只給這次登入讀；另開的瀏覽器分頁與另一次登入 MUST NOT 讀到。確認離開、新增任務頁籤被關掉（含沒改過直接關、全部關閉、失權畫面上關閉）、建立成功與登入狀態結束時，系統 SHALL 清掉保留的內容與保存並停止讀取中的檔案與帶入；之後再開新增任務一律從空白的第一步開始。

來源：規格 03-02 §離開這一頁與重新整理 第 2、4–6 條、§卡控機制「從別的地方進入這一頁」、§從資料集帶入預設值 警示框、Q17、S69；規格 07-02 §切換頁籤與狀態還原 第 6 條、Q17；task-new-basics clarification 決議 10；`AGENTS.md` Hard Rule 6；clarification Q2。

#### Scenario: 頁籤保存的資料不含資料集內容

- **WHEN** 使用者上傳一個含 `gold_label` 欄的資料集並填了任務名稱「機密任務」，讀取這個瀏覽器分頁保存的工作頁籤資料與網址
- **THEN** 都找不到「機密任務」、`gold_label` 或資料集裡任一筆的值；新增任務頁籤的網址是 `/task-management/task-new`

#### Scenario: 另開的瀏覽器分頁讀不到保存

- **WHEN** 使用者在新增任務填了任務名稱「情感分類」並上傳資料集，在同一個瀏覽器另開一個分頁進入 `/task-management/task-new`
- **THEN** 新分頁是空白的第一步；原分頁按 F5 確認後仍還原「情感分類」與資料集

#### Scenario: 從別的地方進來就從空白開始

- **WHEN** 使用者填了任務名稱並上傳檔案，關閉新增任務頁籤並選「離開」，再從任務列表點「新增任務」
- **THEN** 停在空白的第一步，沒有任務名稱、沒有檔案列；這個瀏覽器分頁裡找不到上一次的保存

#### Scenario: 帶入讀取中確認離開會停止讀取

- **WHEN** 帶入讀取中，使用者點「取消」並在確認視窗選「離開」，再點「新增任務」
- **THEN** 停在空白的第一步；之後頁面沒有收到上一次帶入的結果，也沒有出現帶入讀取中或失敗的訊息

#### Scenario: 登出後下一位看不到上一位的內容

- **WHEN** 平台成員 A 在新增任務填了任務名稱並上傳檔案後登出，同一個瀏覽器分頁由平台成員 B 登入並開新增任務
- **THEN** B 看到的是空白的第一步；這個瀏覽器分頁裡找不到 A 的任務名稱或資料集內容

#### Scenario: 換了帳號後重新整理從空白開始

- **WHEN** 平台成員 A 在新增任務填到第四步，另一個分頁改以 B 登入，A 原本的分頁按 F5 並確認
- **THEN** 原本的分頁以 B 的身分顯示空白的第一步，沒有還原 A 的內容

### Requirement: 四個步驟的操作列

操作列 SHALL 在左邊有「取消」，右邊有「上一步」（第一步沒有）與「下一步」。第一步的「下一步」只在六個條件都成立、而且沒有檔案在讀取時可以點；點了以後換成第二步「標記設定檔」。第二步的「下一步」依離開第二步的三個條件決定；點了以後換成第三步「啟動設定」。第三步的「下一步」依抽樣筆數檢查決定；點了以後換成第四步「標記說明」。第四步的「下一步」換成「建立任務」，不帶右箭頭，MUST NOT 因為第四步沒填而不能點。點「上一步」回到前一步時，前面各步的內容 SHALL 原封不動。

來源：規格 03-02 §四個步驟 第 1–4 條與「單行道」、§標記說明 第 8 條、§業務流程「設定標記方式」主流程第 2 步與 A2、「設定啟動條件」A2、「建立任務」A2、S02、S04、S05、S198；task-new-basics clarification 決議 7；clarification Q3。

#### Scenario: 第一步看不到上一步

- **WHEN** 使用者剛進入第一步，查看操作列
- **THEN** 只有「取消」與「下一步」，沒有「上一步」

#### Scenario: 填完第一步才能進第二步

- **WHEN** 任務名稱、資料集、輸入類型、輸入欄位與輸出類型都已就緒，使用者點「下一步」
- **THEN** 進入第二步「標記設定檔」：進度指示第一格是完成、第二格是目前，焦點在卡片標題「標記設定檔」，操作列有「取消」「上一步」與「下一步」

#### Scenario: 回上一步內容還在

- **WHEN** 使用者已填完第一步並進到第二步，點「上一步」
- **THEN** 回到第一步，任務名稱、資料集檔案列、欄位用途、清單標題、對話串對應與三組選擇都還在

#### Scenario: 不能點的下一步用鍵盤也按不到

- **WHEN** 第一步條件沒有全部成立，使用者用 Tab 移到「下一步」並按 Enter
- **THEN** 停在第一步，什麼都沒有改變

#### Scenario: 第二步過關進第三步

- **WHEN** 使用者在第二步用預設設定點「下一步」
- **THEN** 進入第三步：進度指示前兩格完成、第三格「啟動設定」是目前，焦點在卡片標題「啟動設定」，操作列有「取消」「上一步」與「下一步」

#### Scenario: 從第三步回第二步設定還在

- **WHEN** 使用者在第二步把 PER 改名成 PERSON 後進第三步，再點「上一步」
- **THEN** 回到第二步，序列標註的標籤類型第一列是 PERSON

#### Scenario: 第三步過關進第四步

- **WHEN** 使用者在第三步保留預填的合格筆數，點「下一步」
- **THEN** 進入第四步：進度指示前三格完成、第四格「標記說明」是目前，焦點在卡片標題「標記說明」

#### Scenario: 第四步的下一步變成建立任務

- **WHEN** 使用者走到第四步，查看操作列
- **THEN** 右側依序是「上一步」與「建立任務」，「建立任務」沒有右箭頭而且可以點；兩組說明都空著時仍可以點

#### Scenario: 從第四步回第三步內容還在

- **WHEN** 使用者在第三步把筆數改成 13、關掉資料隔離，進第四步填了標記員說明，點「上一步」，再點「下一步」
- **THEN** 回到第三步時筆數是 13、資料隔離是關；再回到第四步時標記員說明還在

## MODIFIED Requirements

### Requirement: 建立選項的內容、語言與標頭

成功回應的 `data` SHALL 依序列出四個大分類（`key`、名稱、`selection`、試標比例 `dryRunSampleRatio`、底下的輸出類型 `key`、名稱與設定宣告 `settings`）、兩個輸入類型（`key`、名稱、`inputFieldCount`、項目對名稱的退回名稱）、自動猜測的線索詞與還沒選輸入類型時的上限，以及九個上限。名稱、設定宣告與退回名稱裡給人看的字隨 `Accept-Language`，其餘值不隨語言改變；回應帶 `Cache-Control: private, no-store` 與 `Vary: Accept-Language`。

來源：規格 03-02 §選這個任務要產出什麼 第 1–4、12 條、§自動猜測輸入欄位 第 1、2 條、§任務名稱 第 2 條、§上傳資料集 第 2 條、§每一種輸出類型的設定欄位 第 4–7 條、§項目對名稱 第 4 條、§啟動設定 第 4–6 條、§標記說明 第 5 條、Q9、Q10、Q12；task-new-preview-advanced clarification Q15、Q17、Q18；clarification Q12；api-contract §getTaskCreationOptions。

#### Scenario: 中文的建立選項

- **WHEN** 平台成員以 `Accept-Language: zh-TW` 送出 `GET /api/v1/task-creation-options`
- **THEN** `data.categories` 依序是 `classification`「分類」`single`（`single_label`「單一標籤」、`multi_label`「多標籤」）、`regression`「回歸」`single`（`single_dimension`「單維度」、`multi_dimension`「多維度」）、`sequence`「序列」`multiple`（`sequence_tagging`「序列標註」、`entity_recognition`「實體辨識」、`relation_identification`「關係識別」）、`generation`「生成」`multiple`（`free_text`「自由文字」）
- **AND** 四個大分類的 `dryRunSampleRatio` 依序是 `0.12`、`0.15`、`0.15`、`0.18`
- **AND** `data.inputTypes` 依序是 `{"key": "single_item", "name": "單一項目", "inputFieldCount": 1, "itemNameFallbacks": null}` 與 `{"key": "item_pair", "name": "項目對", "inputFieldCount": 2, "itemNameFallbacks": ["句子 A", "句子 B"]}`
- **AND** `data.autoInputGuess` 是 `{"cues": ["text", "content", "sentence", "passage", "document", "body", "context"], "limitWithoutInputType": 1}`，`data.limits` 是 `{"taskNameMaxLength": 100, "datasetFileMaxBytes": 209715200, "datasetMinRecords": 2, "configFileMaxBytes": 1048576, "itemNameMaxLength": 100, "prefillDistinctValuesMax": 500, "guidelineTextMaxLength": 10000, "guidelineAttachmentsMaxCount": 10, "guidelineAttachmentMaxBytes": 20971520}`
- **AND** 回應標頭有 `Cache-Control: private, no-store` 與 `Vary: Accept-Language`

#### Scenario: 英文的建立選項

- **WHEN** 同一位平台成員以 `Accept-Language: en` 送出同一個請求
- **THEN** 大分類名稱依序是 `Classification`、`Regression`、`Sequence`、`Generation`，輸入類型是 `Single item`、`Item pair`，`item_pair` 的 `itemNameFallbacks` 是 `["Sentence A", "Sentence B"]`，`entity_recognition` 的名稱是 `Entity Recognition`
- **AND** 所有 `key`、順序、`selection`、`dryRunSampleRatio`、`inputFieldCount`、線索詞與九個上限都與中文回應相同；外層 `message` 是 `Success`

#### Scenario: 建立選項不帶任務列表的分組

- **WHEN** 平台成員送出 `GET /api/v1/task-creation-options`
- **THEN** 每一個輸出類型物件恰好只有 `key`、`name` 與 `settings` 三個鍵，沒有 `group`

#### Scenario: 每一種輸出類型帶著設定宣告

- **WHEN** 平台成員以 `Accept-Language: zh-TW` 讀取建立選項，查看 `sequence_tagging` 與 `free_text` 的 `settings`
- **THEN** `sequence_tagging` 是 `preview: "span_tagging"`、`rendersInput: true`、`rendersEvidence: false`、`showsPreviewTitle: false`、`previewOrder: 10`，`fields` 的 `key` 依序是 `entities`、`snap_unit`、`allow_bypass`，`rejectedKeys` 是一筆 `allow_overlapping`，`retiredKeys` 是空陣列
- **AND** `free_text` 是 `preview: "free_text"`、`rendersInput: true`、`rendersEvidence: true`、`previewOrder: 90`，`input_instruction` 的 `label` 是「輸入區說明」、`default` 是「請閱讀以下內容」、`maxLength` 是 100
- **AND** 八種輸出類型的 `previewOrder` 依序是序列標註 10、實體辨識 20、關係識別 30、單一標籤 40、多標籤 50、單維度 60、多維度 70、自由文字 90，`fields` 的最後一個都是 `allow_bypass`（`boolean`，`default: true`）

#### Scenario: 建立選項帶第二步的進階宣告

- **WHEN** 平台成員以 `Accept-Language: zh-TW` 讀取建立選項
- **THEN** 每一種輸出類型的 `settings` 都有 `template`（物件或 `null`）、`prefill` 與 `entitySource` 三個鍵；`multi_label` 的 `label_options` 欄位有 `maxDepth: 8`、`maxNodes: 500`、`maxTextLength: 100`，`prefill` 是 `{"shapes": ["label_list", "label_paths"], "seeds": "label_options"}`
- **AND** `relation_identification` 的 `entitySource` 是 `{"key": "source_output", "outputType": "entity_recognition"}`、`prefill` 是 `{"shapes": ["triples"], "seeds": "relation_types"}`；其餘七種的 `entitySource` 都是 `null`
- **AND** `sequence_tagging` 與 `entity_recognition` 的 `prefill.shapes` 都是 `["spans"]`、`seeds` 是 `null`；`single_label` 是 `["label"]` 種 `label_options`；`single_dimension` 是 `["number"]`；`multi_dimension` 是 `["number_map"]` 種 `dimensions`；`free_text` 是 `["text"]`

#### Scenario: 設定宣告的字隨語言

- **WHEN** 平台成員以 `Accept-Language: en` 讀取建立選項
- **THEN** `free_text` 的 `input_instruction` 的 `label` 是 `Input section instruction`、`default` 是 `Read the following content`；`free_text` 的 `template` 不是 `null` 時，它的兩段說明也是英文；所有 `key`、`kind`、`required`、限制、數值預設值、`previewOrder`、`prefill` 與 `entitySource` 都與中文回應相同

### Requirement: 建立選項由設定提供並在啟動時驗證

大分類與輸出類型的對應、各大分類的選擇方式與試標比例、輸入類型與它需要的輸入欄位數與退回名稱、線索詞、每一種輸出類型的設定宣告、範本、帶入的形狀與實體來源，以及說明與附件的上限 SHALL 來自後端設定，調整它們 MUST NOT 需要改程式。設定只能引用名單裡的 key，每一種輸出類型恰好歸在一個大分類、恰好有一份宣告，試標比例大於 0 而且小於 1；不合規則時服務 MUST 在啟動時失敗，不在請求時才回錯誤。

來源：`AGENTS.md` Hard Rule 5；規格 03-02 §目標 第 2 條、§選這個任務要產出什麼 第 13 條、§每一種輸出類型的設定欄位 第 4、7、8 條、§設定檔工具 第 2 條、§階層標籤 第 11 條、§啟動設定 第 4 條、Q8、Q10、Q11；system-design §元件清單「設定」列；task-new-preview-advanced clarification Q6；clarification Q12。

#### Scenario: 退役的輸出類型不出現

- **WHEN** 平台成員分別以 `zh-TW` 與 `en` 讀取建立選項
- **THEN** 所有大分類底下的輸出類型 key 合起來恰好是 `single_label`、`multi_label`、`single_dimension`、`multi_dimension`、`sequence_tagging`、`entity_recognition`、`relation_identification`、`free_text` 八個，每個只出現一次

#### Scenario: 設定引用不在名單的輸出類型時服務起不來

- **WHEN** 以一份把 `legacy_type` 放進「分類」底下的設定建構建立選項
- **THEN** 建構失敗，錯誤列出 `legacy_type`；同樣地，名單裡有 key 沒有歸到任何大分類、或歸到兩個大分類、名稱缺一種語言、`selection` 不是 `single` 或 `multiple`、`inputFieldCount` 不是正整數、線索詞重複或不是小寫時建構都失敗

#### Scenario: 名單隨設定改變而不改程式

- **WHEN** 以一份只有一個大分類「分類」、底下只有 `single_label` 的替身設定與替身名單建構服務，平台成員讀取建立選項
- **THEN** `data.categories` 只有那一個大分類與那一個輸出類型

#### Scenario: 設定宣告不合規則時服務起不來

- **WHEN** 分別以下列設定宣告建構：少了 `free_text` 的宣告、多一份名單外的 `legacy_type`、某欄位的 `kind` 是 `rating`、`free_text` 的欄位 key 是 `show_reference`、`sequence_tagging` 的欄位 key 是 `allow_overlapping`、某欄位的英文標籤是空字串、兩種輸出類型的 `previewOrder` 相同、`single_label` 的預設標籤清單是空的
- **THEN** 每一次建構都失敗，錯誤列出全部問題，不是只列第一個

#### Scenario: 無法判定只宣告一處

- **WHEN** 以一份讓 `single_label` 自己也宣告 `allow_bypass` 欄位的設定宣告建構
- **THEN** 建構失敗；正式設定建構成功時，每一種輸出類型的 `fields` 恰好有一個 `allow_bypass`，而且在最後

#### Scenario: 進階宣告不合規則時服務起不來

- **WHEN** 分別以下列設定建構：`multi_label` 的範本是一棵 9 層的樹、`free_text` 的範本帶著 `show_reference_to_annotator`、某範本的英文說明是空字串、`label_tree` 欄位的 `maxNodes` 是 0、`prefill.shapes` 有 `sentence` 這個不在集合裡的值、`single_label` 的 `prefill.seeds` 指向不存在的欄位、`relation_identification` 的 `entitySource.outputType` 是它自己、`entitySource.key` 與自己的欄位 key 相同、`item_pair` 的 `itemNames` 只有一個
- **THEN** 每一次建構都失敗，錯誤列出全部問題

#### Scenario: 範本以輸出類型為鍵

- **WHEN** 以一份替身名單與替身宣告多一種 `sentiment_score`（欄位與互動和單維度相同，帶一份範本）建構服務，平台成員讀取建立選項
- **THEN** `sentiment_score` 的 `settings.template` 是那一份範本；沒有任何跨輸出類型的組合範本

#### Scenario: 試標比例不合規則時服務起不來

- **WHEN** 分別以下列設定建構：「分類」的 `dryRunSampleRatio` 是 `0`、是 `1`、是 `true`、是字串 `"0.12"`、缺少這個鍵
- **THEN** 每一次建構都失敗，錯誤指出那個大分類與 `dryRunSampleRatio`

#### Scenario: 試標比例隨設定改變而不改程式

- **WHEN** 以一份把「分類」的試標比例設成 `0.2` 的替身設定建構服務，使用者上傳 100 筆的資料集、只選「分類」，進入第三步
- **THEN** 建立選項的「分類」`dryRunSampleRatio` 是 `0.2`，第三步預填的筆數是 20

### Requirement: 第一步不送出資料集且建立選項碰不到答案

建立選項的回應 MUST NOT 含任何使用者、任務、資料集或權限矩陣的內容；建立者在第一步到第四步上傳、預覽、指定用途、換資料列來源、設定標記方式、從資料集帶入、使用範本、上傳設定檔、在設定內容區儲存、在預覽上試標、填啟動設定與標記說明、加入附件與換步時，瀏覽器 MUST NOT 把資料集內容、設定檔、第二步的設定、說明或附件送到平台，平台也 MUST NOT 寫入任何任務、任務設定或資料集資料；只有按「建立任務」才送出建立請求，而且建立請求 MUST NOT 含資料集的紀錄。

來源：`AGENTS.md` Hard Rule 6；規格 03-02 §四個步驟 補充條「按建立任務之前不寫入」、§從資料集帶入預設值 警示框；規格 05-03 §匯入前的預覽只屬於匯入前 第 1、3 條；system-design §測試集答案隔離；clarification Q1。

#### Scenario: 以標記員身分讀建立選項取不到答案

- **WHEN** 某任務的標記員（系統角色是平台成員、`task.create` 開著）送出 `GET /api/v1/task-creation-options`，而那個任務的資料含標準答案 `gold_label`
- **THEN** 回應序列化後不含 `gold_label`、`answer`、`groundTruth`、`isTestItem` 或任何任務名稱與識別碼；`data` 只有四個設定鍵
- **AND** 任何輸出類型的 `fields` 與 `template` 都沒有 `show_reference` 或 `show_reference_to_annotator`

#### Scenario: 走完第一步與回上一步都不送出資料集

- **WHEN** 平台成員上傳兩個資料集檔案、指定用途、換資料列來源、點「下一步」再點「上一步」，記錄期間瀏覽器送出的所有請求
- **THEN** 沒有任何請求的 body 含檔案內容或任一筆紀錄的值；除了 `GET /api/v1/task-creation-options` 與外殼本來就有的請求，沒有其他對 `/api/v1/` 的請求
- **AND** 之後讀任務列表，任務數與上傳前相同

#### Scenario: 第二步設定與試標都不送出

- **WHEN** 平台成員以有輸出欄位的資料集進入第二步、等帶入完成，改了標籤名稱、點一顆範本、上傳一個設定檔並按「儲存」、在預覽上試標、點「下一步」進第三步再點「上一步」，記錄期間瀏覽器送出的所有請求
- **THEN** 除了 `GET /api/v1/task-creation-options` 與外殼本來就有的請求，沒有其他對 `/api/v1/` 的請求；之後讀任務列表，任務數與進第二步前相同

#### Scenario: 走到第四步按建立任務之前都不送出

- **WHEN** 平台成員走到第三步改了筆數與資料隔離，進第四步填兩組說明、上傳兩個附件、打開強制顯示，再回第三步又回第四步，記錄期間瀏覽器送出的所有請求
- **THEN** 除了 `GET /api/v1/task-creation-options` 與外殼本來就有的請求，沒有其他對 `/api/v1/` 的請求；按「建立任務」之後才恰好有一個 `POST /api/v1/tasks`

### Requirement: 取消與關閉頁籤共用離開確認

使用者點「取消」或關閉新增任務的工作頁籤、而內容和空白的第一步不一樣時，系統 SHALL 顯示本頁的確認視窗：標題「離開此頁面？」，內容「你有尚未儲存的變更，離開將會遺失所有已填寫的內容。」，選擇「繼續編輯」與「離開」；這兩種離開 MUST NOT 用瀏覽器原生提示。按 F5 與關閉瀏覽器分頁不經這個視窗，由瀏覽器原生提示先問。選「離開」不建立任務：點「取消」的回任務列表，關閉頁籤的關掉頁籤；選「繼續編輯」、`Esc` 或點視窗外面留在原處。沒改過時兩者都不確認。

來源：規格 03-02 §離開這一頁與重新整理 第 1–3 條與補充條、§卡控機制「已經改過東西又要離開或取消」、§邊界情況「什麼都沒填就點取消」「什麼都沒填就關閉新增任務的頁籤」、Q20、Q21、S61、S62、S64、S65、S67；規格 07-02 §未儲存保護 第 6 條、07-02-S16；task-new-basics clarification Q12、Q13；clarification Q4。

#### Scenario: 取消會先確認

- **WHEN** 使用者已填了任務名稱，點「取消」
- **THEN** 顯示「離開此頁面？」、內容「你有尚未儲存的變更，離開將會遺失所有已填寫的內容。」與「繼續編輯」「離開」兩個選擇，焦點在「繼續編輯」

#### Scenario: 選離開就不建立任務

- **WHEN** 使用者點了「取消」，確認視窗已顯示，點「離開」
- **THEN** 回到任務列表，沒有建立任何任務，工作頁籤列上沒有新增任務頁籤；再點「新增任務」是空白的第一步

#### Scenario: 什麼都沒改就取消不確認

- **WHEN** 使用者剛進來什麼都沒填，點「取消」
- **THEN** 直接回到任務列表，沒有跳確認

#### Scenario: 選繼續編輯留在原處

- **WHEN** 使用者在第四步填了審核說明後點「取消」，確認視窗已顯示，點「繼續編輯」；另一次在第三步按 `Esc`
- **THEN** 視窗關閉，留在原本那一步，第四步的說明、第三步的筆數與前面各步已填的內容都還在

#### Scenario: 在第四步取消並離開不建立任務

- **WHEN** 使用者在第四步上傳了一個附件，點「取消」並選「離開」
- **THEN** 回到任務列表，沒有送出任何 `POST /api/v1/tasks`，任務數與進新增任務前相同

#### Scenario: 關閉頁籤也會先確認

- **WHEN** 使用者已填了任務名稱並走到第三步，切到儀表板頁籤後點新增任務頁籤的關閉按鈕
- **THEN** 先切到新增任務頁籤，顯示本頁的「離開此頁面？」，不是瀏覽器的原生提示；選「繼續編輯」頁籤不關閉
- **AND** 再點一次關閉並選「離開」，頁籤關掉，回到儀表板頁籤

#### Scenario: 什麼都沒填就關閉新增任務的頁籤

- **WHEN** 使用者剛開新增任務頁籤、什麼都沒填，點它的關閉按鈕
- **THEN** 頁籤直接關掉，沒有跳確認

## REMOVED Requirements

### Requirement: 四個步驟的操作列與第三步骨架

**Reason**: 第三步不再是骨架，「下一步」改依抽樣筆數檢查決定，第四步的按鈕是「建立任務」；「第二步過關進第三步骨架」「從第三步骨架回第二步設定還在」兩個 Scenario 不再成立（規格 03-02 §啟動設定 第 9 條、§四個步驟 第 4 條）。
**Migration**: 改由本 change 新增的「四個步驟的操作列」承接，原有的第一、二步 Scenario 原樣保留，骨架的兩個改寫成第三步的版本。

### Requirement: 新增任務的內容只在記憶體並在離開時清掉

**Reason**: clarification Q2 裁定 F5 後要依規格 03-02 §離開這一頁與重新整理 第 4 條還原（含資料集），內容不再只在記憶體；「帶入結果與設定內容不進瀏覽器儲存」不再成立。
**Migration**: 改由「新增任務的內容只存在這個瀏覽器分頁並在離開時清掉」承接：網址與頁籤層仍不帶內容，保存只給這個分頁與這次登入讀，清除時機沿用並加上建立成功。

### Requirement: 第二步的設定在換步與切換頁籤時保留

**Reason**: clarification Q2 讓第二步的設定與設定內容區的草稿也隨重新整理還原，「第二步的設定與試標不進瀏覽器儲存」不再成立；只有預覽上的試標與無法判定的勾選仍不保存。
**Migration**: 改由「第二步的設定在換步、切換頁籤與重新整理時保留」承接，其餘五個 Scenario 原樣保留，那一個改寫成「預覽上的試標不進瀏覽器儲存」。
