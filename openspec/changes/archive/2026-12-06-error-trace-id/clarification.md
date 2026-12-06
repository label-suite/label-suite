# Clarification

## 檢查範圍

關卡模式：system-analysis、system-design、ui-design、api-contract、proposal。specs、design、tasks 尚未產生，相關檢查項標「後續產物」。對照基準：規格 07-01（PR #947 分支 `docs/error-trace-id-spec` 的 Q25、Q26 與 07-01-S74～S82）、規格 01-01～01-05、06-01、02-01、`docs/specs/00-prd.mdx` §權限矩陣、api-agent-rules A7／A8、frontend-agent-rules F1／F3／F5、`AGENTS.md` Hard Rules。

## 檢查結論

| 面向             | 結論                                                                                                                                       | 問題數 |
| :--------------- | :----------------------------------------------------------------------------------------------------------------------------------------- | :----- |
| 規格完整性       | 通過（S78～S82 的引用缺漏列為 P1，交給 specs）；specs、tasks 的覆蓋為後續產物                                                              | 1      |
| API Contract     | 通過：本次無 API 變更；`traceId` 與 `X-Correlation-ID` 兩個既有欄位已釘住，sd 已對過後端程式                                               | 0      |
| 邏輯一致性       | 通過：sa 待決 1～6 已由 D1～D3、T1～T3 收斂；ui-design 與 system-design 兩處分歧已統一（元件位置、提示插槽）                               | 0      |
| 可行性           | 通過：不新增套件；不碰 `architecture.mdx` §待決；Orval、單一 HTTP 邊界沿用既有做法                                                         | 0      |
| 邊界情況         | 通過：沒有追蹤碼、剪貼簿不允許、跨畫面帶值的格式驗證、同畫面兩個請求失敗都有結論                                                           | 0      |
| 跨功能影響       | 通過：`app-shell-sidebar`、`dashboard`、`component-gallery` 三個 capability 有 delta；擁有 23 處畫面的 11 個 capability 已核對沒有衝突條文 | 0      |
| 可測試性         | 通過：每條 07-01 Scenario 可由 Vitest 元件與整合測試覆蓋，E2E 由驗收補；剪貼簿與約 2 秒以 stub 與假時鐘驗證；逐條對應為後續產物            | 0      |
| 規格範圍         | 通過：不改 PRD 與 `design/prototype/`；儀表板只改註解與 Scenario（D3）；元件展示頁一節是共用元件的既有慣例，留在範圍內                     | 0      |
| 任務設定驅動     | 通過：錯誤顯示與任務類型無關，沒有任務類型分支                                                                                             | 0      |
| 測試集答案不外露 | 通過：追蹤碼是請求編號，不含任何答案或測試集標記；本次沒有標記員可到達的新資料                                                             | 0      |

## 決議（Q）

無。需要維護者決定的題目已在規劃前段問完並記在 proposal：

- D1：追蹤碼不算系統內部資訊（維護者 2026-12-06，回寫規格 07-01 Q25，PR #947）
- D2：核可的寫法寫進規格 07-01 一處（維護者 2026-12-06，規格 07-01 Q26，PR #947）
- D3：儀表板的「不顯示追蹤碼」Scenario 與註解改為「接上資料來源後套用共用寫法」，這次不顯示（維護者 2026-12-06）
- T1～T3 與 ui-design 待決 1～3：主 session 依常設授權決定（觸發條件不限 5xx、剪貼簿不允許時選取文字且不另朗讀、同畫面只顯示造成錯誤畫面的那個請求、第 23 處依核可範圍納入、按鈕為只有文字的小型外框按鈕）

## 已修正（P）

| 編號 | 位置                              | 問題                                                                                          | 修正                                                                                                      |
| :--- | :-------------------------------- | :-------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------- |
| P1   | system-design、ui-design 的依據欄 | 只引用到 07-01-S77，沒有引用 S78～S82（四種呈現與按鈕的無障礙名稱）；兩份文件的內容其實已涵蓋 | 不退回 sd、ui-ux 改寫；planner 寫 specs 時以 S78～S82 為對應 Scenario 的來源，並在 tasks 的測試項逐條對到 |

## 移出本次的驗收標準

無。規格 07-01-S74～S82 全數由本 change 承接；儀表板沒有 `docs/specs/` 的驗收列被移出（D3 只改主規格 `dashboard` 的 Scenario 寫法）。

## 交給後續產出

- **合併順序**：本 change 的 PR 合併前，PR #947（規格 07-01 Q25、Q26、S74～S82）必須先合併
- **specs**：新 capability `error-trace-display` 的每條 Requirement 追溯到規格 07-01 的 Scenario 名稱（S74～S82）與 api-agent-rules A7；`app-shell-sidebar` 的 MODIFIED 只拿掉「追蹤識別碼」並改寫 `trace-abc` 那條 Scenario；`dashboard` 的 MODIFIED 只改那條 Scenario 的寫法，畫面行為不變；`component-gallery` 新增一條 Requirement
- **T1 的寫法**：觸發條件寫成「畫面顯示原規格的通用句子，且這次失敗帶有追蹤碼」，不寫狀態碼；第 23 處（`ACCOUNT_SETUP_MAIL_FAILED` 提示）在 23 處清單中明列為例外納入
- **跨畫面帶值**：讀的一側以 `^[A-Za-z0-9-]{8,64}$` 驗證，不合格當作沒有（Hard Rule 9），要有負向測試
- **tasks**：Issue #941 工作項 3 勾選時註明「儀表板只改註解與主規格 Scenario，套用延到接上資料來源的那一張」；`docs/diagrams/architecture/frontend-routes.mdx` 依實作校正放進前端 task；不改 `backend/`；`frontend/src/api/generated/` 不手改
- **測試**：`TraceIdLine` 元件測試 stub 剪貼簿成功與拒絕兩種、用假時鐘驗約 2 秒；各處整合測試各補一個斷線或逾時（沒有追蹤碼）的案例
