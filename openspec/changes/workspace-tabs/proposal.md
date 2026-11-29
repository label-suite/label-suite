# Proposal

本份是 change `workspace-tabs`（Issue #725，規格 07-02 工作頁籤）的提案，摘要同目錄的 `system-analysis.md`（以下稱 sa）、`system-design.md`（sd）、`ui-design.md`（ui）、`api-contract.md`，並依維護者 2026-11-29 的四點裁定（Issue #725 留言「維護者裁定（2026-11-29，規格需求類）」）撰寫。原本列在本份的待決問題已由 `clarification.md` 一次處理完：Q1–Q10 由維護者 2026-11-29 裁定，D1–D12 是依上游建議定案的技術預設；ui 開頭列的「主 session 暫定值」都已被這兩組定案取代。規格需求類的決議已回寫規格頁，引用時用規格頁的題號（07-01 Q23–Q24、07-02 Q15–Q21）。

## Why

規格 07-02 要求每一個登入後頁面都有工作頁籤，讓使用者在同一個瀏覽器分頁內並行處理多個任務的詳情、標記與分析，切回時還原到離開時的檢視狀態，關閉時不遺失未送出的內容；PRD §專案範圍 §範圍內 把工作頁籤列為共用介面的一部分。側欄外殼（#720）與兩種攔阻畫面（#721）已合併，並把 07-01 的五條 Scenario 與三點說明移交本單；之後的任務列表、任務詳情、標記工作區、新增任務等頁面（#730、#763–#771、#777–#781、#759–#762）都要向頁籤宣告頁面種類、回報未儲存狀態，所以頁籤層要先存在。

## What Changes

- **新增工作頁籤**（規格 07-02 全頁）：桌機在主要內容區最上方畫頁籤列，窄螢幕改在頂部品牌列放總覽按鈕；開啟與去重（同一性規則表、Q9）、上限 8 個與最久沒用的淘汰、最近關閉 10 筆（Q4）、切換與捲動還原、重新整理還原、另開瀏覽器分頁從空白開始（Q6、Q7）、切回時重新檢查權限與資料並顯示無權限或找不到的畫面、不自動關閉、不主動推播（Q5、Q12）、關閉、重開、全部關閉、總覽選單與篩選、三個快捷鍵、鍵盤操作與可讀名稱、不支援的事與邊界情況。畫面以維護者 2026-11-29 核可的 artifact（面板 A1–G2）為準，artifact 沒畫的照 `design/prototype/pages/shared/sidebar.js`、`sidebar.css`（07-02 Q14；ui 開頭）
- **頁籤只存在這個瀏覽器分頁**：狀態放 `sessionStorage`，不存伺服器、不跨分頁或裝置；寫不進去時退回只有目前這一頁的單頁籤、不顯示錯誤（sd §前端技術要點）。登入狀態結束（主動登出或被動失效）就清空頁籤、捲動位置與最近關閉（規格 07-02 Q17；clarification Q5）
- **頁面種類由各頁宣告**（Hard Rule 5）：頁面種類、小標籤、同一性規則、是否回報未儲存，由路由宣告給外殼，外殼不列舉任何頁面；新增頁面種類只加宣告（sa §範圍、sd §前端技術要點）。本次正式頁面只有儀表板加一個宣告，畫面不變
- **頁面端接口**：回報任務名稱、回報與清除「有未儲存變更」、登記自己的確認對話，供 03-02、04-02 等頁落地時接上（sa §範圍）
- **依維護者裁定的四點**（後經 clarification Q10、Q2、Q3、Q4 確認）：Size gate 不拆單（Q10 依回寫前 07-02 的 73 條裁定；回寫後由 Q12 再確認），本次驗收 07-02 回寫後的 84 條加 07-01 移交的 6 條（#720 移交 5 條、Q23 新增 1 條），共 90 條；關閉非作用中、有未儲存變更的頁籤時先切過去由該頁問，取消停在該頁，確認關閉後回到原本作用中的頁籤；沒有任何頁籤時照 artifact 面板 D3 顯示空狀態，網址不變、重新整理依網址重開；頁籤層只追「有未儲存變更」旗標，內容由各頁保留，切到別的頁籤不算離開
- **接手 #720 移交**：快捷鍵總覽在每一個登入後頁面多「頁籤」一組三列；關閉頁籤後的四種焦點移動依 07-01 §工作頁籤的位置 第 1～4 條驗收
- **接手 #721 移交**：攔阻畫面的字面、去處與識別碼由頁面傳入；會顯示兩種畫面的查詢不在視窗回焦時重查。以真實頁面觸發的端對端驗證本次沒有真實頁面可做，移交 #730、#763、#777、#759、#738、#782（clarification Q1、「移出本次的驗收標準」）
- **開發用夾具頁**：大多數目標頁面還不存在，登入後只有儀表板一頁，用真實頁面最多開得出一個頁籤（sa §範圍 › 可驗收性）。在開發模式註冊 `/dev/tabs` 與其下六種夾具，經登入守門、畫在外殼裡，用來驗收規格 07-02 §驗收標準 全部條目與規格 07-01 移交的條目；正式建置不含（ui §頁面與路由、§元件樹；clarification Q1）
- **新增兩個共用原語**：總覽選單用的 Popover、頁籤說明用的 Toast，元件展示頁各加一個區塊（ui §元件樹）
- **不包含**：各目標頁面本身與它們把檢視狀態寫進網址（07-02 §切換頁籤與狀態還原 註 2）；各頁的確認對話內容與攔阻畫面字面；03-02、04-02 在頁籤模型下的「離開」與確認對話（依裁定記到 #759–#762、#777–#781）；論文量測（07-02 Q3）；改 `docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`
- **無 BREAKING 變更**：API、資料庫、錯誤碼、`backend/openapi.json` 都不變（`api-contract.md`）。改變既有 Requirement 行為的有兩項：主規格 `app-shell-sidebar` Scenario「快捷鍵總覽只列目前頁面可用的」寫儀表板「沒有頁籤組」，本次起每一個登入後頁面都有「頁籤」組；主規格 `frontend-routing` 的開發頁「不經過守門」多一個經守門的例外

