# permission-authorization Specification

## Purpose

定義授權四段在第 1、2 段（`auth-guard`）之後的共用判斷：任務範圍操作的任務成員身分、操作對到權限矩陣中已啟用的權限鍵與對應角色的格、格通過後的附加條件與答案隔離，以及每一種拒絕回什麼、錯誤外層不外露什麼，讓之後每個模組的受保護操作都依同一套規則放行或拒絕。

## Requirements

### Requirement: 授權依固定順序判斷，任一步不通過就停

需要權限的操作 SHALL 依序判斷：第 1、2 段的帳號與系統角色、任務範圍操作的任務成員身分、權限鍵與矩陣格、附加條件；任一步不通過即拒絕，不再判斷後面的步驟，也沒有「預設允許」。格通過不等於能碰那一筆資料。

來源：規格 06-02 §授權判斷的順序 第 1–7 條；security-agent-rules S3；ADR-004 D6；clarification Q1。

#### Scenario: 沒有成員身分時先回找不到

- **WHEN** 一位在任務 T 沒有任何成員身分的平台成員，呼叫一個需要任務層鍵 `task.detail.edit` 的任務 T 範圍操作
- **THEN** 系統回覆 `404`、`code` 為 `"NOT_FOUND"`，不是 `403`

#### Scenario: 格為關時不再檢查附加條件

- **WHEN** 任務 T 的審核員（`task.detail.edit` 的格為關）呼叫一個需要 `task.detail.edit`、同時宣告了「看不到就回找不到」附加條件的任務 T 範圍操作
- **THEN** 系統回覆 `403`、`code` 為 `"PERMISSION_DENIED"`，附加條件沒有被執行

### Requirement: 平台層操作依系統角色那一格判斷

需要平台層鍵的操作 SHALL 以這一次從資料庫讀到的系統角色（`user` 或 `super_admin`；Seeder 管理員是 `super_admin`）查那一格：格為開才放行，格為關回 `403 PERMISSION_DENIED`。系統角色 MUST 每次從資料庫讀，不沿用憑證內的值。

來源：規格 06-02 §授權判斷的順序 第 3 條、§預設矩陣 第 1 條、§固定格不能改；ADR-004 D2、D6；security-agent-rules S3；clarification Q3。

#### Scenario: 平台層操作依系統角色那一格判斷

- **WHEN** 矩陣為初始狀態，平台成員與系統管理員各呼叫一次需要 `task.list.view` 的操作，以及需要 `admin.user_management.view` 的操作
- **THEN** 兩人呼叫 `task.list.view` 都成功；`admin.user_management.view` 由系統管理員呼叫時成功，由平台成員呼叫時回 `403`、`code` 為 `"PERMISSION_DENIED"`

#### Scenario: Seeder 管理員依系統管理員那一欄判斷

- **WHEN** Seeder 管理員呼叫需要 `admin.role_settings.manage` 的操作
- **THEN** 操作成功

#### Scenario: 系統角色降級後下一次操作就被拒

- **WHEN** 系統管理員呼叫需要 `admin.user_management.view` 的操作成功後，他的系統角色在資料庫改為 `user`，他以同一組登入 cookie 再呼叫一次
- **THEN** 第二次回 `403`、`code` 為 `"PERMISSION_DENIED"`

### Requirement: 認不得的鍵與待啟用的鍵一律拒絕

操作對到的權限鍵不在白名單內，或在白名單內但尚未啟用時，系統 SHALL 一律回 `403 PERMISSION_DENIED`，即使矩陣裡那個鍵對應角色的格為開。尚未啟用的鍵是 `admin.platform_overview.view`、`task.lifecycle.manage`、`task.delete`、`annotation.exception.resolve`、`annotation.dispute.adjudicate`。

來源：規格 06-02 §五個已登錄、待啟用的鍵 第 1–5 條、§授權判斷的順序 第 5 條；ADR-004 D6；clarification P4。

#### Scenario: 認不得的鍵被拒絕

- **WHEN** 系統管理員呼叫一個宣告需要白名單外的鍵 `admin.unknown.view` 的操作
- **THEN** 系統回覆 `403`、`code` 為 `"PERMISSION_DENIED"`

