# role-permission-matrix Specification

## Purpose

定義權限矩陣這份資料本身的規則：白名單上的 24 個權限鍵與它們的層級、啟用狀態與識別名稱，62 個適用格與錯層不存，固定格的永久值，每一格的初始值與矩陣版本，讓授權判斷與日後的角色設定頁讀到的是同一份、可回歸比對的矩陣。

## Requirements

### Requirement: 白名單恰好有 24 個權限鍵

權限鍵的白名單 SHALL 恰好有 24 個鍵：平台層 10 個、任務層 14 個，每一個有固定的識別名稱、層級與所屬段落；白名單外的鍵不是權限鍵。既有的 `admin.user_management.view`、`admin.user_management.manage`、`task.detail.edit`、`task.members.manage`、`task.delete` 沿用原名。

來源：規格 06-02 §權限鍵與它們對應的 PRD 格 第 1–11 條；`docs/specs/glossary.mdx` §權限矩陣；clarification P2。

#### Scenario: 白名單的鍵與層級

- **WHEN** 列出白名單的全部鍵與它們的層級
- **THEN** 平台層恰好是 `account.profile.view`、`account.profile.edit`、`dashboard.view`、`task.list.view`、`task.create`、`admin.user_management.view`、`admin.user_management.manage`、`admin.role_settings.view`、`admin.role_settings.manage`、`admin.platform_overview.view`
- **AND** 任務層恰好是 `task.detail.view`、`task.detail.edit`、`task.members.manage`、`task.lifecycle.manage`、`task.delete`、`annotation.annotate`、`annotation.review`、`annotation.exception.resolve`、`annotation.dispute.adjudicate`、`dataset.stats.view`、`dataset.quality.view`、`dataset.export`、`dataset.ingestion.view`、`dataset.ingestion.create`

#### Scenario: 五個鍵已登錄、待啟用

- **WHEN** 列出白名單中尚未啟用的鍵
- **THEN** 恰好是 `admin.platform_overview.view`、`task.lifecycle.manage`、`task.delete`、`annotation.exception.resolve`、`annotation.dispute.adjudicate`，其餘 19 個已啟用

### Requirement: 適用格 62 個，錯層的格不存在

矩陣 SHALL 只存適用格：10 個平台層鍵 × 平台成員、系統管理員兩個系統角色，加上 14 個任務層鍵 × 專案負責人、審核員、標記員三個任務角色，共 62 格；錯層的格 MUST NOT 有任何資料列。每一格的值只有開或關。待啟用的鍵也有它們全部的適用格。

本 capability 與 06-02 同名的 Scenario 只驗儲存與資料這一側；畫面上的呈現（徽章、清點、分段）屬角色設定頁（#729）。

來源：規格 06-02 §適用格，錯層的不存 第 1–7 條、§五個已登錄、待啟用的鍵 第 5 條；資料表字典 §`admin`「角色權限矩陣」。

#### Scenario: 適用格的總數

- **WHEN** 資料庫升到最新後清點矩陣的資料列
- **THEN** 恰好 62 列：平台層 20 列、任務層 42 列，每一列的值都是開或關

#### Scenario: 錯層的格不儲存

- **WHEN** 資料庫升到最新後查詢系統角色 × 任務層鍵，以及任務角色 × 平台層鍵的資料列
- **THEN** 兩者都沒有任何資料列

#### Scenario: 待啟用的鍵仍有適用列

- **WHEN** 資料庫升到最新後查詢五個待啟用鍵的資料列
- **THEN** `admin.platform_overview.view` 有 2 列，其餘四個任務層鍵各有 3 列，共 14 列，都算在 62 格內

### Requirement: 初始矩陣照預設矩陣逐格建立

資料庫升到最新後，矩陣 SHALL 逐格等於規格 06-02 §預設矩陣 的初始值，矩陣版本恰好一列、值為 2（升級過程中的資料修正讓全新資料庫的版本由 1 加到 2）。初始矩陣隨資料庫升級建立，部署者不需另外執行任何指令；這份初始值也是授權判斷的回歸測試基準。PRD §權限矩陣 上限外的 26 個任務層格初始值是關，這同時是它們的永久值。

