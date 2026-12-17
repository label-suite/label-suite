## MODIFIED Requirements

### Requirement: 讀取任務設定只回存著的設定值與版本

`GET /api/v1/tasks/{taskId}/task-settings-detail` 成功時 SHALL 回 `200`，`data` 恰有 `name`、`categories`、`inputType`、`outputTypes`、`fieldRoles`、`listTitle`、`threadFields`、`config`、`configFileName`、`createdBy`、`createdAt`、`updatedAt`、`revision`、`guideline`、`sampling`、`review`、`resetSettings`；專案負責人與審核員拿到相同的欄位集合。`guideline` 恰有 `versionNo`、`forceGuideline`、`annotator`、`reviewer`，兩組各有 `text` 與 `attachments`（每項恰有 `index`、`fileName`、`mediaType`、`byteSize`）；`sampling` 恰有 `samplingValue`、`minAnnotators`、`isolationEnabled`、`isolationLastChange`（從沒變動過是 `null`，否則恰有 `changedAt`、`changedBy`（`name`、`deletedCode`）、`before`、`after`）；`review` 恰有 `reviewerCount` 與 `arbiterCount`（只算啟用中）；`resetSettings` 是被基本資料的影響確認重設、還沒再存過那一區的設定鍵。回應帶 `Cache-Control: private, no-store`，MUST NOT 帶資料集筆數、資料列來源、成員名單、名冊人選的姓名、Email、設定版本號或任何識別碼。

來源：規格 03-03 §基本資料 第 1 條、§標記設定 第 1 條、§標記說明 第 1–3 條、§抽樣設定 第 1–5 條、§審核設定 第 1–3 條、§資料隔離 第 9–12 條、§資料欄位、§誰進得來 第 5 條、Q9；Scenario 03-03-S53、S85、S93、S104、S116、S121、S136；api-contract §getTaskSettingsDetail；clarification Q2、Q5（task-settings-edit）、本 change clarification Q2、Q3、Q8。

#### Scenario: 專案負責人與審核員讀到相同的欄位集合

- **WHEN** 同一個草稿任務的專案負責人與審核員各讀一次任務設定
- **THEN** 兩者都是 `200`，`data` 的鍵恰為 `name`、`categories`、`inputType`、`outputTypes`、`fieldRoles`、`listTitle`、`threadFields`、`config`、`configFileName`、`createdBy`、`createdAt`、`updatedAt`、`revision`、`guideline`、`sampling`、`review`、`resetSettings`，回應標頭帶 `Cache-Control: private, no-store`
- **AND** 兩份 `data` 在任何一層都沒有 `datasetRecordCount`、`rowSource`、`members`、`email` 或以 `Id` 結尾的鍵

#### Scenario: 沒上傳過設定檔時檔名是空值

- **WHEN** 專案負責人讀取一個從沒儲存過設定檔檔名的任務的設定
- **THEN** `data.configFileName` 是 `null`

#### Scenario: 建立者帳號已刪除時只回短碼

- **WHEN** 任務建立者的帳號已刪除，專案負責人讀取任務設定
- **THEN** `data.createdBy` 是 `{ "name": null, "deletedCode": "<6 字元短碼>" }`，沒有 Email 或帳號識別碼

#### Scenario: 欄位用途只有欄位名稱與用途

- **WHEN** 專案負責人讀取任務設定
- **THEN** `data.fieldRoles` 每個值只會是 `evidence`、`input`、`output` 之一，用途是「不使用」的欄位不在裡面，回應裡沒有任何資料列的值

#### Scenario: 審核設定只回人數

- **WHEN** 審核員名冊勾了「林美華」與「陳小明」、其中一位是仲裁者，審核員讀取任務設定
- **THEN** `data.review` 恰為 `{ "reviewerCount": 2, "arbiterCount": 1 }`，回應本文找不到「林美華」「陳小明」

#### Scenario: 隔離沒有變動過

- **WHEN** 任務建立之後從沒改過資料隔離，專案負責人讀取任務設定
- **THEN** `data.sampling.isolationLastChange` 是 `null`

### Requirement: 設定端點依授權四段擋下並以統一的錯誤回應

設定分頁的十個端點（讀取設定、讀取選項、試算、儲存基本資料、儲存標記設定、儲存標記說明、下載指引附件、儲存抽樣設定、讀取審核名冊人選、儲存審核名冊）SHALL 依序檢查登入（`401 AUTH_REQUIRED`）、任務成員身分（沒有生效角色、任務不存在或已封存、編號不是 UUID 一律同一個 `404 NOT_FOUND`）、格（讀取設定、讀取選項與下載附件看「檢視任務詳情」；試算、儲存基本資料、儲存標記設定、儲存標記說明與儲存抽樣設定看「編輯任務設定」；讀取審核名冊人選與儲存審核名冊看「管理任務成員與任務角色」；不通過 `403 PERMISSION_DENIED`）。試算、儲存基本資料、儲存標記設定、儲存抽樣設定與儲存審核名冊 SHALL 再要求任務是草稿，否則 `409 TASK_NOT_DRAFT`；儲存標記說明 SHALL 再要求任務是草稿或等待 IAA 確認，否則 `409 TASK_GUIDELINE_LOCKED`。授權不通過時 MUST NOT 讀取或驗證 body 與其他路徑參數。

來源：規格 03-03 §誰能編輯、什麼時候能編輯 表、§卡控機制「審核員要編輯設定分頁的任何區塊」「專案負責人在任務已離開草稿之後要編輯」；Scenario 03-03-S85、S86、S156；security-agent-rules S3；api-contract §共用契約「錯誤的判定順序」、§updateTaskGuideline、§updateTaskReviewRoster；clarification Q6、Q8（task-settings-edit）、本 change clarification Q3、Q4。

#### Scenario: 沒有登入時讀取任務設定

- **WHEN** 沒有登入的人讀取任務設定
- **THEN** 回 `401 AUTH_REQUIRED`

#### Scenario: 沒有生效角色的人與不存在的任務得到同一個找不到

- **WHEN** 分別以沒有任務角色的系統管理員、已停用的成員讀取任務 T 的設定，另以專案負責人讀取不存在的任務、已封存的任務與 `not-a-uuid`
- **THEN** 都回 `404 NOT_FOUND`，五份回應本文除 `traceId` 與 `timestamp` 外相同

