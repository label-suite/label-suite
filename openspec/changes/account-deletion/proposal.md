# Proposal

## Why

PRD §權限矩陣 把「06 使用者管理」的 `D` 給了系統管理員：使用者在平台外提出刪除請求時，由系統管理員把已停用的帳號就地匿名化（`term.account-deletion`、ADR-008 D7）。規格 06-01 已把這件事定案（§刪除帳號、Q14～Q20、S64～S90），但平台目前沒有任何刪除的入口或端點：帳號只能停用，帳號本身的「匿名化時間」欄位沒有流程寫入，使用者管理也把已匿名化的帳號整個當成找不到。#934 移交的 06-02-S73（帳號刪除時稽核紀錄裡的個資當下清除）也等著這個流程落地，否則刪除請求無法依規格履行。

## What Changes

範圍：規格 06-01 S64～S90（S77 除外，見下）、06-02-S73（#934 移交）、01-01-S28（改寫後的前提）。

- 新增刪除帳號：使用者管理頁停用中的那一列多「刪除」，確認視窗寫明後果；確認後在同一筆交易把帳號就地匿名化，狀態成為「已刪除」，不可復原（06-01 §刪除帳號、§業務流程 `刪除帳號`、Q14、Q16；S64、S67、S86、S87）
- 刪除清掉所有個資：姓名、Email、聯絡方式、頭像（實體檔由下一次每日工作回收）、Google 回報的 Email、待驗證的 Email 變更（含新信箱）、登入狀態紀錄的登入來源資訊；通知開關照留。原本的 Email 釋出，可以再建立帳號（06-01 Q18；S75、S88）
- 刪除時解除 Google 連結，那個 Google 帳號之後可以連到其他帳號；01-01-S28 的前提跟著改成「原本連結的帳號已被刪除、連結隨刪除解除」（06-01 Q19；S89、S90；01-01-S28）
- 刪除的擋下條件：帳號啟用中（含確認前被另一位重新啟用）擋下並顯示「帳號未停用，無法刪除」；Seeder 管理員擋下；對已刪除的帳號再刪除一次（含兩位系統管理員同時刪除）視為已完成，不改、不多記一筆「刪除」，回成功「帳號已刪除」（06-01 §卡控機制 第 13、16、17 條、Q20；S66、S68、S69、S81）
- 已刪除的帳號不能再編輯、停用、啟用或重發設定密碼信，也不能登入（Email／密碼、Google、刪除前留下的登入狀態都不行）（06-01 §卡控機制 第 17、18 條；S70、S72、S78～S80、S85）
- 帳號列表：狀態篩選多「已刪除」，「全部狀態」只含啟用與停用；已刪除那一列姓名顯示「已刪除的使用者 #短碼」、Email 顯示「—」，只剩「查看異動紀錄」；關鍵字搜尋比對不到已刪除帳號（06-01 §帳號列表、Q15、Q17；S71、S73、S82～S84）
- 短碼：6 個字元，刪除時配發，同一個帳號固定、不同帳號不同、不含任何個資；畫面依介面語言組字，不取存放的改寫姓名（06-01 Q17；ADR-008 D7「短碼怎麼產生未定」由 T1 補上）
- 異動紀錄：操作類型六種變七種，加「刪除」（沒有差異區塊）；已刪除帳號的異動紀錄仍可開啟；已刪除的操作者顯示「已刪除的使用者 #短碼」（06-01 §異動紀錄；S74、S76）
- 稽核紀錄：刪除當下清除稽核紀錄裡這個帳號的姓名與 Email，顯示為「已清除」，不透露是保留期滿還是被刪除；紀錄本身照舊保留，寫不進去時整筆刪除失敗（06-02 §稽核事件與保存期限 第 4 條、§卡控機制；06-01 §卡控機制 第 19 條、Q13；06-02-S73、06-01-S74）
- 刪除請求紀錄：在 SQLite 與 PostgreSQL 兩層都記下「哪個帳號、何時被刪除」（ADR-008 D7「刪除請求的記錄」；T2）
- **BREAKING（API）**：`listUsers`、`getUser`、`listAccountChanges` 的回應形狀改變（`name`、`email` 可為 `null`，加 `deletedCode`，`status`／`action` 多 `deleted`，`actor.name` 可為 `null`）；`getUser`、`listAccountChanges` 對已刪除的帳號由 `404` 改回 `200`；`updateUser`、`updateAccountStatus`、`createPasswordSetupMail` 對已刪除的帳號由 `404` 改回 `409 ACCOUNT_USER_DELETED`（api-contract §端點總覽）。前端型別由 `openapi.json` 重新生成，前後端同一個 PR 合併
- **BREAKING（資料庫）**：新 Alembic revision 在 `users` 加短碼欄位與唯一索引、新增刪除請求紀錄表；downgrade 可還原結構，但已配發的短碼與刪除請求紀錄會遺失，已做的匿名化不會還原（system-design §資料模型異動）
- 新增端點 `DELETE /api/v1/users/{userId}`（`deleteUser`，成功 `204` 沒有 body）與兩個錯誤碼 `ACCOUNT_USER_NOT_DEACTIVATED`、`ACCOUNT_USER_DELETED`（都是 `409`，訊息取自核可文案）