來源：規格 06-02 §預設矩陣：每一格的初始值 第 1–8 條（第 2、5 條的「關（固定）」）、§五個已登錄、待啟用的鍵 第 6、7 條；issue #755；#753 D1；clarification Q2、P1；本 change clarification §交給後續產出；規格 06-02 §預設矩陣 第 2、7 條、Q43；本 change clarification Q6（審核員資料集三格初始為關，全新資料庫版本為 2）。

#### Scenario: 預設矩陣的平台層初始值

- **WHEN** 資料庫升到最新後讀平台層 10 個鍵對兩個系統角色的格
- **THEN** `account.profile.view`、`account.profile.edit`、`dashboard.view`、`task.list.view`、`task.create` 兩個角色都開
- **AND** `admin.user_management.view`、`admin.user_management.manage`、`admin.role_settings.view`、`admin.role_settings.manage`、`admin.platform_overview.view` 平台成員關、系統管理員開

#### Scenario: 預設矩陣的任務層初始值

- **WHEN** 資料庫升到最新後讀任務層 14 個鍵對三個任務角色的格（依序為專案負責人、審核員、標記員）
- **THEN** `task.detail.view` 為開、開、關；`task.detail.edit`、`task.members.manage`、`dataset.export`、`dataset.ingestion.create` 為開、關、關；`annotation.annotate` 為關、關、開；`annotation.review` 為關、開、關；`dataset.stats.view`、`dataset.quality.view`、`dataset.ingestion.view` 為開、關、關

#### Scenario: 待啟用任務層鍵的種子值

- **WHEN** 資料庫升到最新後讀 `task.lifecycle.manage`、`task.delete`、`annotation.exception.resolve`、`annotation.dispute.adjudicate` 的格
- **THEN** 四個鍵都是專案負責人開、審核員關、標記員關

#### Scenario: 升級後的矩陣與白名單的初始值逐格相同

- **WHEN** 資料庫升到最新後，把 62 列與白名單記載的 62 個適用格與初始值逐格比對
- **THEN** 兩邊的格集合相同、每一格的值相同，矩陣版本恰好一列

#### Scenario: 重建後的矩陣版本為 2

- **WHEN** 對 SQLite 與 PostgreSQL 測試資料庫各先降回帳號組遷移、再升到最新（兩種資料庫都從帳號組遷移重建，不沿用先前測試留下的矩陣）
- **THEN** 矩陣恰好 62 列且逐格等於白名單記載的初始值，矩陣版本恰好一列、值為 2（資料修正把審核員資料集三格由開改成關並把版本由 1 加到 2）

#### Scenario: 上限外的任務層格初始值就是永久值

- **WHEN** 對空的 SQLite 與 PostgreSQL 測試資料庫各升到最新，讀上限外的 26 個任務層格
- **THEN** 26 格都是關（含審核員的 `dataset.stats.view`、`dataset.quality.view`、`dataset.ingestion.view`），每一格都等於白名單記載的固定值

### Requirement: 矩陣版本只有一列

矩陣版本 SHALL 至多一列，版本值 MUST 為大於或等於 1 的整數；在兩種資料庫上寫入第二列版本或小於 1 的版本值都 MUST 被資料庫拒絕。

來源：資料表字典 §`admin`「矩陣版本號」；ADR-004 D6「矩陣版本列不存在一律拒絕」；規格 06-02 §儲存用樂觀鎖。

#### Scenario: 寫不進第二列版本

- **WHEN** 資料庫升到最新後，在兩種資料庫上直接再寫入一列矩陣版本
- **THEN** 兩種資料庫都拒絕這次寫入

#### Scenario: 版本值不能小於 1

- **WHEN** 在兩種資料庫上直接把矩陣版本更新為 0
- **THEN** 兩種資料庫都拒絕這次寫入，版本維持更新前的值

### Requirement: 升版時把已存成開的上限外任務層格改成關

資料庫升到第一次資料修正（上限外的 23 個任務層格，不含審核員資料集三格）的版本時，系統 SHALL 把上限外的 23 個任務層格中存成開的列改成關，其他格與其他種類的損壞不碰、缺列不補。至少改到一格時矩陣版本 SHALL 加一；一格都沒改到 MUST NOT 動版本。這次修正 MUST NOT 寫稽核事件；降版 MUST NOT 把改掉的值還原。SQLite 與 PostgreSQL 的結果相同。