#### Scenario: 待啟用的鍵按認不得的鍵拒絕

- **WHEN** 系統管理員呼叫需要 `admin.platform_overview.view` 的操作（矩陣中系統管理員那一格為開），以及任務 T 的專案負責人呼叫需要 `task.delete` 的任務 T 範圍操作（矩陣中專案負責人那一格為開）
- **THEN** 兩次都回 `403`、`code` 為 `"PERMISSION_DENIED"`，與認不得的鍵是同一個回應

### Requirement: 鍵的層級要與操作的範圍相符

平台層的鍵只能用在不屬於任何任務的操作，任務層的鍵只能用在任務範圍的操作；層級不符時系統 SHALL 回 `403 PERMISSION_DENIED`。系統角色 MUST NOT 拿到任務層的鍵，任務角色 MUST NOT 拿到平台層的鍵。

來源：規格 06-02 §適用格，錯層的不存 第 3 條、§授權判斷的順序 第 5 條；PRD §權限矩陣 表下第 2 條。

#### Scenario: 任務層的鍵用在非任務範圍的操作

- **WHEN** 系統管理員呼叫一個不屬於任何任務、卻宣告需要任務層鍵 `task.detail.view` 的操作
- **THEN** 系統回覆 `403`、`code` 為 `"PERMISSION_DENIED"`

#### Scenario: 平台層的鍵用在任務範圍的操作

- **WHEN** 任務 T 的專案負責人呼叫一個任務 T 範圍、卻宣告需要平台層鍵 `task.create` 的操作
- **THEN** 系統回覆 `403`、`code` 為 `"PERMISSION_DENIED"`

### Requirement: 矩陣版本不存在或用到的格缺列就拒絕

判斷時讀不到矩陣版本，或這一次用到的任一生效角色的格不存在，系統 SHALL 回 `403 PERMISSION_DENIED`；缺列 MUST NOT 被當成「關」以外的值，也 MUST NOT 以預設值補上。判斷只看這一次用到的格：其他格缺列或矩陣裡有認不得的鍵的列，不影響這一次的結果。

來源：規格 06-02 §適用格 第 6 條、§授權判斷的順序 第 5 條；ADR-004 D6；security-agent-rules S3；clarification P3。

#### Scenario: 版本不存在時一律拒絕

- **WHEN** 矩陣版本的那一列被刪除後，系統管理員呼叫需要 `dashboard.view` 的操作
- **THEN** 系統回覆 `403`、`code` 為 `"PERMISSION_DENIED"`

#### Scenario: 用到的格缺列時拒絕

- **WHEN** 平台成員 × `task.create` 那一列被刪除後，平台成員與系統管理員各呼叫一次需要 `task.create` 的操作
- **THEN** 平台成員那一次回 `403`、`code` 為 `"PERMISSION_DENIED"`；系統管理員那一次成功

#### Scenario: 認不得的鍵的列不影響其他判斷

- **WHEN** 矩陣多了一列白名單外的鍵 `legacy.removed.view`（平台成員、開），平台成員呼叫需要 `task.list.view` 的操作
- **THEN** 操作成功

### Requirement: 矩陣更新後下一次判斷就依新值

授權判斷 SHALL 每一次都讀當下的矩陣，矩陣的格被改過之後，下一次判斷 MUST 依新值，不沿用之前的結果。

來源：ADR-004 D6「第一版不快取」；security-agent-rules S3、S4；PRD §模組依賴「06 修改角色權限 → 03、04、05 依新權限擋下操作」；規格 06-02 §業務流程「改一次角色權限」；clarification P10。

#### Scenario: 關掉一格後下一次操作被拒

- **WHEN** 平台成員呼叫需要 `task.create` 的操作成功後，平台成員 × `task.create` 的格在資料庫改為關，他再呼叫一次
- **THEN** 第二次回 `403`、`code` 為 `"PERMISSION_DENIED"`

#### Scenario: 任務層的格關掉後下一次操作被拒

- **WHEN** 任務 T 的審核員呼叫需要 `task.detail.view` 的任務 T 範圍操作成功後，審核員 × `task.detail.view` 的格在資料庫改為關，他以同一組登入 cookie 再呼叫一次
- **THEN** 第二次回 `403`、`code` 為 `"PERMISSION_DENIED"`