## Capabilities

### New Capabilities

- `workspace-tabs`：登入後外殼的工作頁籤——頁籤列的位置與標題、開啟與去重、數量上限與淘汰、切換與狀態還原、權限或資料失效時的呈現、未儲存保護的頁籤端、關閉與重開、全部關閉、總覽選單、小螢幕的呈現、快捷鍵、鍵盤與可讀名稱、不支援的事與邊界情況、頁面種類的宣告接口、登出與登入狀態結束時清空，以及 #720 移交的關閉頁籤後焦點移動。獨立成一個 capability，不併進 `app-shell-sidebar`：07-02 是獨立的規格頁，之後各頁宣告頁面種類與回報未儲存時修改的是這一份。來源：規格 07-02 §規格、§卡控機制、§邊界情況、§驗收標準、Q1–Q21；規格 07-01 §工作頁籤的位置 第 1～4 條、Q23、Q24

### Modified Capabilities

- `app-shell-sidebar`：Requirement「登入後頁面在每一種螢幕寬度都拿得到完整導覽」——窄螢幕上方品牌列多頁籤總覽按鈕（外觀切換與登出之間，面板 F1），桌機主要內容區上方多頁籤列；Requirement「快捷鍵總覽只在桌機提供並只列目前頁面可用的」——每一個登入後頁面多「頁籤」一組三列，既有 Scenario 的「沒有『頁籤』組」改寫（來源：規格 07-01 §快捷鍵總覽 末條、Q19；07-02 §快捷鍵）
- `frontend-routing`：Requirement「開發頁只在開發模式註冊且不經過守門」補上 `/dev/tabs` 夾具頁「只在開發模式註冊、但經登入守門並畫在外殼裡」的例外；Requirement「正式建置含登入相關頁面且不含開發頁與測試替身」把夾具頁與 `/dev/tabs` 字串一併排除；夾具頁的瀏覽器標題不列進 Requirement「每頁設定瀏覽器標題」（clarification D7）（來源：ADR-005 D1；testing-agent-rules T6；clarification Q1）
- `component-gallery`：Requirement「展示頁列出每個宣告的項目」由十二個區塊加 Popover、Toast 兩個區塊，Requirement「目錄依網址錨點標示目前區塊」的錨點數隨之由十二改十四；Toast 宣告 `success`、`info`、`warning`、`error` 四個語意 variant 與各自的存續時間，列入 Requirement「原語宣告的 variant 集合固定」（來源：frontend-agent-rules F5；ui §元件樹；`design/system/components/toast.md`；clarification D1）
- `frontend-i18n`：Requirement「介面文字只取自語言檔」加一組只在開發模式載入的 `devTabFixtures`（夾具頁籤沒有掛載時也要畫得出標題，所以在開發模式啟動時註冊，見 design D9），正式建置輸出不含；頁籤層的文字放既有的 `appShell`（來源：ui §語言檔的鍵；規格 07-01 §語言切換 第 1、4 條）

