# Proposal

## Why

任務列表（#730）與新增任務（#762）都已經把人帶往 `/task-management/task-detail?task_id=<任務編號>`，但這個網址還沒有註冊，現在經 `/` 落到儀表板；專案負責人沒有地方看任務現況與下一步，審核員也沒有唯讀的入口（規格 03-03 §業務流程「進入任務詳情」「審核員看到的任務詳情」；PRD §跨模組流程「任務從建立到匯出」交接 3）。本 change 是 issue #763：由 #753 依 Size gate 從 #732 拆出的第一張子卡，先做任務詳情的入口、共用標頭、六個分頁的外殼與概覽，讓後續五個分頁（#764、#766、#770、#771）與推進操作（#768）有地方掛上去，並結清 #720、#721、#725、#729、#730、#762、#852、#1019 移交到真實任務詳情頁才驗得到的 Scenario。

## What Changes

- **新增端點 `getTask`**（`GET /api/v1/tasks/{taskId}`，tag `task`）：一次回應任務的 `id`、`name`、`status`、`annotationStage` 與呼叫者自己的 `viewer`（`roles`、`canEditSettings`、`canManageMembers`、`canManageLifecycle`）。掛 `task.detail.view`；在該任務沒有生效角色的人（含沒有任務角色的系統管理員）、任務不存在或已封存、`taskId` 不是 UUID，一律 `404 NOT_FOUND`；有角色但那一格不通過（只有標記員角色、或格被關掉）回 `403 PERMISSION_DENIED`（api-contract §getTask；規格 03-03 §誰進得來 第 1–6 條、Q55）。不改資料表、不改 `app/core/`、沒有 migration（system-design §資料模型異動、§共用元件）。不是破壞性變更。
- **新增前端頁面任務詳情**：共用標頭（任務名稱、麵包屑、階段文字）、六個分頁的外殼（成員管理跟著任務角色顯示，按鈕跟著權限格在原位停用，clarification Q8）、概覽六塊、網址與畫面狀態同步、整頁與分頁的載入中與載入失敗、找不到與無權限兩種整頁畫面、375／768／1440 三種寬度；瀏覽器標題固定「Label Suite — 任務詳情」／`Label Suite — Task Detail`（clarification P2）。
- **概覽只呈現有資料來源的部分**：回合、試標輪、IAA、已用試標、正式標記池與資料集總筆數都還沒有產生者，`getTask` 不帶這些欄位，畫面如實顯示 `—`、不畫回合列；最新 IAA 沒有值時顯示 `—`、不退回前一回合的值（clarification Q4、Q10）。專案負責人的推進按鈕在 #768 啟用 `task.lifecycle.manage` 前留在原位停用，說明「推進操作尚未開放」，條件清單位置寫「這個動作需要的條件尚未開放。」（clarification Q5）。
- **五個未落地分頁的內容區**只放一句「這個分頁尚未開放，其他分頁可以照常使用。」，不放假資料、不冒充空狀態或載入失敗，由各子卡落地時移除（clarification Q3）。
- **進不來的兩種結果**：直接打開（含重新整理與第一次進入）而 `403` 時不保留任務詳情頁籤，依 07-02 去重規則切到或開啟任務列表頁籤並顯示一次「無權限檢視任務詳情」；這個工作頁籤自本次頁面載入以來曾成功顯示過這個任務才算「已經開著」，這時留在本頁顯示無權限面板（clarification Q6、Q7）。找不到與無權限時標頭標題「任務詳情」、不顯示分頁與階段、麵包屑只留「任務管理」（clarification Q12）。
- **新共用原語** `frontend/src/components/ui/breadcrumb.tsx`（同步 `design/system/components/breadcrumb.md`、`screen-inventory.md`、`MASTER.md` 與元件展示頁）；`content-tabs` 擴充可選的方向鍵巡覽與選中分頁捲進畫面（ui-design §元件樹）。
- **工作頁籤**：任務名稱改成單一名稱，拿掉「退回另一種語言的名稱」與保存「中、英各一」的格式（#730 移交，規格 07-02 §頁籤的標題 註）；頁面宣告擴充成任務編號可取自查詢參數 `task_id`、小標籤規則的參數值可帶回合數（`ap_stage=r<n>` →「試標 R`n`」）（clarification §跨功能影響）。
- **新語言檔** `taskDetail`，啟動時載入。
- **移交進來的驗收與工作**：07-01-S11；07-03-S09 與 #721 的真實頁面 e2e；#725 的工作頁籤真實路由 e2e（開啟、去重、切回還原、失權顯示）；07-02-S23、S24、S25；06-02-S42、S44、S81；03-01-S50、S51、S53、S64、S67；03-02-S203 與「24 小時內重送拿回已封存任務時顯示找不到」；06-02-S64 補帶 ID 的測試；07-02-S64 只驗任務詳情的三種小標籤、不帶 ID，ledger 維持記在 #777（clarification Q13）。
- **常駐文件**：`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx` 已在規劃階段先改，實作後由寫那段程式的角色依程式校正；沒有新的錯誤碼。