不在範圍：

- 06-01-S77（任務成員、標記、審核紀錄保留）：任務、標記、資料集模組尚未實作，移交 #780（M1）
- 刪除請求紀錄在備份之外的那一份，以及從備份還原後先重新套用刪除的程序：需要備份與正式部署環境，移交 #695（T2、T5）
- 使用者自助刪除的入口（06-01 Q14 已裁定不做）；06-02 角色設定的操作紀錄抽屜（尚未實作）
- 修改 `docs/specs/`、PRD 與 `design/prototype/`：畫面落差已在 Ready gate 由維護者核可的 artifact 處理，prototype 不改

## Capabilities

### New Capabilities

（無）

### Modified Capabilities

- `user-management`：新增「刪除已停用的帳號」（含 Q18～Q20 的範圍、Google 解除、同時刪除與重複刪除、交易中途失敗不留部分結果）；改寫「找不到或已匿名化的帳號回 404」（只有不存在回 `404`，已刪除可讀、寫入回 `409`，已刪除的操作者顯示短碼）、「列表涵蓋全平台帳號」（三種狀態、加 `deletedCode`）、「依帳號狀態篩選」（加「已刪除」，「全部狀態」不含）、「以關鍵字搜尋帳號」（比對不到已刪除）、「每次帳號異動都寫入異動紀錄」（七種）、「其他異動不受清除影響」（五種、已刪除的操作者）、「異動帳號須另具備管理權限才會被接受」（加 `deleteUser`）、「Seeder 管理員不能被停用、降級或移除保護」（不能刪除）、「窄螢幕仍可完成帳號管理」（加啟用與刪除）
- `audit-log`：新增「帳號刪除時當下清除這個帳號的個資」與 `user.deleted` 這種異動；改寫「個資自寫下起保留 13 個月」（加帳號刪除時當下清除的例外）與「清除登記為每日工作且不經 API」（不經 API 的限制只指每日清除，刪除時的清除屬於 `deleteUser` 的業務異動）；「清除只換掉個資」的既有保證不變
- `account-retention`：「頭像候選滿二十四小時後才可回收」加例外：帳號刪除寫入的候選立即到期，由下一次每日工作回收
- `account-login`：「Google 登入被拒一律同一句」的 Scenario「匿名化的帳號用 Google 登入」改為 01-01-S28 的新前提（原本連結的帳號已被刪除、連結隨刪除解除）

`login-session`、`auth-guard`、`password-reset`、`account-email-change`、`google-account-link` 對「已匿名化」的既有條文仍成立，不改（system-design §既有 capability 要改寫的條文）；06-01-S90 走既有的 Google 連結流程。

## Impact