#### Scenario: 審核員呼叫寫入端點被擋

- **WHEN** 只有審核員角色的人以合法的內容分別呼叫試算、儲存基本資料、儲存標記設定、儲存標記說明、儲存抽樣設定、讀取審核名冊人選與儲存審核名冊
- **THEN** 七次都回 `403 PERMISSION_DENIED`、`data` 為 `null`，任務的 `revision` 與設定都沒有改變

#### Scenario: 編輯任務設定那一格被關掉的專案負責人寫入被擋

- **WHEN** 專案負責人的「編輯任務設定」那一格被關掉，他呼叫儲存基本資料與儲存抽樣設定
- **THEN** 兩次都回 `403 PERMISSION_DENIED`，什麼都沒寫入

#### Scenario: 管理成員那一格決定審核名冊

- **WHEN** 專案負責人的「管理任務成員與任務角色」那一格被關掉、「編輯任務設定」開著，他讀取審核名冊人選並呼叫儲存審核名冊；另一次只關掉「編輯任務設定」，他呼叫儲存審核名冊
- **THEN** 第一次兩個呼叫都回 `403 PERMISSION_DENIED`；第二次儲存審核名冊回 `200`

#### Scenario: 離開草稿之後寫入回任務已不是草稿

- **WHEN** 任務的狀態是正式標記中，專案負責人呼叫儲存標記設定
- **THEN** 回 `409 TASK_NOT_DRAFT`，`Accept-Language: zh-TW` 時 `message` 是「任務已不是草稿，無法進行這項操作。」，什麼都沒寫入
- **AND** 同一個人讀取任務設定仍是 `200`

#### Scenario: 等待 IAA 確認時兩個區塊都寫不進去

- **WHEN** 任務的狀態是等待 IAA 確認，專案負責人分別呼叫儲存基本資料與儲存標記設定
- **THEN** 兩次都回 `409 TASK_NOT_DRAFT`

#### Scenario: 等待 IAA 確認時只有標記說明寫得進去

- **WHEN** 任務的狀態是等待 IAA 確認，專案負責人分別呼叫儲存基本資料、儲存標記設定、儲存抽樣設定、儲存審核名冊，以及只改標記員說明文字的儲存標記說明
- **THEN** 前四次都回 `409 TASK_NOT_DRAFT`；儲存標記說明回 `200`

#### Scenario: 標記開始之後標記說明鎖住

- **WHEN** 任務的狀態分別是試標中、正式標記中、已完成，專案負責人呼叫儲存標記說明
- **THEN** 三次都回 `409 TASK_GUIDELINE_LOCKED`，指引版本沒變

#### Scenario: 沒有編輯權的人送壞掉的內容仍只得到無權限

- **WHEN** 審核員對儲存標記設定送出不是 JSON 的 body，再送出超過 2 MiB 的 body，再對儲存標記說明送出沒有 `payload` 段的 multipart
- **THEN** 三次都回 `403 PERMISSION_DENIED`，不是 `422` 或 `413`

### Requirement: 標記員從設定端點取不到任何設定或答案

只有標記員角色的人呼叫設定分頁的十個端點時 SHALL 一律在檢查格那一步得到 `403 PERMISSION_DENIED`，回應 `data` 為 `null`，MUST NOT 含任務名稱、設定內容、指引文字、附件內容或檔名、欄位名稱、成員姓名、角色或權限鍵；矩陣把標記員那一格存成開也一樣。審核員那一組說明與附件只回給持有專案負責人或審核員角色的人。

來源：`AGENTS.md` Hard Rule 6；PRD §權限矩陣「03 任務詳情」標記員 `—`；規格 03-03 §網址與畫面狀態同步 警示框、§標記說明 第 1 條；api-contract 各端點 §測試集答案隔離；clarification 第 10 面向、§交給後續產出「Hard Rule 6 的負向 Scenario」。

#### Scenario: 標記員在五個端點都被擋在格那一步

- **WHEN** 草稿任務的標籤名稱、欄位名稱與審核員說明文字都含 `GOLD-CANARY-6610`，只有標記員角色的人帶合法的 CSRF 與內容依序呼叫讀取設定、讀取選項、試算、儲存基本資料、儲存標記設定
- **THEN** 五次都回 `403 PERMISSION_DENIED`、`data` 為 `null`，五份回應本文都找不到 `GOLD-CANARY-6610`、任務名稱、`annotator`、`task.detail.view` 或 `task.detail.edit`
- **AND** 任務的 `revision` 與設定都沒有改變

#### Scenario: 標記員在十個端點都被擋在格那一步

- **WHEN** 草稿任務的標籤名稱、欄位名稱、審核員說明文字與審核員附件檔名都含 `GOLD-CANARY-6610`，只有標記員角色的人帶合法的 CSRF 與內容依序呼叫十個設定端點（下載附件指向審核員那一組的第 0 個）
- **THEN** 十次都回 `403 PERMISSION_DENIED`、`data` 為 `null`，十份回應本文都找不到 `GOLD-CANARY-6610`、任務名稱、`annotator`、`task.detail.view`、`task.detail.edit` 或 `task.members.manage`，沒有任何一份是檔案內容
- **AND** 任務的 `revision`、指引版本與設定都沒有改變

#### Scenario: 矩陣把標記員那一格存成開仍被擋

- **WHEN** 角色設定的存檔把標記員的「檢視任務詳情」與「編輯任務設定」存成開，只有標記員角色的人讀取任務設定、下載標記員那一組的附件與呼叫儲存基本資料
- **THEN** 三次都回 `403 PERMISSION_DENIED`

#### Scenario: 設定讀取不含指引與答案

- **WHEN** 審核員說明文字與審核員附件檔名含 `GOLD-CANARY-6610`，只有標記員角色的人讀取任務設定
- **THEN** 回 `403 PERMISSION_DENIED`，回應本文找不到 `GOLD-CANARY-6610`，沒有 `guideline` 或任何設定欄位

#### Scenario: 審核員說明只給專案負責人與審核員

- **WHEN** 審核員說明文字含 `GOLD-CANARY-6610`，兼任標記員與審核員的人讀取任務設定，只有標記員角色的人也讀一次
- **THEN** 兼任的人得到 `200`，`data.guideline.reviewer.text` 含 `GOLD-CANARY-6610`；只有標記員角色的人得到 `403`，本文找不到 `GOLD-CANARY-6610`