### Requirement: 任務範圍的操作要有生效中的任務成員身分

任務範圍的操作 SHALL 每次從資料讀呼叫者在該任務生效中的任務角色；只有任務未封存、成員狀態為啟用的成員資格算生效。不是成員、成員身分已停用、仍在邀請中或已移除，或任務已封存時，一個任務層的鍵都拿不到，回 `404 NOT_FOUND`，與任務不存在同一個回應。系統角色 MUST NOT 隱含任何任務角色。唯一的例外是下載匯出檔：任務已封存時，啟用中的專案負責人沒有匯出權限得到 `403`，有匯出權限而且那一筆看得到得到「已被撤銷」，見 `task-exports`；它 MUST NOT 放行任何人，其他操作與其他人不變。

來源：規格 06-02 §授權判斷的順序 第 2、5、6 條、§兩層授權模型 第 2 條；規格 03-01 §誰看得到哪些任務 第 5 條、規格 03-03 §匯出 第 48、49 條、Q106、Scenario S415；規格 03-01 §已確認決議 Q26；術語表 §封存；PRD §權限矩陣 表下第 2 條；security-agent-rules S3、S10；clarification Q1、Q3；task-layer-authz clarification D1、D3。

#### Scenario: 失效的成員身分被拒絕

- **WHEN** 任務 T 的四位使用者——成員身分已停用的、仍在邀請中的、已移除的，以及從未是成員的——各呼叫需要 `task.detail.view` 的任務 T 範圍操作
- **THEN** 四次都回 `404`、`code` 為 `"NOT_FOUND"`，`message` 與呼叫一個不存在的任務時相同

#### Scenario: 系統管理員沒有任務角色時拿不到任務層的鍵

- **WHEN** 在任務 T 沒有任何成員身分的系統管理員呼叫需要 `task.detail.view` 的任務 T 範圍操作
- **THEN** 系統回覆 `404`、`code` 為 `"NOT_FOUND"`

#### Scenario: 換成另一個任務被拒絕

- **WHEN** 任務 T 的專案負責人把同一個操作的任務換成他不是成員的任務 U
- **THEN** 對任務 T 的呼叫成功，對任務 U 的呼叫回 `404`、`code` 為 `"NOT_FOUND"`

#### Scenario: 任務識別碼格式不對時當成找不到

- **WHEN** 已登入的專案負責人以不是 UUID 的任務識別碼 `not-a-uuid` 呼叫需要 `task.detail.view` 的任務範圍操作
- **THEN** 系統回覆 `404`、`code` 為 `"NOT_FOUND"`，不是 `422`

#### Scenario: 已封存任務的成員一律當成找不到

- **WHEN** 任務 A 已封存，成員資格仍為啟用的專案負責人呼叫需要 `task.detail.view` 的任務 A 範圍操作
- **THEN** 系統回覆 `404`、`code` 為 `"NOT_FOUND"`，`message` 與呼叫一個不存在的任務時相同

#### Scenario: 封存任務下載匯出檔的例外不放行

- **WHEN** 任務 A 已封存，成員資格仍為啟用的專案負責人在「匯出資料」開著與關掉時，與同一個任務啟用中的審核員，各下載任務 A 的一筆匯出檔
- **THEN** 專案負責人依序得到 `409`、`code` 為 `"TASK_EXPORT_REVOKED"`，與 `403`、`code` 為 `"PERMISSION_DENIED"`；審核員得到和不存在的任務相同的 `404`；三次都沒有拿到檔案

### Requirement: 任務頁面取生效角色的允許聯集

一人在同一任務有多個生效的任務角色、操作沒有指定作用角色時，系統 SHALL 以這些角色的允許聯集判斷：任一生效角色的格為開即通過第 3 段；任一生效角色的格缺列即拒絕。聯集只放寬「有沒有這個權限」，附加條件仍要逐一通過。

來源：規格 06-02 §一人多任務角色 第 1–3 條、§已確認決議 Q8；clarification P6。

#### Scenario: 任務頁面取聯集