## Capabilities

### New Capabilities

- `task-detail`：任務詳情頁的入口與外殼——`getTask` 的授權、回應欄位與錯誤；誰進得來（找不到、帶回任務列表、本頁無權限面板三種結果）；共用標頭；六個分頁的順序、可見性與鍵盤操作；網址與畫面狀態同步；整頁與分頁的載入中、載入失敗；三種寬度；任務詳情這種工作頁籤，以及從任務列表、新增任務與側欄到達這一頁的那一端。
- `task-overview`：任務詳情的概覽分頁——四節點狀態指示、判定框、四張數字卡、樣本池分配、「下一步」卡片（狀態句、按鈕名稱與位置、審核員唯讀、條件清單只給專案負責人）、試標回合歷程，以及資料還沒有來源時的「沒有值」呈現。#768 以修改這個 capability 接上回合資料與推進。

### Modified Capabilities

- `workspace-tabs`：「對象名稱查不到時退回且太長時截斷」與「英文介面的小標籤與頁面名稱」改成任務只有一個名稱、不退回另一種語言；「頁籤保存的內容不含作答或答案」的保存欄位改成單一任務名稱；「頁面種類由各頁宣告」補上任務編號可取自查詢參數、小標籤規則的參數值可帶回合數（`r<n>`）。
- `frontend-routing`：「每頁設定瀏覽器標題」加上任務詳情；「正式建置含登入相關頁面且不含開發頁與測試替身」的清單加上任務詳情。
- `frontend-i18n`：「介面文字只取自語言檔」加上啟動時載入的 `taskDetail`。
- `component-gallery`：「展示頁列出每個宣告的項目」加上 Breadcrumb 區塊與 Content Tabs 的方向鍵樣本。

不修改（行為不變，只在本次以真實頁面驗收或沿用）：`permission-authorization`（06-02-S42、S44、S81 在 `getTask` 上驗）、`denied-and-not-found-screens`（字面與去處由本頁傳入）、`task-list`、`task-creation`（到達端寫在 `task-detail`）、`app-shell-sidebar`（07-01-S11）、`page-url-params`、`role-permission-matrix`、`frontend-api-client`（查詢預設已不在回焦與恢復連線時重讀）、`user-management`（06-02-S64 只補測試，對應既有「Seeder 管理員不能被停用、降級或移除保護」）。

## Impact