## ADDED Requirements

### Requirement: 五個區塊的編輯入口依角色、對應的權限與任務狀態呈現

基本資料、標記設定、抽樣設定的「編輯」SHALL 依「可編輯任務設定」；審核設定的「編輯」SHALL 依「可管理任務成員」；標記說明的「編輯」依「可編輯任務設定」。角色含專案負責人、對應的旗標為真、任務是草稿時可用；任務不是草稿時看得到但不可用（`aria-disabled`），左邊寫「任務已離開草稿狀態」，唯一的例外是標記說明在等待 IAA 確認時仍可用；只有審核員時不出現，寫「只有專案負責人能編輯」；對應旗標為假的專案負責人不出現，寫「你沒有編輯任務設定的權限」。五個區塊都 MUST NOT 再顯示「這個區塊尚未開放」。

來源：規格 03-03 §誰能編輯、什麼時候能編輯 表、第 11 條、Q9、Q28、§卡控機制「審核員要編輯設定分頁的任何區塊」「專案負責人在任務已離開草稿之後要編輯」、§邊界情況「審核員直連設定分頁」；Scenario 03-03-S53、S85、S86、S156；ui-design §「編輯」入口；clarification Q6、Q10（task-settings-edit）、本 change clarification Q3、Q4、Q11。

#### Scenario: 審核員直連設定分頁正常進入

- **WHEN** 只有審核員角色的人用 `tab=settings&section=labeling` 的網址進入任務詳情
- **THEN** 停在設定分頁的「標記設定」，檢視內容都在，畫面上沒有任何「編輯」「儲存」「取消」按鈕或可輸入的欄位

#### Scenario: 審核員的設定分頁沒有編輯入口

- **WHEN** 只有審核員角色的人開啟設定分頁並逐一切過五個區塊
- **THEN** 每個區塊都沒有「編輯」，標題列寫「只有專案負責人能編輯」；五個區塊的檢視內容都看得到：標記說明有「提供給標記員」與「提供給審核員」兩區、抽樣設定有四列、審核設定有兩列；用 `Tab` 走不到任何編輯控制

#### Scenario: 離開草稿之後編輯不可用但看得到

- **WHEN** 任務的狀態是正式標記中，專案負責人開啟設定分頁
- **THEN** 基本資料的「編輯」看得到、`aria-disabled="true"`、仍在 `Tab` 順序裡，左邊寫「任務已離開草稿狀態」並以 `aria-describedby` 綁到「編輯」；按下去不進編輯狀態；標記說明的「編輯」也是同樣的停用

#### Scenario: 等待 IAA 確認時只有標記說明能編輯

- **WHEN** 任務的狀態是等待 IAA 確認，專案負責人開啟設定分頁並逐一切過五個區塊
- **THEN** 只有「標記說明」的「編輯」可用；基本資料、標記設定、抽樣設定、審核設定四個區塊的「編輯」看得到但不可用，旁邊寫「任務已離開草稿狀態」

#### Scenario: 編輯任務設定那一格被關掉時不出現編輯

- **WHEN** 草稿任務的專案負責人的「編輯任務設定」那一格被關掉、「管理任務成員與任務角色」開著，他開啟設定分頁
- **THEN** 基本資料、標記設定、標記說明與抽樣設定都沒有「編輯」，標題列寫「你沒有編輯任務設定的權限」；審核設定的「編輯」可用

#### Scenario: 管理成員那一格被關掉時審核設定不出現編輯

- **WHEN** 草稿任務的專案負責人只有「管理任務成員與任務角色」那一格被關掉，他切到審核設定
- **THEN** 審核設定沒有「編輯」，標題列寫「你沒有編輯任務設定的權限」

#### Scenario: 五個區塊都開放

- **WHEN** 草稿任務的專案負責人逐一切過五個區塊
- **THEN** 五個區塊的「編輯」都可用，畫面上找不到「這個區塊尚未開放」

### Requirement: 標記說明的檢視分兩個角色

標記說明的檢視 SHALL 分成「提供給標記員」與「提供給審核員」兩區，各有三列：說明內容狀態（「說明與附件都有」「已填寫說明」「已上傳附件」「尚無說明」）、附件清單（檔名以逗號分隔、每個是開啟的連結；沒有時「無附件」）、說明內容摘要（前 80 個字，超過加「…」；沒有時「尚無說明內容」）；兩區之外一列共用的「開始標記前強制顯示」（「已啟用」或「未啟用」）。

來源：規格 03-03 §標記說明 第 1–4 條；規格 03-02 §標記說明 第 1–4 條；Scenario 03-03-S116、03-02-S200；ui-design §文案「標記說明」。

#### Scenario: 標記說明分兩個角色

- **WHEN** 使用者在「標記說明」的檢視狀態
- **THEN** 分成「提供給標記員」與「提供給審核員」兩區，各有說明內容狀態、附件清單與說明內容摘要三列，兩區之外有一列「開始標記前強制顯示」

#### Scenario: 標記說明存進任務

- **WHEN** 建立者在新增任務第四步的標記員那一組填了「先讀完整句」並上傳 `guide.pdf`，審核員那一組空著，建立成功後到任務詳情的標記說明查看
- **THEN** 「提供給標記員」的說明內容狀態是「說明與附件都有」、附件清單是 `guide.pdf`、摘要是「先讀完整句」；「提供給審核員」是「尚無說明」「無附件」「尚無說明內容」
- **AND** 點 `guide.pdf` 下載到的檔案位元組與上傳的相同

#### Scenario: 摘要超過 80 個字

- **WHEN** 標記員說明是 100 個字
- **THEN** 摘要是前 80 個字加「…」

### Requirement: 儲存標記說明只在指引內容改變時新增版本

儲存標記說明 SHALL 以 multipart 收一段 `payload`（`revision`、兩組說明文字、兩組要保留的目前附件序號、`forceGuideline`）與兩組新附件，回 `200` 與儲存後的設定及新的 `revision`。兩組文字或附件真的改變時 SHALL 新增一個指引版本（版本號加一，舊版本保留）；只改強制顯示時版本號不變；完全沒變時不寫入、`revision` 不變；只改一組時另一組 MUST 原樣保留。強制顯示與存著的不同而任務不是草稿時 SHALL 回 `409 TASK_NOT_DRAFT`。

