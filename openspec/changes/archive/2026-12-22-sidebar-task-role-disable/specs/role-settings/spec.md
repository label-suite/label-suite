# Spec Delta

## MODIFIED Requirements

### Requirement: 讀取矩陣回傳整份已儲存的矩陣

系統管理員讀 `GET /api/v1/role-matrix` SHALL 得 `200`，`data` 恰含 `version`、`roles`（5 個，依 `user`、`super_admin`、`project_leader`、`reviewer`、`annotator`）、`keys`（24 個鍵，各帶 `layer`、`section`、`enabled`）與 `cells`（62 個適用格，各帶 `allowed`、`fixed`）；錯層格 MUST NOT 在 `cells` 裡。`keys`、`cells` 依顯示順序（六段、登錄順序、角色欄）。固定格（平台層 12 格、任務層上限外 26 格（含審核員的資料集三格））`fixed` 為 `true`，其餘 `false`。

來源：06-02 §權限鍵、§適用格 第 1、3、6 條、§五個已登錄待啟用的鍵 第 5 條、§資料欄位、§固定格不能改 第 6、7 條；06-02-S11、S30、06-02-S40「待啟用的鍵仍有適用列」；api-contract §getRoleMatrix；本 change clarification Q2；06-02 §固定格不能改 第 6 條、Q43。

#### Scenario: 適用格的總數

- **WHEN** 系統管理員讀取矩陣
- **THEN** `cells` 恰有 62 筆：平台層的 10 個鍵各有 `user`、`super_admin` 兩格，任務層的 14 個鍵各有 `project_leader`、`reviewer`、`annotator` 三格
- **AND** 沒有任何一筆是平台層鍵配任務角色或任務層鍵配系統角色

#### Scenario: 待啟用的鍵仍有適用列

- **WHEN** 系統管理員讀取矩陣，並在角色設定頁按「編輯」
- **THEN** `task.lifecycle.manage`、`task.delete`、`annotation.exception.resolve`、`annotation.dispute.adjudicate` 各有三格、`admin.platform_overview.view` 有兩格，都算在 62 格內，這五個鍵的 `enabled` 為 `false`
- **AND** 畫面上這五列沒有任何待啟用的標示
- **AND** 四個任務層待啟用鍵的審核員與標記員共 8 格是 `fixed: true`，在編輯模式下停用並帶鎖頭；同四個鍵的專案負責人 4 格是 `fixed: false`，在編輯模式下可以勾選

#### Scenario: 儲存後重整仍是最新設定

- **WHEN** 系統管理員把專案負責人的「以審核員身分審核」改成開並儲存成功，接著重新整理頁面
- **THEN** 矩陣顯示專案負責人的「以審核員身分審核」為開，版本為儲存後的值；24 列與 62 格都完整載入

#### Scenario: 固定格的總數

- **WHEN** 系統管理員讀取矩陣，清點 `fixed` 為 `true` 的格
- **THEN** 恰有 38 格：平台層 12 格、任務層 26 格（含審核員的 `dataset.stats.view`、`dataset.quality.view`、`dataset.ingestion.view`），其餘 24 格 `fixed` 為 `false`

## REMOVED Requirements

### Requirement: 固定格有鎖頭且改不動

**Reason**: 任務角色欄的固定格由 23 格增為 26 格（審核員的資料集三格），總數由 35 格增為 38 格，原 Scenario「任務角色欄恰有 23 個固定格」的名稱與數字不再正確，Scenario 名稱不能在 MODIFIED 中更名，所以整條換成同內容、數字更新的新 Requirement。

**Migration**: 由「固定格有鎖頭且改不動，共 38 格」取代，其餘 Scenario 不變。

## ADDED Requirements

### Requirement: 固定格有鎖頭且改不動，共 38 格