- **WHEN** 某人在任務 T 同時是審核員與標記員（`task.detail.view` 的格審核員開、標記員關），呼叫需要 `task.detail.view` 的任務 T 範圍操作
- **THEN** 操作成功

#### Scenario: 聯集裡每個角色的格都關時拒絕

- **WHEN** 同一人呼叫需要 `task.detail.edit` 的任務 T 範圍操作（審核員與標記員的格都關）
- **THEN** 系統回覆 `403`、`code` 為 `"PERMISSION_DENIED"`

### Requirement: 指定作用角色時只依那一個角色判斷

操作指定了作用角色時，系統 SHALL 只依那一個角色的格判斷，不因呼叫者的其他任務角色而放寬；作用角色不是呼叫者在該任務生效中的角色時，回 `404 NOT_FOUND`。同一個操作可以讓每種作用角色各有自己的權限鍵；不在對照裡的角色也回 `404 NOT_FOUND`。請求帶來的角色或人員參數 MUST NOT 建立任何身分。

來源：規格 06-02 §一人多任務角色 第 4–7 條、§已確認決議 Q8；規格 04-02；clarification P6、Q3；規格 04-01 Q1；annotation-list-shell clarification Q5。

#### Scenario: 工作區只依作用角色

- **WHEN** 某人在任務 T 同時是專案負責人與審核員，以作用角色 `reviewer` 呼叫需要 `task.detail.edit` 的任務 T 範圍操作（專案負責人那一格開、審核員那一格關），以及以作用角色 `reviewer` 呼叫需要 `annotation.review` 的操作（審核員那一格開）
- **THEN** 前者回 `403`、`code` 為 `"PERMISSION_DENIED"`，沒有因為專案負責人那一格為開而放寬；後者成功

#### Scenario: 作用角色比聯集嚴格

- **WHEN** 同一人不指定作用角色呼叫需要 `task.detail.edit` 的任務 T 範圍操作，再以作用角色 `reviewer` 呼叫同一個操作
- **THEN** 不指定時取聯集而成功；指定 `reviewer` 時回 `403`、`code` 為 `"PERMISSION_DENIED"`

#### Scenario: 網址參數不能建立身分

- **WHEN** 只是任務 T 審核員的人，以作用角色 `annotator` 呼叫需要 `annotation.annotate` 的任務 T 範圍操作
- **THEN** 系統回覆 `404`、`code` 為 `"NOT_FOUND"`

#### Scenario: 每種作用角色用自己的權限鍵

- **WHEN** 操作把 `annotator` 對到 `annotation.annotate`、`reviewer` 對到 `annotation.review`；同時是兩種角色的人在前一格關、後一格開時各呼叫一次
- **THEN** 以 `annotator` 呼叫回 `403`，以 `reviewer` 呼叫成功

#### Scenario: 不在對照裡的角色

- **WHEN** 承上，任務 T 的專案負責人以作用角色 `project_leader` 呼叫
- **THEN** 回 `404`、`code` 為 `"NOT_FOUND"`，不讀權限矩陣

### Requirement: 授權要過資源條件

格通過之後，系統 SHALL 依序檢查操作宣告的每一個附加條件，任何一個不通過就拒絕，即使格為開。附加條件的種類有任務歸屬、任務狀態、指派、審核者身分、資料集可見性、答案隔離與作用角色；遇到看不到的資源回 `404 NOT_FOUND`，看得到但狀態不允許時回該條件自己定義的錯誤。

來源：規格 06-02 §授權判斷的順序 第 4、7 條、§一人多任務角色 第 3 條；security-agent-rules S3、S10；ADR-004 D6；issue #755 驗收條件第 3 列；clarification Q1、Q4。

#### Scenario: 授權要過資源條件

- **WHEN** 任務 T 的專案負責人（`task.detail.view` 的格為開）呼叫一個需要 `task.detail.view`、宣告了任務歸屬條件的操作，而那筆資料不屬於他能看到的範圍
- **THEN** 系統回覆 `404`、`code` 為 `"NOT_FOUND"`

#### Scenario: 每一種附加條件不通過時都拒絕