來源：規格 03-03 §標記說明 第 5–12 條、§誰能編輯 第 11 條、Q28；Scenario 03-03-S117、S118、S119、S157；api-contract §updateTaskGuideline。

#### Scenario: 兩個角色的說明各自維護

- **WHEN** 指引版本 2 的審核員那一組有說明「審核判準」與一個附件，專案負責人只改標記員說明並新增一個標記員附件，`keptReviewerAttachments` 是 `[0]`
- **THEN** 回 `200`，`data.guideline.versionNo` 是 3，`data.guideline.reviewer` 的文字仍是「審核判準」、附件仍是原本那一個

#### Scenario: 改了指引內容就跳版本

- **WHEN** 任務的指引版本是 2，專案負責人改掉標記員說明文字並成功儲存
- **THEN** `data.guideline.versionNo` 是 3；以版本 2 下載標記員那一組原本的附件仍回 `200` 與原本的位元組

#### Scenario: 只改強制顯示不跳版本

- **WHEN** 任務的指引版本是 2，專案負責人只把 `forceGuideline` 從 `false` 改成 `true` 並儲存
- **THEN** 回 `200`，`data.guideline.versionNo` 還是 2，`data.guideline.forceGuideline` 是 `true`

#### Scenario: 完全沒變不寫入

- **WHEN** 專案負責人把讀到的標記說明原樣送回儲存
- **THEN** 回 `200`，`data.revision` 與 `data.guideline.versionNo` 都和儲存前相同

#### Scenario: 等待階段改不了強制顯示

- **WHEN** 任務在等待 IAA 確認，專案負責人送出 `forceGuideline` 與存著的不同的儲存標記說明
- **THEN** 回 `409 TASK_NOT_DRAFT`，說明文字、強制顯示與指引版本都沒變

### Requirement: 儲存標記說明的檢查失敗時什麼都不寫且不帶檔名

儲存標記說明的檢查失敗 SHALL 回 `400 TASK_SETTINGS_INVALID`：文字超過 10,000 字 `too_long`、保留的序號不在目前版本 `unknown_attachment` 或重複 `duplicate`、保留加新增超過 10 個 `too_many_attachments`、格式或內容不符 `unsupported_format`、超過 20 MB `too_large`；路徑只到欄位與序號，MUST NOT 帶檔名。整體超過上限回 `413 TASK_SETTINGS_REQUEST_TOO_LARGE`，未宣告的段落回 `422`。任何錯誤 MUST 什麼都沒寫入，新附件不留在儲存裡。

來源：規格 03-03 §標記說明 第 5–8 條、§設定分頁的區塊導覽與編輯 第 21 條；規格 03-02 §標記說明 第 5–8 條；api-contract §updateTaskGuideline。

#### Scenario: 說明太長

- **WHEN** 專案負責人送出 10,001 字的審核員說明
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `reviewerGuidelineText`、`code` 為 `too_long`，指引版本沒變

#### Scenario: 被拒的附件不帶檔名

- **WHEN** 專案負責人上傳一個副檔名是 `.pdf` 但內容不是 PDF、檔名是 `secret-CANARY.pdf` 的標記員附件
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `annotatorAttachments.0`、`code` 為 `unsupported_format`，回應本文找不到 `secret-CANARY`，儲存裡沒有留下這個檔案

#### Scenario: 保留了不存在的附件

- **WHEN** 目前標記員那一組只有一個附件，專案負責人送出 `keptAnnotatorAttachments: [0, 3]`
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `keptAnnotatorAttachments.1`、`code` 為 `unknown_attachment`

#### Scenario: 附件超過 10 個

- **WHEN** 標記員那一組保留 8 個再新增 3 個
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`code` 為 `too_many_attachments`

#### Scenario: 多帶一段未宣告的段落

- **WHEN** 專案負責人的 multipart 多帶一段 `extra`
- **THEN** 回 `422`，回應本文沒有段名

### Requirement: 指引附件只以版本、組別與序號下載

下載指引附件 SHALL 對專案負責人與審核員回 `200` 與附件本身（不是 JSON），標頭帶存著的 `Content-Type`、`Content-Disposition: attachment` 與原檔名、`X-Content-Type-Options: nosniff`、`Cache-Control: private, no-store`。版本不是這個任務的、組別不是 `annotator` 或 `reviewer`、序號超出或格式不對 SHALL 一律回 `404 NOT_FOUND`。它 MUST NOT 接受物件鍵或檔案路徑。檔案不在儲存裡是 `500 INTERNAL_ERROR`。

來源：規格 03-03 §標記說明 第 2 條；`AGENTS.md` Hard Rule 6；api-contract §getTaskGuidelineAttachment。

#### Scenario: 審核員下載審核員那一組的附件

- **WHEN** 審核員下載目前版本 `reviewer` 那一組的第 0 個附件
- **THEN** 回 `200`，本文是上傳時的位元組，`Content-Disposition` 是 `attachment` 並帶原檔名，`X-Content-Type-Options` 是 `nosniff`

#### Scenario: 不存在的版本、組別或序號

- **WHEN** 專案負責人分別以 `versionNo=99`、`versionNo=abc`、`group=leader`、`index=7` 下載
- **THEN** 四次都回 `404 NOT_FOUND`，回應本文除 `traceId` 與 `timestamp` 外相同

#### Scenario: 拿別的任務的版本下載不到

- **WHEN** 專案負責人以任務 T 的路徑帶任務 U 才有的版本號下載
- **THEN** 回 `404 NOT_FOUND`

### Requirement: 標記說明的編輯

標記說明的編輯 SHALL 有兩組說明文字與附件（與新增任務第四步同樣的欄位、上限與被拒說明；「再建立任務」改成「再儲存」），附件列可以是已存的附件或這次加的檔案，都可移除；以及「開始標記前強制顯示」開關。任務在等待 IAA 確認時，開關 SHALL 停用，下方寫「只能在草稿狀態修改：標記開始之後再改，會改變已經在作答的人看到說明的前提。」並以 `aria-describedby` 綁到開關；四個內容欄位照常可改。儲存成功後通知「標記說明已更新」、回到檢視、焦點到「編輯」。

來源：規格 03-03 §標記說明 第 5–12 條、§設定分頁的區塊導覽與編輯 第 21 條、§誰能編輯 第 11 條、Q28；Scenario 03-03-S117、S156、S157、S242；ui-design §元件樹 `GuidelineEditor`、§文案「標記說明」、E2；clarification Q11。