來源：issue #1022 §需求目標 第 3 條、§從 #1019 移交 第 2 項；本 change clarification Q1；規格 06-02 §資料欄位「矩陣版本」（真的沒變更就不遞增）；#1019 design R4。

#### Scenario: 升版時把存成開的上限外格改成關

- **WHEN** 兩種資料庫都停在那一次資料修正的前一個版本，矩陣版本為 3，標記員 × `task.detail.view` 與審核員 × `dataset.export` 存成開，接著升到那一次資料修正的版本
- **THEN** 那兩格都變成關，其餘 60 格的值不變，矩陣版本為 4
- **AND** 稽核事件的筆數與升版前相同；系統管理員讀取矩陣得到 `200`，那兩格是 `allowed: false`、`fixed: true`

#### Scenario: 上限外的格都是關時升版不動版本

- **WHEN** 兩種資料庫都停在那一次資料修正的前一個版本，上限外的 23 格都是關，矩陣版本為 3，接著升到那一次資料修正的版本
- **THEN** 62 格的值與每一格的更新時間都不變，矩陣版本仍為 3

#### Scenario: 上限內的格不受升版修正影響

- **WHEN** 升版前專案負責人 × `annotation.review` 與標記員 × `task.detail.view` 都存成開，接著升到那一次資料修正的版本
- **THEN** 專案負責人 × `annotation.review` 仍為開，標記員 × `task.detail.view` 變成關

#### Scenario: 其他種類的損壞不由升版修正處理

- **WHEN** 升版前矩陣多了一列白名單外的權限鍵，標記員 × `task.detail.view` 也存成開，接著升到那一次資料修正的版本
- **THEN** 標記員 × `task.detail.view` 變成關，那一列白名單外的權限鍵仍在；系統管理員讀取矩陣仍得到 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`

#### Scenario: 降版不還原升版修正改掉的值

- **WHEN** 資料修正把標記員 × `task.detail.view` 由開改成關、版本由 3 變 4 之後，降回前一個版本
- **THEN** 降版在兩種資料庫上都成功；那一格仍為關，矩陣版本仍為 4

### Requirement: 固定格只有一個永久值且不能被改成別的值

固定格 SHALL 只有一個永久值，分兩類：

- **平台層 12 格**：系統管理員 × 五個系統管理類鍵永遠為開、平台成員 × 五個系統管理類鍵永遠為關、兩種系統角色 × `dashboard.view` 永遠為開。任何寫入把它們改成別的值時，SQLite 與 PostgreSQL MUST 都在資料庫層拒絕，繞過應用直接寫入也一樣。
- **任務層 26 格**：PRD §權限矩陣 上限外的任務層格永遠為關，逐格依規格 06-02 §固定格不能改 第 6 條；專案負責人 × `annotation.review` 在上限內，不是固定格。它們由儲存規則拒絕，資料庫層不擋；直接改資料庫寫成開時，讀回整份不可信。

來源：規格 06-02 §固定格不能改 第 1–7 條、§已確認決議 Q6、Q13、Q40、Q41；PRD §權限矩陣「06 系統管理」兩列、表下第 1 條；clarification P3；本 change clarification P2；規格 06-02 §固定格不能改 第 6 條、Q43；06-02-S85。

#### Scenario: 平台成員的系統管理類格寫不成開

- **WHEN** 在兩種資料庫上直接把平台成員 × `admin.role_settings.manage` 的格更新為開
- **THEN** 兩種資料庫都拒絕這次寫入，該格仍為關

#### Scenario: 系統管理員的系統管理類格寫不成關

- **WHEN** 在兩種資料庫上直接把系統管理員 × `admin.user_management.manage` 的格更新為關
- **THEN** 兩種資料庫都拒絕這次寫入，該格仍為開

#### Scenario: 檢視儀表板的格寫不成關

- **WHEN** 在兩種資料庫上直接把平台成員 × `dashboard.view` 的格更新為關
- **THEN** 兩種資料庫都拒絕這次寫入，該格仍為開

#### Scenario: 非固定格可以改

- **WHEN** 在兩種資料庫上直接把平台成員 × `task.create` 的格更新為關
- **THEN** 寫入成功

#### Scenario: 白名單把上限外的 26 個任務層格記為固定關

- **WHEN** 列出白名單記載為固定格的任務層格與它們的固定值
- **THEN** 恰好是 26 格（已啟用的鍵 18 格、待啟用的鍵 8 格），每一格的固定值都是關：`task.detail.view` 的標記員；`task.detail.edit`、`task.members.manage`、`task.lifecycle.manage`、`task.delete`、`annotation.exception.resolve`、`annotation.dispute.adjudicate`、`dataset.export`、`dataset.ingestion.create` 的審核員與標記員；`annotation.annotate` 的專案負責人與審核員；`annotation.review` 的標記員；`dataset.stats.view`、`dataset.quality.view`、`dataset.ingestion.view` 的審核員與標記員
- **AND** 這 26 格恰好是 PRD 上限外的任務層格；專案負責人 × `annotation.review` 不在其中

#### Scenario: 任務層的固定格由儲存規則擋，資料庫層不擋

- **WHEN** 在兩種資料庫上直接把標記員 × `task.detail.view` 的格更新為開
- **THEN** 兩種資料庫都接受這次寫入
- **AND** 之後系統管理員讀取矩陣得到 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`，授權判斷仍把那一格當成關