不改：`e2e-testing`（頁籤旅程依既有的 `e2e/<module>/<page>.spec.ts` 放在 `e2e/app-shell/`，與 `sidebar.spec.ts` 同一層；預設跑法起的是前端開發伺服器，夾具頁在那裡存在，`E2E_TARGET=compose` 只跑 `e2e/public-entry/`，不會碰到夾具頁，所以不違反既有約束）、`login-session`、`auth-guard`（夾具頁走既有的需要登入的路由守門，清空頁籤寫在 `workspace-tabs`，不改登出本身）、`denied-and-not-found-screens`（照現有接口使用）、`dashboard`（只多一個路由宣告，沒有可觀察的行為變更；「每一頁都看得到頁籤列」寫在 `workspace-tabs`）、`design-token-mapping`（不新增 token，clarification D10）、`frontend-code-boundaries`（跨路由的頁籤狀態是 F4 的例外，理由寫在 design，不改 Requirement）、`api-envelope`、`permission-authorization`、`role-permission-matrix`。

## Impact

- **後端**：無。不新增、不修改端點、模組、資料表、錯誤碼或 Alembic migration；`backend/openapi.json` 應與 `main` 逐位元組相同（sd §分層與類別、`api-contract.md`）
- **前端**：`frontend/src/features/app-shell/` 新增頁籤狀態、頁面種類宣告的讀取、開啟／去重／淘汰／重開／全部關閉／焦點落點的純函式、三個快捷鍵與頁面端接口；`frontend/src/components/app-shell/` 新增頁籤列、頁籤、總覽選單與觸發鈕、內容區空狀態；`frontend/src/components/ui/` 新增 `popover.tsx`、`toast.tsx`；`AppShellLayout`、`AppShell`、`BrandBar`、`shortcut-registry.ts` 旁的組別資料、儀表板路由宣告修改；`frontend/src/pages/dev-tab-fixtures/` 新增夾具頁（只在開發模式）。詳細檔案以 ui §元件樹 與 design 為準
- **依賴**：不新增套件。Popover 與 Toast 以既有的 `radix-ui` 建，圖示沿用 `lucide-react`，不另裝全域 store 套件（ui §資料來源）
- **常駐文件**：`docs/diagrams/architecture/frontend-routes.mdx` 已由 ui-ux 在規劃階段改好（ui §常駐文件異動），實作後由實作角色校正；`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 不改
- **設計系統**：`design/system/components/toast.md` 的「程式實作」與 `design/system/screen-inventory.md` 元件表 Toast 列的「程式實作」欄改指 `frontend/src/components/ui/toast.tsx`（`scripts/check-component-reuse.mjs` 以這兩處判斷且要求一致）；Popover 不補元件規格（ui §元件樹）。不改 `design/prototype/`
- **規格書**：clarification Q2、Q3、Q5–Q9 已以 `spec-writing`／`prd-writing` 回寫 `docs/specs/07-shared/01-sidebar.mdx`、`02-workspace-tabs.mdx` 與 PRD，本 change 不再改 `docs/specs/`
- **後續單**：#763–#771 任務詳情、#777–#781 標記工作區、#759–#762 新增任務、#730 任務列表、#773 標記清單、#738 與 #782–#785 資料集分析、#728 使用者管理等頁落地時宣告頁面種類、回報未儲存、把檢視狀態寫進網址，並以真實頁面補無權限與找不到的端對端驗證；#740 通知換頁走開啟規則；#726 被動登出沿用同一個清空觸發點
- **Hard Rule 5（任務設定驅動）**：頁面種類、小標籤、同一性規則由頁面宣告，外殼不依頁面或任務類型分支（sa §硬規則的交界）
- **Hard Rule 6（測試集答案不外露）**：頁籤只存 design D1 列出的固定欄位（網址、由宣告得到的顯示與規則設定、任務名稱與編號、時間、捲動位置、未儲存旗標等，與 `specs/workspace-tabs`「頁籤保存的內容不含作答或答案」同一份清單），不存作答、審核決定或答案，也不呼叫任何回傳答案的端點；夾具資料是示意文字（sd §權限檢查點、`api-contract.md` §測試集答案隔離）
- **規模**：clarification Q10 依回寫前的 07-02 §驗收標準 73 條裁定 Size gate、不拆單；回寫後 07-02 為 84 條，07-01 移交的 5 條加 Q23 新增 1 條為 6 條，本次驗收 **90** 條（維護者再確認不拆單，clarification Q12）

## 引用的需求來源

| 來源                             | 章節                                                                                                                                                |
| :------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- |
| Issue #725                       | 本文 §使用情境、§驗收條件；留言「驗收移交：側欄導覽（#720）」、#721 移交第 1～3 點、Ready gate 兩則檢查點、「維護者裁定（2026-11-29，規格需求類）」 |
| PRD `docs/specs/00-prd.mdx`      | §使用者角色；§權限矩陣「07 共用介面」列與其下第 7 條註；§專案範圍 §範圍內；§Site Map「不是獨立頁面」                                                |
| 規格 07-02 工作頁籤              | §使用角色、§業務流程（開啟頁籤、切換頁籤、關閉與重開頁籤）、§規格 全部小節、§資料欄位、§卡控機制、§邊界情況、§驗收標準、§已確認決議 Q1–Q21          |
| 規格 07-01 側欄導覽              | §工作頁籤的位置 第 1～4 條、§快捷鍵總覽 末條、§登出、§進入模組的條件、§語言切換、§已確認決議 Q19、Q23、Q24                                          |
| 規格 07-03 無權限與找不到        | §無權限的畫面 第 3 條、§邊界情況「和工作頁籤一起出現」、Q5                                                                                          |
| 規格 07-shared 模組索引          | §Logic Flow 節點 P2、D5～D8、X9；缺口二                                                                                                             |
| 規格 03-02 新增任務              | §業務流程 中途離開或重新整理；Scenario「從側欄跳走也會先確認」「從別的地方進來就從空白開始」                                                        |
| 規格 03-03 任務詳情              | §網址與畫面狀態同步                                                                                                                                 |
| 規格 04-02 標記工作區            | §儲存狀態指示器 第 8 條                                                                                                                             |
| 術語表 `docs/specs/glossary.mdx` | `term.workspace-tabs`                                                                                                                               |
| 已核可的畫面 artifact            | §差異 1～5、§待決 1～9、面板 A1–G2                                                                                                                  |
| 主規格                           | `app-shell-sidebar`、`denied-and-not-found-screens`、`frontend-routing`、`component-gallery`、`frontend-i18n`、`login-session`                      |
| `AGENTS.md`、ADR 與規則文件      | Hard Rule 5、6；§Project Board and Dispatch › Size gate；ADR-005 D1；frontend-agent-rules F1、F4、F5；testing-agent-rules T6                        |
| 釐清紀錄 `clarification.md`      | 決議 Q1–Q10、技術預設 D1–D12、移出本次的驗收標準（取代 sa 待決 1～14 與 ui UQ-1～UQ-14）                                                            |

## 待決問題

本份原列的 O-1～O-21 已全部由 `clarification.md` 處理，不再在這裡維護；需要時直接看該檔：

| 原題                                          | 去處                                                              |
| :-------------------------------------------- | :---------------------------------------------------------------- |
| O-1 驗收方式與夾具頁                          | clarification Q1；移出本次的驗收標準                              |
| O-2 關閉非作用中的未儲存頁籤                  | clarification Q2 → 規格 07-02 Q15、07-01 Q23                      |
| O-3 登入狀態結束時清空                        | clarification Q5 → 規格 07-02 Q17                                 |
| O-4 沒有任何頁籤時的空狀態                    | clarification Q3 → 規格 07-02 Q16、07-01 Q24                      |
| O-5、O-6 頁面名稱、資料匯入與版本、英文小標籤 | clarification Q7 → 規格 07-02 Q19；05-03 英文名為規格 07-02 Q21   |
| O-7 英文頁面名稱與頁面種類名稱                | clarification Q8 → 規格 07-02 Q20                                 |
| O-8 PRD 權限矩陣列舉                          | clarification Q9（PRD 已回寫）                                    |
| O-9 切回先顯示上次的內容                      | clarification Q6 → 規格 07-02 Q18                                 |
| sa 13 Size gate                               | clarification Q10                                                 |
| sa 10 未儲存內容由誰保留                      | clarification Q4                                                  |
| O-10～O-21 技術預設                           | clarification D1–D12（O-14 的 `aria-owns` 比較由 design D5 定案） |

規劃時新發現的兩題（沒有接手 issue 的頁面名稱與系統管理頁、回寫後的條目數）已由維護者裁定為 clarification Q11、Q12。