#### Scenario: 只改標記員那邊

- **WHEN** 專案負責人在標記說明編輯狀態只改標記員那邊的說明、加一個附件並儲存
- **THEN** 顯示「標記說明已更新」，檢視的「提供給審核員」與儲存前相同

#### Scenario: 等待 IAA 確認時標記說明可以編輯

- **WHEN** 任務在等待 IAA 確認，專案負責人按標記說明的「編輯」，改標記員說明文字並儲存
- **THEN** 進入編輯狀態，儲存成功，檢視顯示新的摘要

#### Scenario: 等待階段改不了強制顯示

- **WHEN** 任務在等待 IAA 確認，專案負責人在標記說明編輯狀態嘗試切換「開始標記前強制顯示」
- **THEN** 開關是停用的，點了值不變

#### Scenario: 強制顯示的開關在等待 IAA 確認時有說明

- **WHEN** 任務在等待 IAA 確認，專案負責人開啟標記說明的編輯狀態
- **THEN** 「開始標記前強制顯示」開關停用，下方寫「只能在草稿狀態修改：標記開始之後再改，會改變已經在作答的人看到說明的前提。」，開關的 `aria-describedby` 指向那一行

#### Scenario: 說明過長在欄下說明

- **WHEN** 專案負責人在標記員說明貼上 10,001 個字並按「儲存」
- **THEN** 欄下顯示「說明最多 10000 字，目前 10001 字，請刪減後再儲存。」，沒有送出儲存

#### Scenario: 被拒的附件不加入

- **WHEN** 專案負責人選了一個 `.exe` 檔
- **THEN** 那個檔不在附件列，上傳區下方一行說明與新增任務第四步同一句

### Requirement: 抽樣設定的檢視

抽樣設定的檢視 SHALL 依序四列：每回合抽樣筆數（「每回合 {n} 筆」）、最少標記者數、資料隔離狀態（「已隔離」「未隔離」）、隔離異動（「最後異動：{操作者} · {時間}」與「{前值} → {後值}」；沒有紀錄時「尚無異動」）。抽樣筆數小於 5 時旁邊多一句小樣本忠告「樣本數過小時，IAA 指標僅為描述性估計，不具統計推論意義。」，MUST NOT 擋任何操作。MUST NOT 有試標回合、目前判定、「已用試標 / 可進正式」這三列。逐輸出類型的指標清單與目標門檻不在本次。

來源：規格 03-03 §抽樣設定 第 1–7 條、§資料隔離 第 9–12 條、§邊界情況「每回合抽樣筆數只有 3」；規格 03-02 §啟動設定 第 1–8 條；Scenario 03-03-S121（本次驗門檻以外的欄位，門檻那一半移交 #1115）、S122、S124、S133、03-02-S188；ui-design §文案「抽樣設定」、E1、W11；clarification Q2、Q8。

#### Scenario: 抽樣設定的檢視欄位

- **WHEN** 使用者在「抽樣設定」的檢視狀態
- **THEN** 依序是每回合抽樣筆數、最少標記者數、資料隔離狀態、隔離異動四列（本次驗門檻以外的欄位；逐輸出類型的指標清單移交 #1115）

#### Scenario: 抽樣設定不重複顯示回合

- **WHEN** 使用者在「抽樣設定」的檢視狀態查看有沒有回合相關的列
- **THEN** 沒有「試標回合」、「目前判定」、「已用試標 / 可進正式」這三列

#### Scenario: 小樣本忠告不擋操作

- **WHEN** 任務的每回合抽樣筆數是 3
- **THEN** 抽樣筆數旁有「樣本數過小時，IAA 指標僅為描述性估計，不具統計推論意義。」，「編輯」仍可用

#### Scenario: 抽樣筆數 5 筆以上沒有忠告

- **WHEN** 任務的每回合抽樣筆數是 5
- **THEN** 抽樣筆數旁沒有小樣本忠告

#### Scenario: 資料隔離預設開啟

- **WHEN** 任務剛由建立流程帶進來、建立時沒有關掉隔離
- **THEN** 資料隔離狀態是「已隔離」，隔離異動是「尚無異動」，最少標記者數是 2

#### Scenario: 抽樣設定在任務詳情看到同一份

- **WHEN** 建立者在新增任務第三步把每回合抽樣筆數設成 7、關掉資料隔離，建立成功後到任務詳情的抽樣設定查看
- **THEN** 每回合抽樣筆數是「每回合 7 筆」，資料隔離狀態是「未隔離」

#### Scenario: 隔離異動顯示最後一筆

- **WHEN** 專案負責人「陳小明」把資料隔離關掉並儲存，再讀抽樣設定的檢視
- **THEN** 隔離異動寫「最後異動：陳小明 · {儲存的時間}」與「已隔離 → 未隔離」

### Requirement: 儲存抽樣設定的檢查全有或全無

儲存抽樣設定 SHALL 以 `revision`、`samplingValue`、`minAnnotators`、`isolationEnabled`、`confirmIsolationOff`（預設 `false`）一次寫入，回 `200` 與儲存後的設定及新的 `revision`。`samplingValue` 至少 1 而且小於資料集總筆數，否則 `400` `out_of_range`；`minAnnotators` 至少 2，否則 `400` `below_minimum`；兩個都錯時兩項都列；兩者只收整數，否則 `422`。任何錯誤 MUST 什麼都沒寫入。儲存 SHALL 清掉 `resetSettings` 裡的 `samplingValue`。

來源：規格 03-03 §抽樣設定 第 8–18 條、§卡控機制「每回合抽樣筆數小於 1 或大於等於資料集總筆數」「最少標記者數小於 2」；Scenario 03-03-S91、S129、S130；api-contract §updateTaskSampling。

#### Scenario: 一次儲存是全有或全無

- **WHEN** 專案負責人儲存抽樣設定，`samplingValue` 從 10 改成 20（合法），`minAnnotators` 是 1
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `minAnnotators`、`code` 為 `below_minimum`；再讀一次任務設定，`samplingValue` 仍是 10、`revision` 沒變（本次以最少標記者數驗；規格例子裡門檻那一項移交 #1115）

#### Scenario: 抽樣筆數的範圍會擋