固定格 SHALL 在兩種模式下都停用並帶鎖頭，共 38 格：系統管理員 × 五個系統管理類鍵、平台成員 × 五個系統管理類鍵、兩種系統角色 × 「檢視儀表板」，以及任務角色欄裡 PRD 上限外的 26 格（06-02 §固定格不能改 第 6 條，含審核員的「檢視資料集統計」「檢視資料品質頁」「看資料匯入與版本」）。鎖頭的滑鼠提示與可存取名稱依該格的固定值而定，字面見 Scenario。專案負責人 × 「以審核員身分審核」不是固定格。繞過畫面送出改了固定格的儲存 MUST 被拒絕。

來源：06-02 §固定格不能改 第 1、2、4、6、7 條、§卡控機制 第 5–7 列與 #1019 標示的列、§已確認決議 Q21、Q40、Q41、Q43；06-02-S26、S27、S28、06-02-S78「上限外的任務層格固定關閉」、06-02-S82「專案負責人的以審核員身分審核打得開」、06-02-S83「專案負責人的以審核員身分審核存得下」、06-02-S85「審核員的資料集三格固定關閉」。

#### Scenario: 矩陣不能繞過系統角色硬邊界

- **WHEN** 系統管理員在編輯模式嘗試把平台成員的「進入使用者管理頁」改成開
- **THEN** 那一格停用且有鎖頭，滑鼠提示與可存取名稱都是 `固定關閉，不能修改`，英文介面下兩者都是 `Always off, can't be changed`；矩陣區塊說明含 `鎖頭圖示表示這一格固定開啟或固定關閉，不能修改。`
- **AND** 直接送出把該格設為開的 `PUT /api/v1/role-matrix` 回 `400 ADMIN_ROLE_MATRIX_INVALID`，之後平台成員開啟 `/admin/user-management` 仍被導回儀表板

#### Scenario: 系統管理員的管理權限關不掉

- **WHEN** 系統管理員在編輯模式嘗試把系統管理員的「編輯並儲存角色權限矩陣」改成關
- **THEN** 那一格停用且有鎖頭，滑鼠提示與可存取名稱都是 `固定開啟，不能修改`，英文介面下兩者都是 `Always on, can't be changed`
- **AND** 直接送出把該格設為關的 `PUT /api/v1/role-matrix` 回 `400 ADMIN_ROLE_MATRIX_INVALID`，該格仍為開

#### Scenario: 儀表板格固定開啟

- **WHEN** 系統管理員在編輯模式查看兩種系統角色的「檢視儀表板」
- **THEN** 兩格都停用且有鎖頭，滑鼠提示與可存取名稱都是 `固定開啟，不能修改`，英文介面下兩者都是 `Always on, can't be changed`

#### Scenario: 上限外的任務層格固定關閉

- **WHEN** 系統管理員在編輯模式，分別在寬度 1470px 的表格與寬度 390px 的分段呈現，嘗試打開三種格：標記員的「檢視任務詳情」、審核員的「刪除草稿任務」（待啟用的鍵）、審核員的「處置最終例外」（待啟用的鍵，審核員在 PRD 同一列有 `R/E`）
- **THEN** 三種格都一樣：停用、有鎖頭，滑鼠提示與可存取名稱都是 `固定關閉，不能修改`，英文介面下兩者都是 `Always off, can't be changed`；改不動，仍是關，頁首沒有出現 `有未儲存的變更`
- **AND** 閱覽模式下這三格同樣帶鎖頭；`GET /api/v1/role-matrix` 的回應裡這三格都是 `allowed: false`、`fixed: true`

#### Scenario: 任務角色欄恰有 26 個固定格

- **WHEN** 系統管理員讀取矩陣，清點任務角色欄 `fixed` 為 `true` 的格
- **THEN** 恰有 26 格，與 06-02 §固定格不能改 第 6 條的逐格表相同（已啟用的鍵 18 格、待啟用的鍵 8 格），每一格的 `allowed` 都是 `false`；寬度 1470px 的編輯模式下這 26 格都停用並帶鎖頭

#### Scenario: 專案負責人的以審核員身分審核打得開