- **後端**：`backend/app/modules/task/` 的 `router.py`（`get_task`）、`service/detail.py`、`repository/listing.py`（`find_detail`）、`schemas/detail.py`、`statuses.py`（`as_task_status`）、`service/listing.py`（只換呼叫）；`app/main.py` 的 `task` tag 說明。`backend/openapi.json` 新增 `getTask`。
- **前端**：`pages/task-management-task-detail/`、`features/task-management/task-detail/`（含 `overview/`）、`components/ui/breadcrumb.tsx`、`components/ui/content-tabs.tsx`、`features/app-shell/workspace-tabs/` 的宣告、標題與保存格式、`app/router.tsx`、Orval 產物、`taskDetail` 語言檔、元件展示頁。
- **E2E**：`e2e/task-management/` 新增任務詳情旅程；`e2e/shared/task_db.py` 加改成員身分的指令。
- **權限與答案隔離**：不超出 PRD §權限矩陣「03 任務詳情」（專案負責人 `R/E`、審核員 `R`、標記員 `—`）；回應沒有任何答案或答案衍生資料，`task` 模組沒有答案欄位（Hard Rule 6）；狀態、階段與分頁順序是規格定的固定集合，不依任務類型或輸出類型分支（Hard Rule 5）。
- **相依**：沿用 `task-layer-authz`（#1019）的任務層授權、`denied-and-not-found-screens`（#721）、`workspace-tabs`（#725、#852）、`page-url-params`（#1090）；被後續 #764、#766、#768、#770、#771、#737 依賴。

### 驗收範圍

- 規格 03-03 §驗收標準 S01–S28、S48–S73、S240–S241、S331–S335，共 61 條（≤ 75，clarification Q1）。
- 移交進來的 Scenario（見 What Changes）。

### 部分驗收與移交

依 clarification §移出本次的驗收標準，下列 Scenario 本單只驗外殼、網址規則或「沒有值」的呈現，其餘的 Then 在 `scenario-ledger.json` 記 `partial`，交給接手的子卡：

| 接手                                 | 交出去的部分                                                                                                           |
| :----------------------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| #764                                 | S53 設定分頁唯讀、沒有「編輯」                                                                                         |
| #766                                 | S55 成員管理的頁碼；S71 超出總頁數的頁碼退回第一頁                                                                     |
| #768                                 | S12、S66 的回合後綴；S15、S18、S20、S21、S24、S58–S62、S68、S240、S241、S331 中依賴回合資料、條件判斷或按鈕動作的 Then |
| #770                                 | S72 分頁內容的網址；S335 在標記進度選階段                                                                              |
| #771                                 | S69、S73、S333 的工時篩選與日期                                                                                        |
| #737                                 | S18、S56 的資料集總筆數                                                                                                |
| 各分頁子卡（#764、#766、#770、#771） | S25–S28、S48–S52 需要分頁內容的部分                                                                                    |

### 引用的需求來源

- `docs/specs/00-prd.mdx` §權限矩陣「依任務角色」03 任務詳情列與註記、§跨模組流程「任務從建立到匯出」交接 3、§共用狀態機、§模組依賴 第 3、5、6 列
- 規格 03-03 §使用角色、§業務流程「進入任務詳情」「審核員看到的任務詳情」、§規格 › 進入任務詳情（共用任務標頭 1–8、六個分頁 1–5、誰進得來 1–6）、§概覽 1–35、§網址與畫面狀態同步 1–10、§載入中、空的與載入失敗 1–5、§不同螢幕寬度的呈現 1–3、§資料欄位、§卡控機制 第 1–8、12 列、§邊界情況、§已確認決議 Q2、Q5–Q10、Q12–Q15、Q29、Q32、Q55–Q62 與 S69 改寫的決議
- 規格 03-01 §點任務進入任務詳情 第 3 條、§誰看得到哪些任務 第 7 條；規格 03-02 Scenario 03-02-S203
- 規格 07-01 §目前位置 第 2 條；規格 07-02 §頁籤的標題、§開啟頁籤與去重、§切換頁籤與狀態還原、§權限或資料失效；規格 07-03 §兩種畫面的分工、§找不到的畫面、§無權限的畫面、§返回操作的去處
- 規格 06-02 §權限鍵與它們對應的 PRD 格；Scenario 06-02-S42、S44、S64、S81
- issue #763 Ready gate 對照紀錄（維護者 2026-12-16，題 1–4、預設 1–7、落差表）與「缺的畫面已核准」（整頁載入失敗、載入中、網址沒有指定任務）
- `clarification.md` Q1–Q16、P1–P4（維護者 2026-12-16 概括授權主 session 依建議決定）
