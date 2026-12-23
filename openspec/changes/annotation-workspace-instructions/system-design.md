# System Design

本文件是 change `annotation-workspace-instructions`（issue #1280）的後端設計，脈絡基準是同目錄的 `system-analysis.md`，接在 #1279（change `annotation-workspace-open`，已歸檔）、#778 與 #1317 之後，2026-12-24 和程式逐項對過：作用角色、看哪一次執行、自己那一份與三個讀取都沿用它，這裡只寫多出來的。規格以 `main` 為準（04-02 Q59 到 Q63、Q65、Q72、Q73）；「任務目標」已拿掉，所以 04-02-S38 整條在本單。欄位與錯誤的全文在 `api-contract.md`。

用詞沿用 `system-analysis.md`。**釘住的版本**是 `task_run.guideline_version_id` 指的那一列 `task_guideline_version`；**那一次執行**照 #1279，識別碼取自 `current_cycle` 的 `latest_round.run_id` 或 `official_run_id`。

## 決定

| #   | 決定                                                                                     | 沒選的做法                                  | 這樣做的代價                                                                                        |
| :-- | :--------------------------------------------------------------------------------------- | :------------------------------------------ | :-------------------------------------------------------------------------------------------------- |
| I1  | 標記員有自己的檔案端點，給哪一組、哪一版只由作用角色與那一次執行決定                     | 開放任務詳情的 `getTaskGuidelineAttachment` | 多一個端點。那一個由網址指定版本與組別，開放就等於由請求決定看哪一份                                |
| I2  | 請求帶著畫面讀到的 `guidelineId`，**只用來比對**，不用來挑選；和釘住的版本不同就是 `404` | 只帶第幾個檔案                              | 網址長一點。不帶的話，頁面開著時換了回合，點 A 檔會打開新版的 B 檔，也會把沒看過的版本記成已確認    |
| I3  | 檔案清單、要不要先讀說明，加在 #1279 的外框，不另開讀取                                  | 另一個說明端點                              | 外框多三個欄位。換到彈窗與右欄一定是同一次讀到的同一版（04-02-S68）                                 |
| I4  | PDF 由自己的網址直接內嵌，`Content-Disposition: inline`；其他類型維持 `attachment`       | 前端下載後用 `blob:` 內嵌                   | PDF 要先問一次再載入。`security-headers` 的 `frame-src 'self'` 不含 `blob:`，而那個標頭不為本單放寬 |
| I5  | 確認存成新表，一個帳號一個版本一列，以帳號為鍵                                           | 存在成員資格上；存在瀏覽器                  | 多一張表。存在成員資格上的話，移除後加回來要重讀                                                    |
| I6  | 確認用 `PUT`：重按結果相同，不必回報「已經確認過」                                       | `POST` 建立一筆                             | 沒有 `201`；這件事本來就只有「確認了」一種狀態                                                      |
| I7  | 檔案不在儲存裡改成 `404`，兩個端點共用同一段；同時修正任務詳情現在的 `500`               | 新的端點自己處理，舊的不動                  | 要改一條主規格與一個既有測試。檔案遺失仍留一行 log 給維運                                           |

## 分層與類別

除了標明的檔案，都在 `backend/app/modules/task/`。