- **WHEN** 格為開的呼叫者，分別呼叫只宣告任務歸屬、任務狀態、指派、審核者身分、資料集可見性、作用角色其中一種條件、且該條件不通過的操作
- **THEN** 六次都被拒絕：看不到的資源回 `404`、`code` 為 `"NOT_FOUND"`；狀態不允許時回該條件定義的錯誤碼；沒有一次成功

#### Scenario: 附加條件全部通過才放行

- **WHEN** 格為開的呼叫者，呼叫一個宣告了兩個條件、兩個都通過的操作
- **THEN** 操作成功

### Requirement: 標準答案不經任何角色放行

宣告會讀標準答案的操作，系統 SHALL 對任何登入的人都不放行：通過成員身分與矩陣格兩段的人，一律在附加條件這一段得到 `404 NOT_FOUND`，與資源不存在同一個回應；在前面某一段就被擋下的人，得到那一段自己的拒絕。沒有任何系統角色、任務角色或矩陣設定能讓它放行，任何一種回應都 MUST NOT 含標準答案或透露那裡有答案。

來源：PRD §不是角色的讀取對象；AGENTS.md Hard Rule 6；security-agent-rules S5、S6；規格 06-02 §授權判斷的順序 第 4 條；clarification Q1；task-layer-authz clarification Q1。

#### Scenario: 標準答案不經任何角色放行

- **WHEN** 矩陣為初始狀態，四位在任務 T 都有生效成員身分的呼叫者——同時是任務 T 專案負責人的系統管理員、專案負責人、審核員與標記員——各呼叫一個宣告會讀任務 T 標準答案的任務 T 範圍操作：前三位的操作需要 `task.detail.view`，標記員的需要 `annotation.annotate`（`task.detail.view` 在標記員的 PRD 上限外）；四位再各呼叫一個需要同一個鍵、但沒有宣告讀標準答案的任務 T 範圍操作
- **THEN** 後者四次都成功，表示四人都通過了成員身分與矩陣格兩段；前者四次都回 `404`、`code` 為 `"NOT_FOUND"`，`message` 與呼叫一個不存在的資源時相同，這個 `404` 來自答案隔離
- **AND** 前者四個回應 body 的 `data` 都為 `null`，序列化後不含任何標準答案的值，也不含 `answer`、`groundTruth`、`isTestItem` 字樣與任務 T 的識別碼

#### Scenario: 格為關的標記員讀標準答案得到 403，回應不含答案

- **WHEN** 矩陣為初始狀態（標記員 × `task.detail.view` 為關），任務 T 只有標記員身分的人呼叫一個需要 `task.detail.view`、宣告會讀任務 T 標準答案的任務 T 範圍操作
- **THEN** 系統回覆 `403`、`code` 為 `"PERMISSION_DENIED"`，在矩陣格那一段就被擋下
- **AND** 回應 body 的 `data` 為 `null`，序列化後不含任何標準答案的值，也不含 `answer`、`groundTruth`、`isTestItem` 字樣

### Requirement: 授權拒絕的回應不外露內部資訊

`403 PERMISSION_DENIED` 的錯誤外層 SHALL 只帶固定的一句本地化 `message`，`data` 與 `errors` 為 `null`；`403` 與授權產生的 `404` 都 MUST NOT 帶權限鍵、角色、任務識別碼、矩陣版本或拒絕在哪一步，也 MUST NOT 設定或清除任何 cookie。

來源：`api-contract.md` §錯誤契約：PERMISSION_DENIED；api-agent-rules A7；security-agent-rules S10；`openspec/config.yaml` rules.api-contract。

#### Scenario: 權限不足的錯誤外層

- **WHEN** 平台成員以 `Accept-Language: zh-TW` 呼叫需要 `admin.user_management.view` 的操作
- **THEN** 系統回覆 `403`，body 的頂層欄位恰好是 `success`、`code`、`message`、`data`、`timestamp`、`traceId`、`errors` 七個；`success` 為 `false`、`code` 為 `"PERMISSION_DENIED"`、`message` 等於 `"你沒有執行這個操作的權限"`、`data` 為 `null`、`errors` 為 `null`
- **AND** body 序列化後不含 `admin.user_management.view` 與 `super_admin`，回應沒有 `Set-Cookie` 標頭

#### Scenario: 權限不足的英文訊息