- **WHEN** 資料集總筆數是 100，專案負責人以 `samplingValue: 100` 儲存，另一次以 `samplingValue: 0` 儲存
- **THEN** 兩次都回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `samplingValue`、`code` 為 `out_of_range`，回應本文找不到送出的數字

#### Scenario: 最少標記者數的下限會擋

- **WHEN** 專案負責人以 `minAnnotators: 1` 儲存
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `minAnnotators`、`code` 為 `below_minimum`

#### Scenario: 抽樣筆數只收整數

- **WHEN** 專案負責人以 `samplingValue: "5"` 儲存，另一次以 `5.0` 儲存
- **THEN** 兩次都回 `422`

#### Scenario: 過時的版本被拒

- **WHEN** 專案負責人以舊的 `revision` 儲存抽樣設定
- **THEN** 回 `409 TASK_SETTINGS_CONFLICT`，什麼都沒寫入

### Requirement: 關掉資料隔離要帶確認且隔離真的變動才寫異動紀錄

資料隔離從開改成關而 `confirmIsolationOff` 不是 `true` 時，儲存抽樣設定 SHALL 回 `409 TASK_ISOLATION_OFF_UNCONFIRMED` 且不寫入；從關改成開不需要確認。隔離真的變動時 SHALL 在同一個動作寫一筆異動紀錄（操作者、時間、前後值），值沒變 MUST NOT 寫。讀取任務設定的 `sampling.isolationLastChange` 是最後一筆。

來源：規格 03-03 §資料隔離 第 7–12 條、§卡控機制「關掉資料隔離」「重新開啟資料隔離」「狀態或隔離的值沒有真的變」、§邊界情況「關掉資料隔離之後再打開」；Scenario 03-03-S134；system-design SD-2；clarification Q4、Q8。

#### Scenario: 關掉資料隔離沒帶確認被擋

- **WHEN** 資料隔離是開，專案負責人以 `isolationEnabled: false` 儲存、沒帶 `confirmIsolationOff`
- **THEN** 回 `409 TASK_ISOLATION_OFF_UNCONFIRMED`，資料隔離仍是開，沒有新的異動紀錄

#### Scenario: 關掉資料隔離要先警示

- **WHEN** 專案負責人以 `isolationEnabled: false`、`confirmIsolationOff: true` 儲存
- **THEN** 回 `200`，`data.sampling.isolationEnabled` 是 `false`，`data.sampling.isolationLastChange` 的 `before` 是 `true`、`after` 是 `false`、`changedBy.name` 是他的姓名

#### Scenario: 關掉之後再打開各寫一筆

- **WHEN** 承上，專案負責人以 `isolationEnabled: true` 儲存（不帶確認）
- **THEN** 回 `200`；隔離的異動紀錄共兩筆，最後一筆 `before` 是 `false`、`after` 是 `true`

#### Scenario: 隔離沒變不寫紀錄

- **WHEN** 資料隔離是開，專案負責人只改 `samplingValue` 並儲存
- **THEN** 回 `200`，沒有新的隔離異動紀錄

### Requirement: 抽樣設定的編輯

抽樣設定的編輯 SHALL 並排「每回合抽樣筆數」與「最少標記者數」兩個可直接鍵入的數字欄，下方是資料隔離開關。抽樣筆數的規則放在標籤旁的說明氣泡，欄下 MUST NOT 有常駐提示；這個欄位只收固定筆數，MUST NOT 有百分比的切換。按「儲存」才檢查：抽樣筆數不合時欄下顯示與新增任務第三步同一句、最少標記者數小於 2 時欄下「最少標記者數需 >= 2。」，焦點移到第一個錯誤。儲存成功通知「抽樣設定已更新」。

來源：規格 03-03 §抽樣設定 第 8–18 條、§設定分頁的區塊導覽與編輯 第 21 條；Scenario 03-03-S129、S130、S131、S132、S158；ui-design §文案「抽樣設定」、E2；clarification Q11。

#### Scenario: 數字欄位可以直接鍵入

- **WHEN** 專案負責人在「抽樣設定」編輯狀態查看數字欄位
- **THEN** 每回合抽樣筆數與最少標記者數都可以直接鍵入數字，不必靠上下箭頭

#### Scenario: 抽樣筆數的規則放在說明氣泡

- **WHEN** 專案負責人查看「每回合抽樣筆數」的標籤旁
- **THEN** 有一個說明氣泡的觸發點，內容與新增任務第三步的說明相同；輸入框下方沒有常駐的提示文字

#### Scenario: 抽樣筆數只有固定筆數一種模式

- **WHEN** 專案負責人在「抽樣設定」編輯狀態找切換成百分比的入口
- **THEN** 沒有

#### Scenario: 抽樣筆數的範圍在畫面上擋下

- **WHEN** 資料集總筆數是 100，專案負責人把每回合抽樣筆數填成 100 並按「儲存」
- **THEN** 欄下顯示與新增任務第三步相同的範圍錯誤，焦點移到那一欄，沒有送出儲存

#### Scenario: 最少標記者數的下限在畫面上擋下

- **WHEN** 專案負責人把最少標記者數填成 1 並按「儲存」
- **THEN** 欄下顯示「最少標記者數需 >= 2。」，沒有送出儲存

### Requirement: 在抽樣設定關掉資料隔離先在畫面上確認

把資料隔離從開切到關時，開關 SHALL 先維持開啟並立刻開確認視窗（標題「關掉資料隔離？」、`role="alertdialog"`、焦點在「取消」、點遮罩不關）：「取消」或 `Esc` 開關恢復開啟、焦點回到開關；「關掉隔離」開關變關、下方顯示風險說明，儲存時帶上確認。從關切回開不問。

來源：規格 03-03 §資料隔離 第 7、8 條、§卡控機制「關掉資料隔離」「重新開啟資料隔離」；Scenario 03-03-S134；核准畫面 9；ui-design §關掉資料隔離、W5；clarification Q8、Q11。

#### Scenario: 關掉資料隔離要先警示

- **WHEN** 專案負責人在「抽樣設定」編輯狀態關掉資料隔離，在確認視窗按「取消」
- **THEN** 確認視窗標題是「關掉資料隔離？」、內文寫出影響無法復原與會寫進異動紀錄；取消後開關恢復成開啟，焦點回到開關

#### Scenario: 確認關掉之後儲存

