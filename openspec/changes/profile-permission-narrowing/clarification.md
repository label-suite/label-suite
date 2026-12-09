# Clarification

## 檢查範圍

關卡模式，檢查 system-analysis、system-design、ui-design、api-contract、proposal 五份。specs、design、tasks 尚未產生，相關檢查項標「後續產物」。日期：2026-12-09。

`sa` 留下 9 條待決，system-design 另列 T1 到 T6，ui-design 列 U1 到 U6，逐條處置見[決議（Q）](#決議q)。

## 檢查結論

| 面向             | 結論                                                                                                                                                                                                                                                                                                                                      | 問題數 |
| :--------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----- |
| 規格完整性       | 通過。proposal 涵蓋規格 01-04 `01-04-S174`～`S206`（33 列）與 02-01 `02-01-S91`～`S94`（4 列）；規格 03-01 那一側屬 #730；02-01 其他版面的缺口不在本單的驗收列內，已記到 #766。specs、tasks 的涵蓋檢查屬後續產物                                                                                                                          | 0      |
| API Contract     | 通過。`getCurrentProfile` 新增非破壞性的 `canEdit`；新增 `getDashboardEntryAccess`（動詞加資源、全專案唯一，授權格是兩種系統角色都固定開啟的 `dashboard.view`）；`updateNotificationPreferences` 改看檢視格；換 Email 連結被擋沿用 `400 ACCOUNT_LINK_UNUSABLE`、不說原因。403 的內容不變，不洩露矩陣。`endpoint-authorization.mdx` 已同步 | 0      |
| 邏輯一致性       | 問題。system-design §待決與風險 的 T1、T3 狀態欄仍寫「需維護者決定」，與本文件的處置不一致，見 P1。specs 階段另發現九個寫入沒有檢查檢視格（P2），以及本文件對常駐文件校正的分工寫錯（P3）。system-design T6 列了 `denied-and-not-found-screens` 的 spec delta，proposal 沒有列，交給 specs 依實際條文變動決定                             | 3      |
| 可行性           | 通過。新的 `dashboard` 模組合乎 `backend-modules.mdx` 原本預定的模組；`allows_system_role` 是既有第 3 段授權的延伸，重用 `_resolve_spec` 與 `_require_cell`；`useAccessLoss` 是既有的 hook 依 F1 移到 `lib/` 共用。兩者都不是 Size gate 所說「還不存在的共用基礎建設」，不需另開單                                                        | 0      |
| 邊界情況         | 通過。ui-design 為個人設定頁與儀表板行動入口定義了 loading、error、empty、無權限四種狀態與鎖住、送出中；讀到 `canEdit` 與兩格之前不畫可編輯表單或三張卡。T2、T4 兩個時序風險已在 system-design 寫明理由並接受                                                                                                                             | 0      |
| 跨功能影響       | 通過，需在 tasks 體現。共用層改動：`features/app-shell` 被擋下說明的 kind `profileView`、工作頁籤的 `freshIds`、`lib/use-access-loss.ts` 與語系字串、後端 `core/authz.py`。後台管理的 `useAccessLoss` 改成薄包裝，角色設定與使用者管理要有回歸測試。依 `AGENTS.md` Dispatch，本單不和其他產品單並行                                       | 0      |
| 可測試性         | 後續產物。specs 的 Scenario 名稱要沿用規格的 Scenario 名稱與 ID；E2E 要能切換角色矩陣的兩格                                                                                                                                                                                                                                               | 0      |
| 規格範圍         | 通過。不改 PRD、`design/prototype/`、`design/system/tokens/`、`docs/specs/`；規劃階段改的常駐文件（`endpoint-authorization.mdx`、`backend-modules.mdx`、`frontend-routes.mdx`）屬 `openspec/config.yaml` 允許的常駐文件異動                                                                                                               | 0      |
| 任務設定驅動     | 通過。只涉及平台層的兩組權限格，沒有任何任務類型的特判                                                                                                                                                                                                                                                                                    | 0      |
| 測試集答案不外露 | 通過。不讀任務、資料集或標記；新增的回應只有呼叫者自己的權限格布林                                                                                                                                                                                                                                                                        | 0      |

## 決議（Q）

無。逐條處置如下，沒有一條需要維護者在這個停點決定。

**system-analysis 的待決**

- **1 通知設定的儲存**：依 `openspec/config.yaml`，openspec 與 `docs/specs/` 不一致時以 `docs/specs/` 為準。規格 01-04 第 9 條、Q62、`S185` 要求「編輯」被關掉時照常可存，所以改看檢視格，`notification-preferences` 主規格由本單的 spec delta 修改。
- **2 前端怎麼知道要鎖住、要不要顯示卡 A**：各頁從自己的讀取帶出，即 `getCurrentProfile` 的 `canEdit` 與 `getDashboardEntryAccess`。不做多頁共用的權限格機制，不需另開單。
- **3 同樣是 403 怎麼分**：403 的內容不變；被 `403 PERMISSION_DENIED` 擋下後重讀 `getCurrentProfile`，讀得到且 `canEdit` 為否就換成鎖住樣子，讀不到就換成無權限畫面。
- **4 已開著的頁籤**：照規格 07-02 §開啟頁籤與去重與 Q7，07-02 已有規則，不另訂；實作以執行期的 `freshIds` 區分這次新開與已開著。
- **5 換 Email 連結看哪個帳號**：看這筆待驗證變更所屬帳號的系統角色，與點連結的人有沒有登入無關，和規格 01-04 第 11、13 條與 `S204` 一致。
- **6 前往 Google 的回程**：照規格 01-04 第 10 條與 Q63，不生效、換成鎖住樣子、不另加說明；前端回程時不帶失敗旗標。
- **7 其他版面的入口**：目前實作中沒有其他受這兩格影響的入口。系統管理員與專案負責人版面的「查看全部」與「等待 IAA 確認」卡在「檢視任務列表」被關掉時怎麼處理，是規格 02-01 的缺口，這些版面還沒實作，已記到 #766（[留言](https://github.com/label-suite/label-suite/issues/766#issuecomment-7539054749)），不屬本單。
- **8 被擋下說明的種類**：本單只加 `profileView`；#730 之後自己加，不替它預留。
- **9 01-04 的業務流程**：不屬本單。本單依 §權限設定收窄這一頁時 的條文實作與驗收，業務流程章節是否補回由規格擁有者另以 `spec-writing` 處理，不影響本單。

**system-design 的 T1 到 T6**

- **T1 儀表板讀取的位置**：放新的 `dashboard` 模組（建議 A），合乎 `backend-modules.mdx` 原本預定的模組。依維護者 2026-11-25 起的常設指示（技術決定採用建議並留痕）採用，不是維護者在這個停點裁定。
- **T2、T4**：兩個時序風險，理由已寫在 system-design，接受。
- **T3**：同 sa 待決 7，已記到 #766。
- **T5**：已在 api-contract 那一步改好 `endpoint-authorization.mdx`。
- **T6**：交給 specs，見[交給後續產出](#交給後續產出)。

**ui-design 的 U1 到 U6**

- **U1**：聯絡方式沒填時，鎖住的唯讀值顯示「—」。維護者 2026-12-09 確認（[留言](https://github.com/label-suite/label-suite/issues/1004#issuecomment-7541381935)），沿用規格既有慣例：03-03 Q3「— 是這一格沒有值」、06-01-S71 已刪除帳號的 Email 顯示「—」。
- **U2**：連結 Google 鎖住時，「目前不提供解除連結。」與尚未連結時的後果說明都不顯示，依維護者 2026-12-09 在 Ready gate 核可的「被鎖的區段只留標題與目前的值」。
- **U4**：同 sa 待決 7，已記到 #766。
- **U3、U5、U6**：備查項，不需決定。

## 已修正（P）

| 編號 | 位置                                                                            | 問題                                                                                                                                                                                                                                                                                                                                                                                                                      | 修正                                                                                                                                                                                          |
| :--- | :------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1   | `system-design.md` §待決與風險                                                  | T1 的狀態寫「需維護者決定」，T3 寫「規格缺口，需維護者決定」，與本文件的處置不一致                                                                                                                                                                                                                                                                                                                                        | T1 改成「已決：依維護者 2026-11-25 起的常設指示採用建議 A」；T3 改成「已記到 #766，不屬本單」。已修在 `1c77e959`（sd）                                                                        |
| P2   | `api-contract.md`、`system-design.md` §權限檢查點、`endpoint-authorization.mdx` | planner 寫 specs 時發現：規格 01-04 第 3、5 條、§卡控機制與 Q64 要求「檢視個人設定頁」被關掉時任何儲存都擋下，但九個寫入（`updateCurrentProfile`、`updateCurrentProfileAvatar`、`updateCurrentPassword`、`createEmailChange`、`createEmailChangeResend`、`createGoogleLinkAuthorization`、`createGoogleLink`、`createGoogleLinkChangeAuthorization`、`createGoogleLinkChange`）只看「編輯」格；規格已寫明，不需維護者決定 | 九個寫入改成兩格都要開，任一格關掉回 `403 PERMISSION_DENIED`、不說是哪一格。已修在 `e75a60b4`、`b6038383`（sd）；spec、design D8 與 task 2.2 已由 planner 寫入                                |
| P3   | 本文件「交給後續產出」的 tasks                                                  | 寫成另派 `technical-writer` 校正常駐文件，與 `openspec/config.yaml` 的 `rules.tasks` 不符：常駐文件由寫那段程式的角色在自己的 task 裡校正                                                                                                                                                                                                                                                                                 | 改成依 `rules.tasks`，後端 task 校正 `backend-modules.mdx`、`endpoint-authorization.mdx`、`error-codes.mdx`，前端 task 校正 `frontend-routes.mdx`；planner 的 tasks 已照此寫。主 session 修正 |

## 移出本次的驗收標準

無。

## 交給後續產出

- **specs**：
  - 以 proposal 的 9 個 Modified Capabilities 為起點，實際沒有 requirement 變動的就移除，不新增近似名稱。
  - `denied-and-not-found-screens`：system-design T6 列了、proposal 沒列，依實際條文變動決定。
  - 每條 requirement 追溯到規格 01-04、02-01 的 Scenario 名稱與 ID；`notification-preferences` 用 MODIFIED 取代「編輯權限被關掉時不能存通知偏好」那一條。
  - `openspec validate profile-permission-narrowing --strict` 要通過。
- **design**：
  - 寫下上面的處置與出處：畫面依維護者 2026-12-09 在 Ready gate 核可的 artifact；T1 依常設指示；待決 1 依 `openspec/config.yaml`。
  - `allows_system_role` 與 `lib/use-access-loss.ts` 是既有基礎的延伸，不是新的共用基礎建設。
- **tasks**：
  - **後端**（`backend-developer`）：`getCurrentProfile` 的 `canEdit`；通知設定改看檢視格；換 Email 連結的編輯格檢查；新的 `dashboard` 模組與 `getDashboardEntryAccess`；`core/authz.py` 的 `allows_system_role`。測試照 `openspec/config.yaml` 的 `operations.apply.guidance`，含 SQLite 與 PostgreSQL；`openapi.json` 重新匯出。
  - **前端**（`frontend-developer`）：
    - 個人設定頁改用 `isAccessLoss` 與 `lib/use-access-loss.ts`，加上鎖住樣子與無權限畫面。
    - 儀表板卡 A 的條件與兩欄版面。
    - `features/app-shell` 的 `profileView`、工作頁籤的 `freshIds`、Google 回程、語系字串。
    - Orval client 重新產生並跑契約漂移檢查。
    - 後台管理改用薄包裝後，角色設定與使用者管理的既有測試要通過。
  - **文件**：依 `openspec/config.yaml` 的 `rules.tasks`，由寫那段程式的角色在自己的 task 裡校正常駐文件（見 P3），不另派 `technical-writer`。
  - **驗收要點**：
    - 兩個畫面照 Ready gate 核可的 artifact。
    - E2E 一律把 `E2E_BASE_URL`、`E2E_API_URL` 指到空閒的埠，不沿用 5173、8000。
  - **規格實作進度**：本單交付 01-04 與 02-01 的部分驗收列，歸檔時由 `ops` 依 [Spec delivery progress](https://github.com/label-suite/label-suite/blob/main/AGENTS.md#spec-delivery-progress) 更新兩個模組索引的實作進度。