- **WHEN** 同一個呼叫改帶 `Accept-Language: en`
- **THEN** `message` 為 `"You do not have permission to perform this action."`

#### Scenario: 每一種第 3 段拒絕都是同一個回應

- **WHEN** 平台成員分別呼叫需要認不得的鍵、待啟用的鍵、錯層的鍵（任務層鍵 `task.detail.view` 用在不屬於任何任務的操作）、格為關的鍵的操作
- **THEN** 四個回應的狀態、`code` 與 `message` 都相同

### Requirement: 回報某個帳號的系統角色在平台層格的開關

系統回報某個帳號的系統角色在某個平台層權限格是否開著時（呼叫者自己的 `canEdit` 與儀表板入口的兩個布林，以及換 Email 驗證連結所屬帳號的編輯格），SHALL 與授權判斷用同一套規則：格為開才回報開；格為關、那一列缺漏、矩陣版本不存在、鍵不在白名單或尚未啟用時一律回報關。回報本身 MUST NOT 讓請求被拒絕，也 MUST NOT 帶出其他格、角色或矩陣版本。讀矩陣失敗時 MUST NOT 回報為關，整個請求以伺服器錯誤失敗。

來源：規格 06-02 §授權判斷的順序 第 3、5 條、§適用格 第 6 條；規格 01-04 §權限設定收窄這一頁時 第 6、11 條；規格 02-01 §還沒有任務角色的人看到什麼 第 9 條；ADR-004 D6；security-agent-rules S3；本 change `system-design.md` §給使用者的介面說明。

#### Scenario: 用到的格缺列時回報為關而不拒絕

- **WHEN** 平台成員 × `task.create` 那一列被刪除後，沒有任務角色的平台成員送出 `GET /api/v1/dashboard-entry-access`
- **THEN** 系統回覆 `200`，`data` 恰好是 `{"canCreateTask": false, "canViewTaskList": true}`

#### Scenario: 編輯格缺列時個人資料回報不能編輯

- **WHEN** 平台成員 × `account.profile.edit` 那一列被刪除後，平台成員送出 `GET /api/v1/current-profile`，再以合法的 body 送出 `PATCH /api/v1/current-profile`
- **THEN** 讀取回覆 `200`，`data.canEdit` 為 `false`；儲存回覆 `403`，`code` 為 `"PERMISSION_DENIED"`

#### Scenario: 矩陣版本不存在時驗證連結當成那一格關掉

- **WHEN** 帳號有一筆沒過期的待驗證 Email 變更，矩陣版本的那一列被刪除後，有人點開那封驗證信的連結
- **THEN** `POST /api/v1/email-change-verifications` 回覆 `400 ACCOUNT_LINK_UNUSABLE`，帳號的 Email 沒有換掉，那筆待驗證的變更仍在

#### Scenario: 讀不到矩陣時請求失敗而不是回報為關

- **WHEN** 平台成員送出 `GET /api/v1/current-profile`，檢視格通過之後，讀編輯格的那一次矩陣讀取因資料庫錯誤失敗
- **THEN** 回應是 `5xx` 的錯誤外層，`data` 為 `null`；沒有回覆帶 `canEdit: false` 的 `200`

### Requirement: 判定套用 PRD 上限，上限外的任務層格一律當關

授權判斷任務層的格時，包括任務範圍操作的第 3 段與一批任務的回報，系統 SHALL 取矩陣存的值與 PRD §權限矩陣 上限的交集：上限外的格 MUST 一律當關，不論存的值；本 capability 其他 Requirement 所說的「格為開」都指這個交集。上限依規格 06-02 §固定格不能改 第 6 條逐格認定，任務層有 26 格在上限外（含審核員的 `dataset.stats.view`、`dataset.quality.view`、`dataset.ingestion.view`）；專案負責人 ×「以審核員身分審核」屬上限內。平台層同樣取交集：平台成員 × 五個系統管理類的鍵在上限外，本來就是固定關，結果不變。上限擋下的拒絕與格存成關時是同一個回應。

來源：PRD §權限矩陣 表下第 1 條；規格 06-02 §授權判斷的順序 第 3 條、§固定格不能改 第 6、7 條、§卡控機制、§已確認決議 Q40、Q41、06-02-S81；security-agent-rules S3；task-layer-authz clarification Q1、Q2；規格 06-02 Q43、06-02-S85；本 change clarification Q6、D1。