- **後端**（全在 `account` 模組與 `app/core/` 稽核元件，沒有跨業務模組呼叫，不加 `ignore_imports`）：新增 `UserDeletionService`、刪除請求紀錄的 model 與 repository；修改使用者管理的列表、讀取、編輯、狀態、重發與異動紀錄；`core.audit_registry` 登錄 `user.deleted`，`core.audit_retention` 新增「依對象找還留著個資的紀錄」的敘述（system-design §元件清單、§給使用者的介面說明）
- **資料庫**：一個新 Alembic revision，接在 `ca7b3831f63d` 之後；兩層資料庫都要驗（system-design §資料模型異動）
- **API**：一個新端點、兩個新錯誤碼、七個既有端點的形狀或錯誤異動（見上方 BREAKING；`createUser` 只有回應的 `user` 多 `deletedCode`）；`backend/openapi.json` 與前端生成的 hooks、型別、MSW mock 重新產生（api-contract）
- **前端**：`frontend/src/features/admin/user-management/`（列操作、狀態篩選、新的刪除確認視窗、已刪除那一列）、`frontend/src/features/admin/audit-log/`（「刪除」與已刪除的操作者）、新的 `deleted-user-label.ts`、`admin` 語言檔；後端 i18n 目錄加兩個訊息鍵（ui-design §元件樹、§文案）
- **測試**：後端單元與整合（雙資料庫）、前端元件、`e2e/admin/`
- **常駐文件**：`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx` 依實作校正；`data-table-dictionary.mdx` 與 `database-schema.er.json` 已在 sd 階段同步、依實作校正
- **規格實作進度**：`docs/specs/06-admin/index.mdx`、`docs/specs/01-account/index.mdx` 的 `規格一覽` 實作進度欄由 ops 更新；06-01 因 S77 移交 #780，不能標為全頁完成
- **後續依賴**：03、04、05 模組與 06-02 操作紀錄抽屜顯示人名時沿用同一個短碼（記在 `backend-modules.mdx` §已知限制）；之後依帳號狀態判斷的功能要決定已刪除帳號算不算
- **Hard Rule 5／6**：不涉及任務設定；八個端點只有系統管理員到得了，不讀任務、資料集或答案，`user.deleted` 沒有摘要欄位

## 需求來源

- `docs/specs/00-prd.mdx` §權限矩陣（「06 使用者管理」系統管理員 `R/C/E/D` 與表下帳號刪除那一條）、§模組依賴（「06 系統管理／刪除帳號」那一列）
- `docs/specs/glossary.mdx` `term.account-deletion`
- 規格 06-01 §目標 第 6 條、§使用角色、§業務流程 `刪除帳號`、§規格（存取與分頁切換、帳號列表、刪除帳號、異動紀錄）、§資料欄位、§卡控機制 第 13、16～19 條、§邊界情況 §刪除帳號、§驗收標準 06-01-S64～06-01-S90、§已確認決議 Q3、Q13～Q20
- 規格 06-02 §稽核事件與保存期限 第 4 條、§卡控機制、§邊界情況、§驗收標準 06-02-S73（#934 移交）、§已確認決議 Q14
- 規格 01-01 §業務流程 `用 Google 帳號登入` E2、§驗收標準 01-01-S28
- ADR-008 D7（就地匿名化、刪除請求的記錄）、D9（還原後重新套用刪除）；backend-agent-rules B8、security-agent-rules S9
- Issue #942 的裁定紀錄與畫面落差圖核可留言（中英文案表，維護者 2026-12-06）

## 已定案的決議與它們關閉的上游待決問題

| 代號 | 內容                                                                                                                              | 關閉的待決問題                                   |
| :--- | :-------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------- |
| M1   | 06-01-S77 移交 #780，記入 clarification「移出本次的驗收標準」與 scenario-ledger                                                   | system-analysis 待決 3；system-design 技術待決 6 |
| M2   | 刪除清掉所有個資，通知開關照留（06-01 Q18）                                                                                       | system-analysis 待決 4                           |
| M3   | 刪除解除 Google 連結，01-01-S28 前提改寫（06-01 Q19）                                                                             | system-analysis 待決 5、§需求矛盾 第 1 列        |
| M4   | 對已刪除的帳號再刪除一次視為已完成，回成功「帳號已刪除」（06-01 Q20）                                                             | system-analysis 待決 6、§需求矛盾 第 2 列        |
| T1   | 短碼刪除時配發，6 個字元、唯一、不含個資，顯示依語言組字（主 session 技術決定）                                                   | system-analysis 待決 1                           |
| T2   | 刪除請求紀錄小表兩層都建；備份外那一份與還原程序移交 #695（主 session 技術決定）                                                  | system-analysis 待決 2；system-design 技術待決 5 |
| T3   | 對已刪除的帳號寫入回 `409 ACCOUNT_USER_DELETED`；頁面顯示既有 ER-13 加 ER-14、關閉對話框並重查，沒有新文案（主 session 技術決定） | system-design 技術待決 1；ui-design 待決 UI-1    |
| T4   | 異動紀錄操作類型「刪除」的英文為 `Deleted`（核可文案表已有）                                                                      | ui-design 待決 UI-2                              |
| T5   | 接受 sd 技術預設：頭像實體檔由下一次每日工作回收；重設密碼與註冊申請不動；不為 Seeder 加新觸發器                                  | system-design 技術待決 2、3、4                   |

system-design 技術待決 7（清除的效能）標為不需處理。搜尋比對不到已刪除帳號、不比對存放的改寫姓名與 Email，也是主 session 的決定，已寫進 api-contract `listUsers`。