- **WHEN** 系統管理員在編輯模式，專案負責人的「以審核員身分審核」是關，他打開那一格
- **THEN** 那一格沒有鎖頭，切成開；頁首出現 `有未儲存的變更` 橫幅
- **AND** `GET /api/v1/role-matrix` 的回應裡那一格是 `fixed: false`

#### Scenario: 專案負責人的以審核員身分審核存得下

- **WHEN** 系統管理員在編輯模式已把專案負責人的「以審核員身分審核」打開，按 `儲存`
- **THEN** `PUT /api/v1/role-matrix` 回 `200`、`data.changed` 為 `true`；畫面顯示 `角色權限設定已儲存`，那一格存成開，回應裡是 `allowed: true`、`fixed: false`

### Requirement: 審核員的資料集三格固定關閉

審核員欄的「檢視資料集統計」（`dataset.stats.view`）、「檢視資料品質頁」（`dataset.quality.view`）、「看資料匯入與版本」（`dataset.ingestion.view`）三格 SHALL 是固定關閉格，帶鎖頭、改不動，回應為 `fixed: true`、`allowed: false`；專案負責人的同三格不是固定格。送成開的儲存 MUST 回 `400 ADMIN_ROLE_MATRIX_INVALID`（`fixed_cell`）；已儲存的矩陣存成開時 MUST 整份拒絕載入。

來源：規格 06-02 §固定格不能改 第 2、6 條、§權限鍵與它們對應的 PRD 格 第 8 條、Q43；06-02-S79、S80、S85；PRD §權限矩陣「05 資料集分析」「05 資料匯入與版本」審核員為 `—`；本 change clarification Q6。

#### Scenario: 審核員的資料集三格固定關閉

- **WHEN** 系統管理員在編輯模式，分別在寬度 1470px 的表格與寬度 390px 的分段呈現，嘗試打開審核員的「檢視資料集統計」、「檢視資料品質頁」或「看資料匯入與版本」
- **THEN** 三格都有鎖頭，滑鼠提示與可存取名稱都是 `固定關閉，不能修改`，英文介面下兩者都是 `Always off, can't be changed`；改不動，仍是關，頁首沒有出現 `有未儲存的變更`
- **AND** 閱覽模式下這三格同樣帶鎖頭；`GET /api/v1/role-matrix` 的回應裡這三格都是 `allowed: false`、`fixed: true`，專案負責人的同三格是 `allowed: true`、`fixed: false`

#### Scenario: 審核員的資料集格送成開被拒絕

- **WHEN** 繞過畫面直接送出 `PUT /api/v1/role-matrix`，內容把審核員的 `dataset.ingestion.view` 設成開
- **THEN** 回 `400 ADMIN_ROLE_MATRIX_INVALID`，`errors` 含 `code` 為 `fixed_cell` 的一筆 `cells.reviewer.dataset.ingestion.view`，不是 `409 ADMIN_ROLE_MATRIX_CONFLICT`；什麼都沒寫，已儲存的那一格仍為關、版本不變

#### Scenario: 存檔裡審核員的資料集格被打開也整份拒絕載入

- **WHEN** 已儲存的矩陣把審核員的 `dataset.stats.view` 存成開，系統管理員進入角色設定頁
- **THEN** 整份拒絕載入：頁首顯示錯誤橫幅，標題 `已儲存的權限設定有問題，整份無法顯示`，附一個 `重試` 按鈕；矩陣一格都不顯示，「編輯」停用
- **AND** `GET /api/v1/role-matrix` 回 `409`、`code` 為 `ADMIN_ROLE_MATRIX_STORED_INVALID`、`data` 為 `null`；資料庫中那一格仍為開、版本與其他列都和開頁前相同，稽核事件筆數不變

#### Scenario: 升級後審核員的資料集三格不會讓矩陣載入失敗

- **WHEN** 資料庫升到最新（升級前審核員的三格存成開），系統管理員進入角色設定頁
- **THEN** 矩陣正常載入，審核員的三格是關並帶鎖頭，沒有 `已儲存的權限設定有問題，整份無法顯示` 橫幅