#### Scenario: 存檔被改壞時授權仍把上限外的格當關

- **WHEN** 任務 T 只有標記員身分的人，在矩陣為初始狀態時呼叫需要 `task.detail.view` 的任務 T 範圍操作；之後矩陣把標記員 × `task.detail.view` 存成開，他再呼叫同一個操作，以及一個需要 `task.detail.view`、宣告會讀任務 T 標準答案的任務 T 範圍操作
- **THEN** 三次都回 `403`、`code` 為 `"PERMISSION_DENIED"`，後兩次的狀態、`code` 與 `message` 都和第一次相同；讀標準答案的那一次不是答案隔離的 `404`
- **AND** 三個回應的 `data` 都為 `null`，序列化後不含任何標準答案的值，也不含 `answer`、`groundTruth`、`isTestItem` 字樣與任務 T 的識別碼
- **AND** 同一個人呼叫需要 `annotation.annotate` 的任務 T 範圍操作成功

#### Scenario: 聯集不因上限外的格而放行

- **WHEN** 矩陣把標記員 × `task.detail.edit` 存成開、審核員那一格維持關，任務 T 同時是審核員與標記員的人呼叫需要 `task.detail.edit` 的任務 T 範圍操作
- **THEN** 系統回覆 `403`、`code` 為 `"PERMISSION_DENIED"`

#### Scenario: 專案負責人的以審核員身分審核打開就生效

- **WHEN** 矩陣為初始狀態，任務 T 只有專案負責人身分的人呼叫需要 `annotation.review` 的任務 T 範圍操作；之後專案負責人 × `annotation.review` 的格在資料庫改為開，他再呼叫一次
- **THEN** 第一次回 `403`、`code` 為 `"PERMISSION_DENIED"`；第二次成功

#### Scenario: 審核員讀不到資料集分析的三個鍵，不論矩陣存的值

- **WHEN** 任務 T 只有審核員身分的人，分別呼叫需要 `dataset.stats.view`、`dataset.quality.view`、`dataset.ingestion.view` 的任務 T 範圍操作；接著矩陣把審核員的這三格存成開，他再各呼叫一次
- **THEN** 六次都回 `403`、`code` 為 `"PERMISSION_DENIED"`，後三次的狀態、`code` 與 `message` 都和前三次相同
- **AND** 六個回應的 `data` 都為 `null`，序列化後不含任何標準答案的值，也不含 `answer`、`groundTruth`、`isTestItem` 字樣與任務 T 的識別碼
- **AND** 只有專案負責人身分的人呼叫同三個操作成功

#### Scenario: 批次回報也把審核員的資料集三格當成否

- **WHEN** 回報某個在任務 T 只有審核員身分的帳號，在任務 T 是否通過 `dataset.stats.view`；矩陣把審核員的 `dataset.stats.view` 存成開
- **THEN** 任務 T 的結果是否，回報沒有被拒絕，也不帶出原因、角色、鍵或矩陣版本

### Requirement: 回報某個帳號在一批任務的任務層格開關

系統回報某個帳號在一批任務（至多 100 個）各自是否通過同一個任務層格時，SHALL 與任務範圍的授權用同一套規則與同一個有效成員認定，每個任務只回是或否：沒有生效成員身分、鍵認不得、待啟用或不是任務層、矩陣版本不存在、用到的格缺列，或取上限交集後全部為關，都為否；多角色取聯集，指定作用角色時只看那一個。回報 MUST NOT 讓請求被拒絕，也 MUST NOT 帶出原因、角色、鍵或矩陣版本；讀取次數不隨任務數增加。讀成員身分或矩陣失敗時 MUST NOT 回報為否。

來源：規格 03-01 §誰看得到哪些任務 第 5、6 條、§點任務進入任務詳情 第 3 條、§排序與分頁 第 2 條、§業務流程「進到任務列表」E1；規格 06-02 §授權判斷的順序 第 2、3、5 條、§一人多任務角色 第 1–7 條；security-agent-rules S3；task-layer-authz clarification D3、D4。