| 層         | 檔案                                                                                                                                                                              | 狀態       | 做什麼                                                                                                                                                                                |
| :--------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Router     | `router/annotation_guideline.py`                                                                                                                                                  | 新增       | 檔案與確認兩個端點；沿用 #1279 的 `WORKSPACE_GRANT`                                                                                                                                   |
| Router     | `router/guideline_files.py`                                                                                                                                                       | 新增       | 由 `router/settings_sections.py` 搬出的 `_AttachmentResponse`，改名 `GuidelineFileResponse`，加「內嵌或下載」；兩個端點共用                                                           |
| Router     | `router/settings_sections.py`                                                                                                                                                     | 修改       | 改用上一列；標頭與現在逐字相同                                                                                                                                                        |
| Service    | `service/guideline_files.py`                                                                                                                                                      | 新增       | `GuidelineFileOpener`：由 `TaskGuidelineUpdateService.attachment` 搬出「從儲存打開一個附件」；不在儲存裡丟 `NotFoundError`                                                            |
| Service    | `service/guideline_update.py`                                                                                                                                                     | 修改       | `attachment` 改呼叫上一列                                                                                                                                                             |
| Service    | `service/annotation_guideline.py`                                                                                                                                                 | 新增       | `AnnotationGuidelineService`：開檔案、記下確認                                                                                                                                        |
| Service    | `service/annotation_workspace.py`（#1279）                                                                                                                                        | 修改       | `open` 多回三個欄位                                                                                                                                                                   |
| 純函式     | `guideline_confirmation_rules.py`                                                                                                                                                 | 新增       | 要不要先讀說明：開關、有沒有內容、確認過沒有                                                                                                                                          |
| Repository | `repository/annotation_workspace.py`（#1279）                                                                                                                                     | 修改       | `annotator_guideline` 多選標記員那一組的附件清單與版本識別碼，連同任務的 `force_guideline` 與本人確認過沒有，仍是一句；`AnnotationTaskRow` 沒有這個開關，也不加；**不選審核員的兩欄** |
| Repository | `repository/guideline_confirmations.py`                                                                                                                                           | 新增       | 加一列，已經有就不動                                                                                                                                                                  |
| Model      | `models/guideline_confirmations.py`                                                                                                                                               | 新增       | `TaskGuidelineConfirmation`                                                                                                                                                           |
| Schemas    | `schemas/annotation_workspace.py`（#1279）、`schemas/annotation_guideline.py`                                                                                                     | 修改、新增 | 明列欄位                                                                                                                                                                              |
| 入口       | `frontend/nginx.conf`                                                                                                                                                             | 修改       | `/api/v1/` 拿掉上游的 `X-Content-Type-Options`，只留入口自己的那一行                                                                                                                  |
| 前端出口   | `frontend/src/api/mutator.ts`                                                                                                                                                     | 修改       | 收 `text/markdown`；`headersOnly`，見[§檔案怎麼給](#檔案怎麼給)                                                                                                                       |
| 純函式     | `guideline_attachments.py`                                                                                                                                                        | 修改       | 加「存著的類型 → 給出去的類型」與「能不能內嵌」兩個純函式，外框、service 與 router 共用；檔頭「一律下載、不內嵌」那一句跟著改。`GUIDELINE_ATTACHMENT_POLICY`、`guideline_scope` 不變  |
| 沿用       | `core/upload_storage.py` 的 `UploadStorage.open`；`router/common.py` 的 `WORKSPACE_GRANT`、`RunTypeQuery`、`read_json_body`；`service/annotation_tasks.py` 的 `find_granted_task` | 不改       | 存放的位置、授權、讀 body、快照裡再找一次任務                                                                                                                                         |
| 靜態檢查   | `backend/tests/lint/test_annotation_list_readers.py`                                                                                                                              | 修改       | `ENTRIES` 加新的 router 與 service，它們背後也不能碰作答、整輪的進度與資料集                                                                                                          |

**新增前搜過什麼**：讀說明附件的只有 `TaskGuidelineUpdateService.attachment` 與它的 `find_guideline`，後者把兩組一起讀出來，所以標記員這一側只共用「打開檔案」與「回檔案」，不共用「找版本」。頭像的檔案回應（`account`）在別的模組，不共用。`app/core/` 不加東西。

```mermaid
classDiagram
  direction LR
  class get_annotation_guideline_file {
    <<router，新增>>
  }
  class update_annotation_guideline_confirmation {
    <<router，新增>>
  }
  class get_task_guideline_attachment {
    <<router，既有>>
  }
  class GuidelineFileResponse {
    <<router，搬出並加參數>>
    +GuidelineFileResponse(file GuidelineAttachmentFile, *, inline bool)
  }
  class AnnotationGuidelineService {
    <<service，新增>>
    +file(grant AccessGrant, run_type RunType, guideline_id UUID, index int) GuidelineAttachmentFile
    +confirm(grant AccessGrant, run_type RunType, guideline_id UUID) None
  }
  class AnnotationWorkspaceService {
    <<service，沿用 #1279>>
    +open(grant AccessGrant, run_type RunType, wanted str | None, locale str) AnnotationWorkspaceData
  }
  class TaskGuidelineUpdateService {
    <<service，既有>>
    +attachment(grant AccessGrant, version_no int, group GuidelineGroup, index int) GuidelineAttachmentFile
  }
  class GuidelineFileOpener {
    <<service，搬出>>
    +open(task_id UUID, version_id UUID, index int, asset Mapping~str, Any~) GuidelineAttachmentFile
  }
  class guideline_confirmation_rules {
    <<純函式，新增>>
    +confirmation_required(guideline AnnotatorGuideline | None) bool
  }
  class AnnotationWorkspaceRepository {
    <<repository，沿用 #1279，擴充>>
    +annotator_guideline(run_id UUID, user_id UUID) AnnotatorGuideline
  }
  class GuidelineConfirmationRepository {
    <<repository，新增>>
    +add(user_id UUID, guideline_version_id UUID, now datetime) None
  }
  class AnnotatorGuideline {
    <<value object，repr 不含內容>>
    +version_id UUID
    +forced bool
    +text str
    +assets tuple
    +confirmed bool
  }
  class TaskGuidelineConfirmation {
    <<model，新增>>
    +id UUID
    +user_id UUID
    +guideline_version_id UUID
    +confirmed_at datetime
  }
  class TaskGuidelineVersion {
    <<model>>
    +id UUID
    +annotator_guideline_text str
    +annotator_guideline_assets list
  }
  get_annotation_guideline_file --> AnnotationGuidelineService
  get_annotation_guideline_file --> GuidelineFileResponse
  update_annotation_guideline_confirmation --> AnnotationGuidelineService
  get_task_guideline_attachment --> TaskGuidelineUpdateService
  get_task_guideline_attachment --> GuidelineFileResponse
  AnnotationGuidelineService --> AnnotationWorkspaceRepository
  AnnotationGuidelineService --> GuidelineFileOpener
  AnnotationGuidelineService --> GuidelineConfirmationRepository
  TaskGuidelineUpdateService --> GuidelineFileOpener
  AnnotationWorkspaceService --> AnnotationWorkspaceRepository
  AnnotationWorkspaceService ..> guideline_confirmation_rules
  AnnotationGuidelineService ..> guideline_confirmation_rules
  AnnotationWorkspaceRepository --> TaskGuidelineVersion
  AnnotationWorkspaceRepository --> TaskGuidelineConfirmation
  GuidelineConfirmationRepository --> TaskGuidelineConfirmation
```

沒有新的跨模組呼叫，不加 `ignore_imports`。

## 三個操作

路徑前綴是 `/api/v1/tasks/{taskId}/acting-roles/{actingRole}`，作用角色只收 `annotator`，授權順序照 #1279 的 `api-contract.md` §授權順序。

### 外框多三個欄位：`getAnnotationWorkspace`

| 欄位                            | 型別                               | 來源                                                                          |
| :------------------------------ | :--------------------------------- | :---------------------------------------------------------------------------- |
| `guidelineId`                   | string（UUID），可空               | 釘住的版本的識別碼，隨機產生，看不出是第幾版。自己一筆都沒有時是 `null`       |
| `guidelineFiles`                | `{ index, fileName, mediaType }[]` | 標記員那一組的附件，依上傳的順序，`index` 從 0 起算。最多 10 個。沒有是空陣列 |
| `guidelineConfirmationRequired` | boolean                            | 進場要不要先顯示說明，見[§要不要先讀說明](#要不要先讀說明)                    |

`guidelineText` 是 #1279 的，不變。三個欄位都是加上去的，不是 BREAKING；#1279 鎖住欄位名單的測試與「外框拿得到的」那一條契約跟著改。不給檔案大小、上傳時間、存放的位置、版本號，也不說有另一組。

### `getAnnotationGuidelineFile`：`GET …/annotation-guideline-files/{index}`

query：`runType`、`guidelineId`，都必填。回檔案本身，是 envelope 的檔案例外。

1. 在 `read_snapshot` 裡照 #1279 找任務、資格與那一次執行，確認自己那一份不是空的，再讀那一次執行釘住的版本裡標記員那一組
2. `guidelineId` 和它相同、`index` 在範圍內，才從儲存打開
3. 快照結束之後才開檔與傳送，傳檔案的期間不佔著資料庫的快照

下列全部是同一個 `404`，除了追蹤編號逐字相同：看不到任務、不是標記員、自己一筆都沒有、`guidelineId` 是別的版本、別的任務或不是 UUID、`index` 不是數字或超出範圍、檔案不在儲存裡。`index` 與 `guidelineId` 的形狀在授權之後檢查，不回 `422`。

### `updateAnnotationGuidelineConfirmation`：`PUT …/annotation-guideline-confirmation`

body：`runType`、`guidelineId`，不收其他欄位（多了回 `422`）；帳號取自登入，時間由系統填。成功 `200`，`data` 是 `{ "guidelineConfirmationRequired": false }`。

- 釘住的版本由那一次執行決定，`guidelineId` 不同就是 `404`、什麼都不寫。前端收到 `404` 就重讀外框：外框也 `404` 是失去角色；`200` 就是換了版本，彈窗換成新的內容
- 現在不需要確認（已經確認過、開關沒開、那一組什麼都沒有）→ 同樣的 `200`，不寫。開關關掉的期間不累積紀錄
- `INSERT … ON CONFLICT DO NOTHING`，同時按兩次只有一列，時間是第一次的。service 擁有交易；失敗 rollback、不重試，彈窗留著
- 角色剛好在同一刻被移除時，可能先記下再失去角色。沒有影響：紀錄屬於帳號，他仍然進不了工作區

## 要不要先讀說明

四項都成立才是 `true`：任務的 `force_guideline` 開著；作用角色是標記員而且自己有資料；標記員那一組有說明內容或附件；這個帳號沒有確認過這個版本。

| 情況                                 | 結果                          | 規格                    |
| :----------------------------------- | :---------------------------- | :---------------------- |
| 任務說明另存新版，目前這一回合沒變   | `false`：執行仍指向原來的版本 | 04-02-S67               |
| 新回合釘住新版                       | `true` 一次                   | 04-02-S66               |
| 新回合釘住同一版                     | `false`                       | 04-02 §指引閘門 第 7 條 |
| 只有審核員那一組有說明               | `false`，也不透露有那一組     | 04-02-S380              |
| 換裝置、清瀏覽器資料、移除後再加回來 | `false`：以帳號為鍵           | 04-02-S39、S64          |
| 同一台電腦換一個帳號                 | `true`                        | 04-02-S40               |

- 空白的說明內容：去掉前後空白之後是空的，就當成沒有。和前端用同一個結果，因為要不要跳只由後端說
- 這是**顯示政策，不是授權**：題目的讀取不因為還沒確認而拒絕。規格也沒有說送出時要擋（O2）

## 檔案怎麼給

| 類型     | 副檔名                           | `Content-Type`                          | `Content-Disposition`             | 前端怎麼用                                      |
| :------- | :------------------------------- | :-------------------------------------- | :-------------------------------- | :---------------------------------------------- |
| PDF      | `.pdf`                           | `application/pdf`                       | `inline; filename*=UTF-8''{檔名}` | 彈窗裡的內嵌框直接載入這個網址                  |
| 圖片     | `.png`、`.jpg`、`.jpeg`、`.webp` | `image/png`、`image/jpeg`、`image/webp` | `attachment; …`                   | 以請求讀回來，用 `blob:` 顯示（`img-src` 准許） |
| Markdown | `.md`、`.markdown`               | `text/markdown; charset=utf-8`          | `attachment; …`                   | 以請求讀成文字，由前端排版                      |

三種都另外帶 `Content-Length`、`Cache-Control: private, no-store`、`X-Content-Type-Options: nosniff`；公開入口再加上 `security-headers` 的整組，值不變：`frame-ancestors 'self'` 與 `X-Frame-Options: SAMEORIGIN` 准許自己的頁面內嵌它。

- **能執行程式的類型不會被內嵌**：
  1. 上傳只收上表七種副檔名，SVG 與 HTML 上傳不了；類型由副檔名決定並核對內容，不採用瀏覽器說的類型
  2. 內嵌的名單只有 `application/pdf` 一項，寫成常數，不是「除了某些以外」。存著的類型不在上表五種裡時，一律改成 `application/octet-stream` 加 `attachment`。外框的 `mediaType` 用同一個函式換，所以遇到時也是這一種，不會讓整個外框失敗
  3. `nosniff` 讓瀏覽器只照 `Content-Type` 處理，所以內容開頭像 PDF、後面夾著網頁標記的檔案也不會被當成網頁
- **大小**：一個最多 20 MB、一組最多 10 個，照上傳時的限制；讀取不另設上限，64 KB 一塊串流，不整份放進記憶體。沒有分段下載
- **PDF 先問再載**：內嵌框載入失敗時，頁面拿不到狀態碼與追蹤碼。前端先以同一個網址發一次 `GET`，標頭到了就看狀態：`200` 立刻中止、不讀本文，再把網址交給內嵌框；其他就顯示規格的那一句，下方是那一次的追蹤碼。登入過期也在這一次更新
  - **不會下載兩次**：第一次只收到標頭與已經在路上的一小段；`proxy_buffering off`，所以入口不會先替用戶端收完，後端發現斷線就停止讀檔並關檔。代價是多一次授權與開檔
  - 沒選的做法：另開 `HEAD` 或「只問狀態」的參數，會多一種要授權與測試的形狀；整份讀回來再內嵌，則要 `blob:`（I4）
- **唯一的 HTTP 出口要改兩處**：`frontend/src/api/mutator.ts` 現在只把三種圖片當成檔案，其他類型一律是「格式不對」
  - **由呼叫端宣告要收哪些檔案類型**，出口只比對，不再有一份全站共用的名單。只有讀說明檔案的操作收 `text/markdown` 與三種圖片；頭像仍只收圖片。沒有操作收 PDF，因為不該把整份 PDF 讀進頁面
  - `ApiFetchOptions` 加 `headersOnly`：`200` 而且類型是 `application/pdf` 時中止並回空值，錯誤照舊轉成 `ApiError`。這個中止不得被當成使用者取消或逾時
  - 說明檔案最大 20 MB，出口預設 15 秒逾時不夠，呼叫時給 `timeoutMs` 120 秒
- **不能內嵌 PDF 的瀏覽器**：給一個帶 `download` 屬性的同源連結，用同一個網址；`inline` 不影響它，檔名仍取自標頭。後端不必多做
- **經公開入口時 `nosniff` 只能有一行**：後端自己帶一行，`frontend/nginx.conf` 又加一行，而且沒有拿掉上游的，照設定檔讀起來現在的附件下載會有兩行，違反主規格 `security-headers`「每個安全標頭只出現一次」。本單在 `/api/v1/` 那一段加 `proxy_hide_header X-Content-Type-Options;`，後端照樣帶，直接連後端時才有保護；端對端測試逐行讀附件的標頭
- **任務詳情的下載不變**：`getTaskGuidelineAttachment` 的標頭逐字相同，仍然一律 `attachment`

### 檔案不見了

`UploadStorage.open` 說沒有這個檔案時，`GuidelineFileOpener` 丟 `NotFoundError`，並記一行 `WARNING`：任務識別碼、版本識別碼、第幾個，不含檔名與存放的位置。儲存本身出錯（讀不到磁碟）仍是 `500`，那是系統故障。

`getTaskGuidelineAttachment` 現在對不見的檔案回 `500`。它和本單呼叫同一段程式，所以在這裡一起修正，連帶改：

| 要改的                                                                                                                         | 從                                    | 到                                                                                                                                               |
| :----------------------------------------------------------------------------------------------------------------------------- | :------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/tests/integration/task/test_task_guideline_attachment.py` 的 `test_a_file_missing_from_the_storage_is_a_server_error` | 斷言 `500 INTERNAL_ERROR`             | 改名 `…_is_not_found`，斷言 `404 NOT_FOUND`，和別的 `404` 除了追蹤編號與時間逐字相同；沒有檔名與任務識別碼的斷言留著；加「log 有一行，不含檔名」 |
| 主規格 `task-settings`「指引附件只以版本、組別與序號下載」末句                                                                 | 檔案不在儲存裡是 `500 INTERNAL_ERROR` | `404 NOT_FOUND`，由 specs 寫 delta                                                                                                               |
| `error-codes.mdx`、`endpoint-authorization.mdx`、`backend-modules.mdx` 的對應說明                                              | 檔案不在儲存裡回 `500`                | 規劃中的一節先寫明，實作時改本文                                                                                                                 |

`TaskGuidelineUpdateService.attachment` 現在丟的是 `LookupError`，由全站的處理變成 `500`；搬出之後改丟 `NotFoundError`。

另加一個測試：儲存丟 `UploadStorageError` 時兩個端點仍是 `500`。

## 一定不會出現的

| 內容                                 | 怎麼成立                                                                   | 怎麼測                                                                                                                          |
| :----------------------------------- | :------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ |
| 審核員那一組的文字、檔案、檔名與個數 | 查詢只選標記員的兩欄；沒有組別的參數；`404` 不說原因                       | 04-02-S378；審核員那一組帶記號，外框、每一個 `index`、`404` 與 log 都找不到；只有審核員那一組有檔案時，回應和兩組都沒有逐字相同 |
| 其他版本，或有沒有新版               | 版本只由那一次執行決定；`guidelineId` 只比對                               | 另存新版之後，外框與檔案逐字不變；拿新版、舊版與別的任務的 `guidelineId` 都是同一個 `404`                                       |
| 存放的位置、大小、上傳的人與時間     | schema 沒有這些欄位                                                        | 單元測試鎖住欄位名單                                                                                                            |
| 別人有沒有確認                       | 每一句都以登入者的帳號為條件，只回自己的一個布林；沒有任何端點列出確認紀錄 | 乙確認之後，甲的外框逐字不變；送別人的帳號識別碼是 `422`                                                                        |
| 標準答案、切分、測試集的任何資訊     | 兩個端點不碰 `dataset` 的表，也不看目前是哪一筆；換筆不影響說明            | 有測試集與沒有測試集的兩個任務，三個端點逐字相同（做法照 #1279）；全部端點的掃描找不到記號                                      |
| 說明內容、檔名與檔案內容進 log       | 值物件的 `repr` 不含內容；log 只有識別碼                                   | 帶記號的內容與檔名，掃 log                                                                                                      |

說明是專案負責人寫給標記員的，平台不檢查內容寫了什麼，和任務詳情相同。

## 前端要知道的

- 排版用 `react-markdown` 與 `remark-gfm`，第一次用到才載入；同一份說明裡的標題連結在視窗裡捲過去，不開新分頁（`ui-design.md` Q1、Q2）
- 標題的錨點由前端從標題文字推導，後端不參與，也不存。規則定了就不能改，因為 #1229 的審核理由會引用它
- 排版、網頁標記當文字、外部圖片改成連結都在前端；`img-src` 只有 `'self' data: blob:`，外部圖片就算漏了也載不進來
- 彈窗、右欄與抽屜都用外框的同一個回應。重讀外框時 `guidelineId` 變了，就連同已讀的檔案快取一起換；快取的鍵要含 `guidelineId` 與 `index`
- 失去角色時，說明檔案的快取和 #1279 的三個一起清掉

## 關鍵情境

共同的前段：沒登入 `401`、看不到任務或不是標記員 `404`、平台關掉那一格 `403`，同 #1279。純前端的情境（檔案列、三種預覽、焦點、排版與錨點）不畫。

### Scenario: 開了就彈一次

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWorkspaceService
  participant R as AnnotationWorkspaceRepository
  participant P as guideline_confirmation_rules
  participant DB
  Client->>S: GET …/annotation-workspace?runType=dry_run&datasetItemId=…（授權已通過）
  S->>DB: read_snapshot：任務、資格、哪一次執行、自己的筆數、位置（#1279）
  S->>R: annotator_guideline(執行, 登入者的帳號)
  R->>DB: 一句：釘住的版本的標記員兩欄、任務的開關，與這個帳號確認過沒有
  S->>P: confirmation_required(這一份說明，含開關)
  P-->>S: 是
  S-->>Client: 200：guidelineText、guidelineFiles、guidelineId、guidelineConfirmationRequired true
```

### Scenario: 確認過不再彈

```mermaid
sequenceDiagram
  participant Client
  participant Router as update_annotation_guideline_confirmation
  participant S as AnnotationGuidelineService
  participant R as Repository
  participant DB
  Client->>Router: PUT …/annotation-guideline-confirmation {runType, guidelineId}（帶 CSRF；授權已通過）
  Router->>S: confirm(grant, runType, guidelineId)
  S->>R: 那一次執行釘住的版本、確認過沒有
  R->>DB: SELECT
  alt guidelineId 不是釘住的那一版，或自己一筆都沒有
    S-->>Client: 404，什麼都沒寫
  else 還需要確認
    S->>R: add(登入者的帳號, 版本, 現在)
    R->>DB: INSERT … ON CONFLICT DO NOTHING
    S->>DB: COMMIT
  else 不需要（已經確認過、開關沒開、沒有說明）
    Note over S: 不寫
  end
  S-->>Client: 200：guidelineConfirmationRequired false
  Client->>Router: 重新整理後 GET …/annotation-workspace
  Router-->>Client: 200：guidelineConfirmationRequired false
```

### Scenario: 換指引版本要重新確認

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWorkspaceService
  participant R as AnnotationWorkspaceRepository
  participant DB
  Note over Client,DB: 第 1 回合釘住版本 1，他確認過；說明存成版本 2，第 2 回合發布時釘住它
  Client->>S: GET …/annotation-workspace?runType=dry_run
  S->>DB: 目前這一輪最新的回合是第 2 回合
  S->>R: annotator_guideline(第 2 回合的執行, 帳號)
  R->>DB: 版本 2 的標記員兩欄；這個帳號對版本 2 沒有紀錄
  S-->>Client: 200：新的 guidelineId、guidelineConfirmationRequired true
  Note over Client: 舊畫面若拿版本 1 的 guidelineId 按確認，得到 404，重讀外框
```

### Scenario: 標記員只看得到標記員那一組說明

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationGuidelineService
  participant R as AnnotationWorkspaceRepository
  participant O as GuidelineFileOpener
  participant DB
  participant Store as UploadStorage
  Client->>S: GET …/annotation-guideline-files/1?runType=dry_run&guidelineId=…（授權已通過）
  S->>R: read_snapshot：那一次執行釘住的版本，只選標記員的兩欄
  R->>DB: SELECT
  Note over S: 標記員那一組只有 a.pdf，所以只有 index 0
  S-->>Client: 404，和檔案不存在相同；不說有另一組
  Client->>S: 同一個請求，index 0
  S->>O: open(任務, a.pdf 那一項)
  O->>Store: open(任務的範圍, 存著的鍵)
  Store-->>O: 檔案
  S-->>Client: 200：a.pdf
```

### Scenario: PDF 不開新分頁

```mermaid
sequenceDiagram
  participant Client
  participant Router as get_annotation_guideline_file
  participant S as AnnotationGuidelineService
  Client->>Router: 先發一次請求，只看標頭
  Router->>S: file(grant, runType, guidelineId, 0)
  S-->>Router: 檔案與存著的類型
  Router-->>Client: 200，application/pdf、inline、nosniff、private, no-store
  Note over Client: 取消本文，把同一個網址交給彈窗裡的內嵌框
  Client->>Router: 內嵌框的 GET，帶同一組 cookie
  Router-->>Client: 200，64 KB 一塊
```

### Scenario: 說明檔案失效不擋標記

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationGuidelineService
  participant O as GuidelineFileOpener
  participant Store as UploadStorage
  Client->>S: GET …/annotation-guideline-files/0?…
  S->>O: open(任務, guide.pdf 那一項)
  O->>Store: open(…)
  alt 檔案不在儲存裡
    Store-->>O: UploadNotFoundError
    O->>O: 一行 WARNING，沒有檔名
    O-->>Client: 404 NOT_FOUND，帶 traceId
  else 儲存讀不到
    Store-->>O: UploadStorageError
    O-->>Client: 500 INTERNAL_ERROR，帶 traceId
  end
  Note over Client: 兩種都顯示規格的同一句，下方是這次的追蹤碼；題目與換筆照常
```

### Scenario: 帳號刪除後確認紀錄還在

```mermaid
sequenceDiagram
  participant Admin as 系統管理員
  participant U as account 的帳號刪除
  participant DB
  Admin->>U: 刪除已停用的 B
  U->>DB: 就地匿名化 users 的那一列；不刪列
  Note over DB: task_guideline_confirmation 沒有任何改變：版本與時間都在，姓名與 Email 本來就不在這張表
```

## 測試

後端整合測試用真的路由、真的上傳儲存與兩種資料庫。

| 驗什麼                                     | 怎麼驗                                                                                                                                                                                                            |
| :----------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 04-02-S39、S40、S59、S60、S64 到 S67、S380 | 用產品的操作建立任務、存說明、發布；換一個 client 當作換裝置；S39 的 14 個月以固定的 `Clock`                                                                                                                      |
| 確認                                       | 重按、兩個同時按只有一列而且時間是第一次的；`guidelineId` 是舊版、新版、別的任務、不是 UUID；開關沒開時不寫；停用、移除、封存之後；移除後加回來仍然有效；沒帶 CSRF 是 `403`                                       |
| 04-02-S383                                 | 確認、停用、真的刪除帳號之後查資料庫：那一列的版本與時間不變；這張表沒有姓名與 Email 的欄位；直接刪 `users` 的列會被 RESTRICT 擋下                                                                                |
| 檔案                                       | 五種類型的標頭逐字比對；檔名含中文、引號與換行字元；存著不認得的類型時是 `application/octet-stream` 加 `attachment`；20 MB 的檔案位元組相同；用戶端中途斷線時檔案有關                                             |
| 不能內嵌的                                 | 上傳 `.svg`、`.html`，以及內容是網頁而副檔名是 `.pdf` 的檔案都被拒；內嵌名單恰好一項                                                                                                                              |
| 一律相同的 `404`                           | [§三個操作](#三個操作)列的每一種，逐字比對                                                                                                                                                                        |
| 授權                                       | S10 的八種情形乘兩個端點；審核員、專案負責人各自 `404`；兼任的人和只當標記員的人逐字相同                                                                                                                          |
| 掃描全部端點                               | `tests/support/leak_calls.py` 加兩個 `operationId`；`Target.path` 已有 `index`；受派的標記員在發布之後兩個都是 `200`                                                                                              |
| 句數                                       | 外框的句數和 #1279 相同；檔案 4 句以內、確認 5 句以內，和筆數無關                                                                                                                                                 |
| migration                                  | 升、降、再升；兩種資料庫的欄位說明                                                                                                                                                                                |
| 唯一的 HTTP 出口                           | `frontend/src/api/mutator.test.ts`：宣告了 Markdown 的操作讀得回來；頭像的操作收到 Markdown 仍被拒；`headersOnly` 在 `200` 時中止而且不讀本文，`404` 帶得出追蹤碼，`401` 會更新再問一次，使用者取消與逾時仍分得開 |
| 不下載兩次                                 | 端對端測試打開一份 20 MB 的 PDF：第一個請求是被中止的，收到的遠小於檔案；後端的測試在標頭之後斷線，檔案有關上                                                                                                     |
| 內嵌 PDF                                   | **經公開入口（nginx）的端對端測試**：彈窗裡真的畫出 PDF、沒有新分頁、沒有 CSP 違規。Vite 開發伺服器不送 CSP，不能代替                                                                                             |

`critical-coverage.json` 的「答案隔離」加 `service/annotation_guideline.py`、`service/guideline_files.py`；`repository/annotation_workspace.py` 已由 #1279 列入。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`、`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                                  | 異動 | 摘要                                                                   |
| :--------------------------- | :---------------------------------- | :--- | :--------------------------------------------------------------------- |
| `backend-modules.mdx`        | §04-02 說明檔案與先讀說明（規劃中） | 新增 | 分層、給哪一組與哪一版、檔案怎麼給、確認紀錄、類別圖與記下確認的時序圖 |
| `backend-modules.mdx`        | §模組一覽、§表的歸屬                | 修改 | 兩個端點；`task_guideline_confirmation` 歸 `task`                      |
| `error-codes.mdx`            | §task 的說明檔案與確認（規劃中）    | 新增 | 沒有新的碼；檔案不見了改成 `404`                                       |
| `endpoint-authorization.mdx` | §說明檔案與確認的端點（規劃中）     | 新增 | 兩列，與外框多的三個欄位                                               |
| 三份                         | §決策紀錄                           | 新增 | 各一列，標為規劃                                                       |

`frontend-routes.mdx` 由 `ui-design.md` 那一側改。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                            | 異動                        | 欄位／索引                                                                                                                                                          | 波及的表                                             | Alembic migration 可逆                                                                       | SQLite 與 PostgreSQL 的差異               |
| :---------------------------- | :-------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------- | :------------------------------------------------------------------------------------------- | :---------------------------------------- |
| `task_guideline_confirmation` | 新增（第 49 張，`task` 組） | `id` 主鍵；`user_id` FK → `users`、RESTRICT；`guideline_version_id` FK → `task_guideline_version`、RESTRICT；`confirmed_at`。唯一 `(user_id, guideline_version_id)` | `users`、`task_guideline_version` 被參照，結構都不變 | 可以：刪掉這一張表。已經記下的確認會遺失、補不回來，之後每個人要再確認一次；其他資料不受影響 | 沒有：同一句 `CREATE TABLE`，不重建別的表 |

- **不存任務**：版本屬於哪個任務不會變，從版本就查得到，多存一欄只會多一個可能不一致的地方
- **帳號刪除**：平台的刪除是就地匿名化同一列 `users`，所以 RESTRICT 不會擋住它，只擋住真的把列刪掉；這一列留著版本與時間，沒有姓名與 Email
- **不改、不刪**：應用程式沒有修改或刪除的路徑
- **誰讀**：只有本人的請求，而且只變成一個布林。專案負責人看不到誰確認過，也不進匯出與紀錄檔
- **規格頁的資料規劃入口**：規格 04-02 §資料欄位 的那一行同時改成 9 張表，加上 `task_guideline_confirmation`，`pnpm check:er` 會比對。它是指到資料規劃的索引，不是需求，所以不加變更標示，和 05-03 相同
- 唯一鍵的第一欄是 `user_id`，刪除檢查用得到，不另加索引

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不改）。不在 `core`、但兩個端點共用的：

| 項目           | `GuidelineFileOpener.open`                                                                 |
| :------------- | :----------------------------------------------------------------------------------------- |
| 例外歸哪一類   | 檔案不在儲存裡是 `NotFoundError`，使用者的 `404`；`UploadStorageError` 是伺服器故障，`500` |
| 同步或 async   | async，讀磁碟在執行緒裡做                                                                  |
| 失敗後誰負責   | 沒有寫入，不重試；開好的檔案由回應關閉，包含用戶端斷線                                     |
| 生命週期與邊界 | 只活在這個請求。它**不檢查權限與組別**，呼叫端要先確定這一項給得了這個人                   |
| 下一個呼叫者   | #1228 的審核員，兩組各自呼叫                                                               |

## 權限檢查點

| 動作       | 第 2、3 步                                      | 之後                                                                     |
| :--------- | :---------------------------------------------- | :----------------------------------------------------------------------- |
| 讀說明檔案 | 作用角色是標記員而且他有；`annotation.annotate` | 發布過；快照裡再確認；自己有資料；是那一次執行釘住的版本裡標記員那一組的 |
| 記下確認   | 同上；另有 CSRF                                 | 同上；只寫自己帳號的一列                                                 |

對到 PRD §權限矩陣「04 標記清單與標記工作區」的產出標記，標記員 `R/C/E (o)`：讀用 `R`，確認用 `C`。沒有超出上限。

## 風險

| 風險                                                                                                                | 處理                                                                              |
| :------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------- |
| 瀏覽器內建的 PDF 檢視器遇到整組安全標頭（回應本身也帶 `object-src 'none'`）會不會不畫，只查了標頭的規則，還沒有實測 | 實作的第一步就經公開入口試一次。畫不出來就停下回報，不自己放寬 `security-headers` |
| 很大的 Markdown：上傳准許 20 MB，一組最多 10 份，彈窗又要全部接起來                                                 | 一份超過 1 MB 就不排版（O3）；一份一份讀，不同時讀十份                            |
| 先問再載會多一次授權與一次開檔                                                                                      | 兩次都只有幾句查詢，本文取消得很早                                                |

## 和其他單的關係

- 依賴 #1279、#778 與 #1317（維護者 2026-12-23 的順序）。外框與欄位名單的測試 #778 已改過，#1317 還會改同一個 service；#1317 沒有遷移，本單的遷移接在 `c6f2a9d41b73` 或當時最新的一版之後
- #1228 加審核員時：外框多審核員那一組的欄位，檔案端點多一種作用角色；審核員看兩組，那時要另外決定怎麼在請求裡分辨是哪一組，標記員的形狀不變
- #1317：送出不要求先確認（O2）；它的 `use-lead-time.ts` 在彈窗按下確認之前不計時

## 技術待決問題

沒有未決的題目。都由主 session 於 2026-12-23 依維護者 2026-12-22 的授權決定（記在 [#1280](https://github.com/label-suite/label-suite/issues/1280)），維護者可覆核。

| #   | 問題                                 | 決定                                                                                                                                                  |
| :-- | :----------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| O1  | 要先讀說明，而其中一份檔案已經不見了 | `404` 不擋確認，在它的位置寫規格的那一句；連不上或 `5xx` 是暫時的，留著彈窗、給「重試」，不能確認。`system-analysis.md` §給設計的限制 第 5 條照這個讀 |
| O2  | 沒有確認過的人送出標記，後端擋不擋   | 不擋。確認是進場時的提醒，不是送出的條件                                                                                                              |
| O3  | 很大的 Markdown                      | 一份超過 1 MB（1,048,576 位元組）改用純文字顯示全文；上傳的上限不改                                                                                   |

O1、O3 與 `ui-design.md` 的 Q2、Q3 由 #1307 寫進規格 04-02：§說明檔案的三種預覽 第 6、10 到 12 條、§指引閘門 第 9、10 條、Q72、Q73。