- **WHEN** 承上再關一次並按「關掉隔離」，接著按「儲存」
- **THEN** 開關是關、下方有「關掉後，試標與正式標記的資料與結果可能混用，這個影響無法復原。」；儲存請求帶 `confirmIsolationOff: true`，顯示「抽樣設定已更新」

#### Scenario: 重新打開不需確認

- **WHEN** 資料隔離是關，專案負責人在編輯狀態把它打開
- **THEN** 沒有出現確認視窗，開關直接變開

### Requirement: 基本資料重設的抽樣筆數標到下一次儲存抽樣設定

基本資料的儲存因三組選擇改變而重設抽樣筆數時，系統 SHALL 記下「抽樣筆數已被重設」，讀取任務設定的 `resetSettings` 含 `samplingValue`；抽樣設定的檢視與編輯在抽樣筆數旁 SHALL 顯示「已重設為預設值」，重新整理或換別人看都在，直到下一次成功儲存抽樣設定才消失。

來源：規格 03-03 §抽樣設定 第 16 條、§調整任務設定 第 24 條；核准畫面 5；api-contract §getTaskSettingsDetail `resetSettings`、§updateTaskSampling；system-design SD-1；clarification Q8。

#### Scenario: 重設之後標示已重設

- **WHEN** 專案負責人改了大分類並確認重設後儲存基本資料，審核員接著讀取任務設定並切到抽樣設定
- **THEN** `data.resetSettings` 是 `["samplingValue"]`；審核員看到抽樣筆數旁有「已重設為預設值」

#### Scenario: 儲存抽樣設定後標示消失

- **WHEN** 承上，專案負責人不改任何值，按抽樣設定的「編輯」再按「儲存」
- **THEN** 回應的 `data.resetSettings` 是空陣列，「已重設為預設值」不在畫面上

### Requirement: 審核設定的檢視只有兩列

審核設定 SHALL 是設定分頁導覽的第五個區塊；檢視只有「審核員」（「已勾選 {n} 人」，0 時「未勾選審核員」）與「仲裁者」（「仲裁者 {n} 人」，0 時「未指定仲裁者」）兩列；檢視與編輯都 MUST NOT 出現每筆資料審核員數、審核指派方式、一致即定案、第三人仲裁四個欄位。

來源：規格 03-03 §審核設定 第 1–4 條、§邊界情況「一個審核員都還沒勾」「勾了審核員但沒指定仲裁者」；Scenario 03-03-S135、S136、S145、S150；ui-design §文案「審核設定」。

#### Scenario: 審核設定是最後一個區塊

- **WHEN** 使用者在設定分頁查看導覽順序
- **THEN** 「審核設定」排在「抽樣設定」之後，是第五個

#### Scenario: 審核設定的檢視只有兩列

- **WHEN** 使用者在「審核設定」的檢視狀態
- **THEN** 只有「審核員」與「仲裁者」兩列

#### Scenario: 一個審核員都沒勾的摘要值

- **WHEN** 任務一個審核員都還沒勾
- **THEN** 審核員那一列顯示「未勾選審核員」，仲裁者那一列顯示「未指定仲裁者」

#### Scenario: 原本的四個審核欄位不再出現

- **WHEN** 專案負責人在「審核設定」查看檢視與編輯狀態
- **THEN** 都沒有每筆資料審核員數、審核指派方式、一致即定案、第三人仲裁這四個欄位

### Requirement: 審核名冊的人選只有啟用中的審核員

`GET /api/v1/tasks/{taskId}/task-review-roster` SHALL 回這個任務每一位啟用中的審核員（名冊上的依名冊順序在前，其餘依加入時間、識別碼），每位恰有 `membershipId`、`name`、`deletedCode`、`selected`、`arbiter`（`selected` 為假時 `arbiter` 一定為假），以及與讀取任務設定相同的 `revision`；MUST NOT 回 Email。它看「管理任務成員與任務角色」那一格，任務在任何狀態都讀得到。

來源：規格 03-03 §審核設定 第 5–7 條；Scenario 03-03-S142；api-contract §getTaskReviewRoster；clarification Q3、Q11。

#### Scenario: 停用與標記員不在人選裡

- **WHEN** 任務有啟用中的審核員 R1、R2、停用中的審核員 R3、標記員 A，名冊勾了 R2
- **THEN** `eligibleReviewers` 依序是 R2（`selected: true`）、R1（`selected: false`），沒有 R3 或 A，回應本文沒有任何 Email

#### Scenario: 離開草稿後仍讀得到人選

- **WHEN** 任務在正式標記中，專案負責人讀取審核名冊人選
- **THEN** 回 `200`

### Requirement: 儲存審核名冊至少一位非仲裁者的審核員

儲存審核名冊 SHALL 以 `revision` 與依顯示順序的 `reviewers`（每項 `membershipId` 與 `arbiter`，至多 500 項）一次替換啟用中審核員的名冊，回 `200` 與儲存後的設定及新的 `revision`；停用中審核員的名冊列 MUST NOT 被動到。檢查失敗回 `400 TASK_SETTINGS_INVALID` 並一次列出全部問題（`required`、`no_plain_reviewer`、`not_assignable`、`duplicate`），MUST NOT 回送識別碼，原本的名冊不被覆蓋。讀取之後有成員異動時，以舊的 `revision` 儲存回 `409 TASK_SETTINGS_CONFLICT`。

來源：規格 03-03 §審核設定 第 8–16 條、§卡控機制「一個審核員都沒勾就存檔」「審核員扣掉仲裁者之後一個人都不剩」；Scenario 03-03-S137–S141；api-contract §updateTaskReviewRoster、U9；clarification Q3、Q6。

#### Scenario: 勾兩位審核員其中一位是仲裁者

- **WHEN** 任務是草稿，專案負責人以 `reviewers: [{R1, arbiter: false}, {R2, arbiter: true}]` 儲存
- **THEN** 回 `200`，`data.review` 是 `{ "reviewerCount": 2, "arbiterCount": 1 }`

#### Scenario: 一個審核員都沒勾會被擋

- **WHEN** 專案負責人以 `reviewers: []` 儲存
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `reviewers`、`code` 為 `required`，名冊沒變

#### Scenario: 審核員全被勾成仲裁者會被擋