#### Scenario: 一頁任務各自回報看不看得了詳情

- **WHEN** 矩陣為初始狀態，某人是任務 A 的專案負責人、任務 B 的審核員、任務 C 的標記員，在任務 D 沒有成員資格；以 `task.detail.view` 回報他在 A、B、C、D 四個任務的開關
- **THEN** 結果恰好四項：A 為是、B 為是、C 為否、D 為否，每一項只有是或否，不帶原因、角色、鍵或矩陣版本

#### Scenario: 沒有生效成員身分的任務回報為否

- **WHEN** 以 `task.detail.view` 回報某人在下列任務的開關：任務 E 的專案負責人資格已停用、任務 F 的仍在邀請中、任務 G 的已移除、任務 H 的資格仍為啟用但任務 H 已封存；另以在任務 A 沒有任何成員資格的系統管理員回報任務 A
- **THEN** 每一項都為否，回報沒有失敗

#### Scenario: 任務層的格缺列或矩陣版本不存在時回報為否

- **WHEN** 專案負責人 × `task.detail.view` 那一列被刪除後，回報任務 A 的專案負責人在 A 的開關；之後矩陣版本那一列也被刪除，再回報任務 B 的審核員在 B 的開關
- **THEN** 兩次都為否

#### Scenario: 上限外的格被打開時回報為否

- **WHEN** 矩陣把標記員 × `task.detail.view` 存成開，以 `task.detail.view` 回報任務 C 只有標記員身分的人在 C 的開關
- **THEN** 結果為否

#### Scenario: 認不得、待啟用或錯層的鍵回報為否

- **WHEN** 任務 A 的專案負責人以待啟用的鍵 `task.delete`（矩陣中專案負責人那一格為開）、平台層的鍵 `task.list.view`、白名單外的鍵 `task.unknown.view` 各回報一次他在 A 的開關
- **THEN** 三次都為否，回報沒有失敗

#### Scenario: 回報時多角色取聯集，指定作用角色時只看那一個

- **WHEN** 某人在任務 B 同時是審核員與標記員，以 `task.detail.view` 回報他在 B 的開關三次：不指定作用角色、指定作用角色 `annotator`、指定他沒有的作用角色 `project_leader`
- **THEN** 依序為是、否、否

#### Scenario: 一頁任務只讀一次成員身分與一次矩陣

- **WHEN** 某人在 100 個任務都有生效的成員資格，以 `task.detail.view` 回報他在這 100 個任務的開關，再只回報其中 1 個
- **THEN** 兩次回報對資料庫發出的查詢次數相同，不隨任務數增加

#### Scenario: 一次超過 100 個任務時整個回報失敗

- **WHEN** 以 101 個任務回報同一個帳號在 `task.detail.view` 的開關
- **THEN** 回報本身失敗（屬呼叫端的程式錯誤），沒有得到任何一個任務的結果

#### Scenario: 讀不到成員身分或矩陣時請求失敗而不是回報為否

- **WHEN** 回報一批任務時，讀成員身分的那一次因資料庫錯誤失敗；另一次回報時，成員身分讀到了，讀矩陣的那一次因資料庫錯誤失敗
- **THEN** 兩次回報本身都失敗，錯誤原樣往上傳，沒有得到任何一個任務為否的結果；用在端點時整個請求以 `5xx` 的錯誤外層失敗

### Requirement: 看不到的資源先於無權限

操作宣告了「看不看得到」的條件時，權限那一格沒有通過，系統 SHALL 先確認呼叫者看得到那個資源，再回 `403`；看不到時 MUST 回和不存在相同的 `404`。沒有宣告的操作行為不變。

來源：security-agent-rules S3；規格 04-01 §路由上下文與回退 第 14 條；規格 07-03 §兩種畫面的分工 第 3 條。

#### Scenario: 權限關掉而且看不到

- **WHEN** 操作宣告任務要發布過才看得到，標記員那一格關掉；他分別對從沒發布過與發布過的任務呼叫
- **THEN** 前者是 `404`，後者是 `403`

#### Scenario: 權限開著但看不到

- **WHEN** 標記員那一格開著，對從沒發布過的任務呼叫
- **THEN** 是和前一個 Scenario 相同的 `404`