### Requirement: 升版時把已存成開的審核員資料集三格改成關

資料庫升到審核員資料集三格資料修正的版本時，系統 SHALL 把審核員 × `dataset.stats.view`、`dataset.quality.view`、`dataset.ingestion.view` 三格中存成開的列改成關，其他格與其他種類的損壞不碰、缺列不補；專案負責人的同三格 MUST NOT 被改。至少改到一格時矩陣版本 SHALL 加一，一格都沒改到 MUST NOT 動版本。這次修正 MUST NOT 寫稽核事件，降版 MUST NOT 把改掉的值還原；SQLite 與 PostgreSQL 的結果相同。

來源：規格 06-02 §固定格不能改 第 6 條、§授權判斷的順序 第 3 條、06-02-S80、Q43；PRD §權限矩陣「05 資料集分析」「05 資料匯入與版本」審核員為 `—`；本 change clarification Q6。

#### Scenario: 升版時把審核員存成開的資料集三格改成關

- **WHEN** 兩種資料庫都停在這次資料修正的前一個版本，矩陣版本為 3，審核員的三格都存成開，接著升到這次資料修正的版本
- **THEN** 審核員的三格都變成關，其餘 59 格的值不變，矩陣版本為 4
- **AND** 稽核事件的筆數與升版前相同；系統管理員讀取矩陣得到 `200`，三格都是 `allowed: false`、`fixed: true`

#### Scenario: 審核員的三格都是關時升版不動版本

- **WHEN** 兩種資料庫都停在這次資料修正的前一個版本，審核員的三格都是關，矩陣版本為 3，接著升到這次資料修正的版本
- **THEN** 62 格的值與每一格的更新時間都不變，矩陣版本仍為 3

#### Scenario: 專案負責人的資料集三格不受升版修正影響

- **WHEN** 升版前專案負責人的 `dataset.stats.view`、`dataset.quality.view`、`dataset.ingestion.view` 與審核員的同三格都存成開，接著升到這次資料修正的版本
- **THEN** 專案負責人的三格仍為開，審核員的三格變成關

#### Scenario: 其他種類的損壞不由這次修正處理

- **WHEN** 升版前矩陣多了一列白名單外的權限鍵，審核員的 `dataset.stats.view` 也存成開，接著升到這次資料修正的版本
- **THEN** 審核員的 `dataset.stats.view` 變成關，那一列白名單外的權限鍵仍在；系統管理員讀取矩陣仍得到 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`

#### Scenario: 降版不還原審核員資料集三格

- **WHEN** 這次資料修正把審核員的 `dataset.stats.view` 由開改成關、版本由 3 變 4 之後，降回前一個版本
- **THEN** 降版在兩種資料庫上都成功；那一格仍為關，矩陣版本仍為 4

#### Scenario: 全新資料庫升到最新時審核員的資料集三格為關

- **WHEN** 對 SQLite 與 PostgreSQL 測試資料庫各先降回帳號組遷移、再升到最新
- **THEN** 審核員的三格都是關，矩陣版本恰好一列、值為 2