- **WHEN** 名冊原本是 R1（非仲裁者）、R2（仲裁者），專案負責人以兩位都是仲裁者儲存
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `reviewers`、`code` 為 `no_plain_reviewer`；再讀審核名冊人選，R1 的 `arbiter` 仍是 `false`

#### Scenario: 留一位非仲裁者的審核員就存得起來

- **WHEN** 審核員是兩位，其中一位被勾為仲裁者，專案負責人儲存
- **THEN** 回 `200`；審核名冊人選裡沒被勾為仲裁者的那一位 `arbiter` 是 `false`、被勾的那一位是 `true`

#### Scenario: 仲裁者留空不擋存檔

- **WHEN** 專案負責人以一位審核員、`arbiter: false` 儲存
- **THEN** 回 `200`，`data.review.arbiterCount` 是 0

#### Scenario: 名冊人選不是啟用中的審核員

- **WHEN** 專案負責人帶最新的 `revision`，把一位標記員的成員資格識別碼放進 `reviewers` 第 1 項
- **THEN** 回 `400 TASK_SETTINGS_INVALID`，`errors` 有一項 `field` 為 `reviewers.1.membershipId`、`code` 為 `not_assignable`，回應本文找不到那個識別碼

#### Scenario: 讀取之後有人被停用

- **WHEN** 專案負責人讀到審核名冊人選之後，在另一個頁籤停用其中一位審核員，再以原本的 `revision` 儲存名冊
- **THEN** 回 `409 TASK_SETTINGS_CONFLICT`，名冊沒變

#### Scenario: 停用中的人那一列不被動到

- **WHEN** 名冊有 R1、R2（仲裁者），R2 被停用，專案負責人以 `[{R1, arbiter: false}]` 儲存，之後重新啟用 R2
- **THEN** 儲存回 `200`；R2 重新啟用後審核名冊人選裡 R2 的 `selected` 與 `arbiter` 都是 `true`

### Requirement: 審核設定的編輯

審核設定的編輯 SHALL 有「審核員」與「仲裁者」兩份勾選清單，人選只來自啟用中的審核員；仲裁者清單只列已勾為審核員的人，沒有人時寫「先勾選審核員，才能從中指定仲裁者。」。取消某人的審核員勾選時，他的仲裁者勾選 SHALL 一起取消並以 `role="status"` 說明。編輯區常駐說明仲裁者保留處理仲裁、不收新的審核工作。儲存成功通知「審核設定已更新」。

來源：規格 03-03 §審核設定 第 5–15 條、§卡控機制「想把沒被勾為審核員的人勾成仲裁者」、§邊界情況「把一個同時是仲裁者的人取消審核員勾選」；Scenario 03-03-S142、S143、S144；ui-design §文案「審核設定」。

#### Scenario: 仲裁者人選限審核員

- **WHEN** 專案負責人在「審核設定」編輯狀態，啟用中的審核員有 R1、R2、R3，只勾了 R1、R2
- **THEN** 仲裁者清單只有 R1、R2，沒有 R3

#### Scenario: 取消審核員會連帶取消仲裁者

- **WHEN** R1 同時被勾為審核員與仲裁者，專案負責人取消 R1 的審核員勾選
- **THEN** R1 的仲裁者勾選一起被取消，`role="status"` 顯示「R1已取消審核員，仲裁者也一併取消，儲存後生效。」

#### Scenario: 編輯區講明仲裁者不接新審核

- **WHEN** 專案負責人在「審核設定」編輯狀態閱讀說明文字
- **THEN** 有「被指定者保留處理仲裁，不會收到新的審核工作；仲裁時不能裁自己審過的那一單位。可留空，留空時由專案負責人裁定爭議。」

### Requirement: 審核設定的編輯在畫面上擋下並說明空狀態與失效的人選

審核設定 SHALL 在按「儲存」時才檢查：一個都沒勾寫「請至少勾選一位審核員。」、扣掉仲裁者沒有人寫「請至少保留一位未被指定為仲裁者的審核員」，留在編輯狀態、不送出。任務沒有啟用中的審核員時，編輯區寫空狀態說明與「前往成員管理」。儲存收到 `409 TASK_SETTINGS_CONFLICT` 時寫「勾選的審核員有人已被停用或移除，清單已更新，請再確認一次。」並重讀人選。

來源：規格 03-03 §審核設定 第 6、9–12 條；Scenario 03-03-S138、S139；ui-design §三個區塊的儲存狀態、U9；clarification Q11。

#### Scenario: 一個審核員都沒勾在畫面上擋下

- **WHEN** 專案負責人取消全部審核員勾選並按「儲存」
- **THEN** 留在編輯狀態，清單下方顯示「請至少勾選一位審核員。」，沒有送出儲存

#### Scenario: 審核員全被勾成仲裁者在畫面上擋下

- **WHEN** 專案負責人勾了兩位審核員，把兩位都勾成仲裁者並按「儲存」
- **THEN** 留在編輯狀態，顯示「請至少保留一位未被指定為仲裁者的審核員」，檢視的摘要沒有改變

#### Scenario: 沒有啟用中的審核員

- **WHEN** 任務沒有任何啟用中的審核員，專案負責人按審核設定的「編輯」
- **THEN** 編輯區寫「這個任務還沒有啟用中的審核員。先到「成員管理」加入審核員，再回來勾選。」與「前往成員管理」；按「前往成員管理」切到成員管理分頁

#### Scenario: 存檔時勾的人已被停用

- **WHEN** 專案負責人在審核設定編輯中，另一個頁籤停用了他勾的一位審核員，他按「儲存」
- **THEN** 留在編輯狀態，顯示「勾選的審核員有人已被停用或移除，清單已更新，請再確認一次。」，清單不再有那一位

## REMOVED Requirements

### Requirement: 每個區塊的編輯入口依角色與任務狀態呈現

**Reason**: 標記說明、抽樣設定、審核設定三個區塊在本 change 開放，「這個區塊尚未開放」的暫時狀態不再存在；審核設定的入口改看管理任務成員那一格、標記說明在等待 IAA 確認時可用（clarification Q3、Q4）。

**Migration**: 由本 change 新增的「五個區塊的編輯入口依角色、對應的權限與任務狀態呈現」取代；原本的六個 Scenario 除「尚未開放的三個區塊只有標題列與暫時說明」外都原樣保留在新 requirement，那一個由「五個區塊都開放」取代。
