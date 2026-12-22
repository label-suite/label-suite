# Clarification

> **狀態更正（2026-12-22）**：D1–D8 依維護者 2026-12-09 的授權成立，都已實作；D1、D2 由 #1012 完成，D7 的兩個抽屜現在對 Esc 的處理相同。沒有逐題確認。

## 檢查範圍

- **模式**：關卡模式，檢查 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`、`proposal.md`（分支 `refactor/admin-review-refactors`，`108827b3`）。specs、design、tasks 尚未產生，相關檢查項標「後續產物」。
- **需求依據**：本 change 是技術重構，沒有 `docs/specs/` 的規格頁可追溯。依 spec-migration 的 D4，改追溯到：
  - backend-agent-rules B13
  - frontend-agent-rules F1、F5
  - #994 架構審查第 1、4、5 條

  「畫面與行為不變」的對照基準是：規格 06-01 §異動紀錄、06-02 §操作紀錄抽屜、Q32、`06-02-S63`。

- **主 session 另外核對**：
  - **兩個稽核抽屜處理 Esc 的現況**：
    - `frontend/src/features/admin/audit-log/audit-log-sheet.tsx` 另外掛了 `onKeyDown`。抽屜上方蓋著錯誤通知時，在抽屜裡按 Esc 仍會關掉抽屜。
    - `frontend/src/features/admin/role-settings/role-audit-log-sheet.tsx` 沒有這段處理，只靠 radix Dialog 預設的 Esc 行為。
  - **admin 底下各個查詢的回焦設定**：只有 `use-role-matrix.ts` 關掉了回焦與重新連線時的重讀。
- **結論**：沒有要維護者決定的項目。proposal 列的 8 項，全部由主 session 依維護者 2026-12-09 晚上的授權裁定（D1–D8），待維護者確認。授權原話：「介面裁定也可以交給你自己處理，起床後會自己確認」；裁定的範圍限於不改 `docs/specs/` 需求、也不在文件之間選邊的事項。

## 檢查結論

| 面向             | 結論                                                                                                                                                                         | 問題數 |
| :--------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----- |
| 規格完整性       | 通過。issue 列的三項重構，以及同步評估，都有對應的產物。specs、design、tasks：後續產物                                                                                       | 0      |
| API Contract     | 通過。本次無 API 變更：`updateRoleMatrix`、`listRoleMatrixChanges` 的 request 與 response 都不變，實作後 `backend/openapi.json` 與生成的 client 應無差異                     | 0      |
| 邏輯一致性       | 待釐清：中性通知型別放哪裡，sd 與 ui-ux 的主張不同（D3）                                                                                                                     | 1      |
| 可行性           | 通過。`AuditRecorder` 已有 `clock` 參數，比照 `user_admin.py` 的做法即可；不新增依賴                                                                                         | 0      |
| 邊界情況         | 通過。兩個抽屜的載入中與讀取失敗逐項相同，抽出時不改文案、aria、焦點與重試動作；兩邊真的不同的地方（重試、分頁、何時顯示錯誤）各自保留                                       | 0      |
| 跨功能影響       | 通過。會動到的共用層已逐檔列出：`components/ui/toast.tsx`、`features/app-shell/toast-store.ts`、`components/app-shell/types.ts`。依 `AGENTS.md` Dispatch，本單不和 #730 並行 | 0      |
| 可測試性         | 通過。重構一的新整合測試以固定時鐘斷言三個時間相等，並斷言整次只取一次時間；重構二、三以既有測試全過證明行為不變                                                             | 0      |
| 規格範圍         | 待釐清：視窗回焦重讀與 Esc 的不一致是行為修正，不在本單「畫面與行為不變」的範圍（D1、D2、D7）                                                                                | 1      |
| 任務設定驅動     | 通過。與任務類型無關                                                                                                                                                         | 0      |
| 測試集答案不外露 | 通過。沒有端點或 payload 變動                                                                                                                                                | 0      |

## 決議（Q）

無。

## 主 session 的裁定（D）

全部於 2026-12-09 由主 session 依維護者當晚的授權裁定，待維護者確認。維護者推翻任何一項時，依新答案回修。

| 編號 | 項目                                                         | 裁定                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 依據                                                                                                                                                                                                                                                                            | 回修                                                                    |
| :--- | :----------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------- |
| D1   | proposal 待定 1：使用者列表在視窗回焦時重讀，是否併進本單    | 不併進，另開 #1012（Bug，放 Todo，由維護者決定何時做）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | • 本單本文寫明「畫面與行為不變」，`AGENTS.md` §Pull Requests 也要求一張 PR 一個目的。<br>• `use-user-list.ts` 不在本單會呼叫或修改的程式路徑上；依 `AGENTS.md` §Required Behaviors（ADR-001 D2），路徑外的錯誤只回報並另開單。<br>• `sa` 查過，沒有合適的既有 open issue 可以併 | 無                                                                      |
| D2   | proposal 待定 2：回焦修正是否也包含兩個稽核抽屜              | 一併寫進 #1012，本單不改                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 和 D1 是同一條規則（07-02 Q12、`workspace-tabs` 的 MUST NOT），放在同一張單才是一個目的                                                                                                                                                                                         | 無                                                                      |
| D3   | proposal 待定 3：中性通知型別放哪裡                          | 放在 `frontend/src/components/ui/toast.tsx`，與 `ToastVariant`、`ToastPlacement` 同檔，型別名稱 `ToastNotice`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | • 依 F1：`features/admin`、`features/app-shell` 往下引用 `components/` 合法，`components/app-shell/` 也已經引用 `components/ui/toast`。<br>• 不放 `lib/`：`lib/` 不得引用上層，拿不到 `ToastVariant`。<br>• 同檔可以少開一個共用層檔案，也符合 F5「同一概念放一起」             | ui-ux：`ui-design.md` 的路徑改成同檔                                    |
| D4   | proposal 待定 4：`ShellNotice.variant` 改取自 `ToastVariant` | 改                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | sd 與 ui-ux 都查證過，四個值與順序完全一致，屬純型別收斂                                                                                                                                                                                                                        | 無                                                                      |
| D5   | proposal 待定 5：agent、skill、規則文件的同步範圍            | **改：**<br>• `docs/development/rules/backend-agent-rules.mdx` B13 的正例補上「同一次操作只取一次 `now`，同時用於資料列與稽核寫入」。<br>• `.claude/agents/backend-developer.md` 與 `.claude/agents/code-reviewer.md` 的 B13 項同步補一句。<br>• `docs/development/rules/frontend-agent-rules.mdx` 的 F5 補上「通知的中性型別只定義一次（`components/ui/toast.tsx` 的 `ToastNotice`），各處延伸它」。<br><br>**不改：**<br>• 稽核抽屜的共用狀態元件只有 `features/admin` 一個 feature 使用，依 F5 不算共用元件，不寫進規則。<br>• `.claude/agents/frontend-developer.md` 以規則文件為單一來源，不另寫。<br>• `.claude/agents/dba.md`、`ui-ux.md`、`acceptance-verifier.md` 與 `.claude/skills/` 都不改 | sa 的盤點；本單本文要求在 PR 說明寫出評估結論                                                                                                                                                                                                                                   | planner 在 tasks 排給 `technical-writer`；PR 說明逐項寫出改與不改的理由 |
| D6   | proposal 待定 6：重構一的追溯與驗收                          | Scenario 的來源引用 backend-agent-rules B13，不引規格頁                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 測試照 system-design 的要點寫：<br>• 用固定時鐘，斷言 `audit_events.occurred_at`、被改那一格的 `updated_at`、版本列的 `updated_at` 三者相等；<br>• 改動前先跑，確認這則測試會失敗；<br>• 沒有差異的儲存不寫稽核；<br>• 整次儲存只取一次時間                                     | 無                                                                      |
| D7   | proposal 待定 7：兩個抽屜的 Esc 處理不一致                   | 本單不改，記錄為既有差異，回報維護者                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | • 在抽屜裡按 Esc：角色設定那邊，錯誤通知蓋在上面時，第一次 Esc 會被通知攔走；使用者管理那邊仍會直接關掉抽屜。<br>• 規格 06-02 沒有寫到這個情形，把它改一致屬於行為變更，不在純重構範圍                                                                                          | 無                                                                      |
| D8   | proposal 待定 8：`ToastEntry` 是否一併收斂                   | 不擴大，只動本單列出的三份                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 本單本文只列三份平行定義；`ToastEntry` 是 toast store 內部的形狀                                                                                                                                                                                                                | 無                                                                      |

## 交給後續產出

- specs：
  - 只修改 `role-settings`，在「真的有變更的儲存寫一筆權限更新稽核事件」這條 requirement 補上可測的時間一致性，來源寫 B13。
  - `backend-code-boundaries`、`frontend-code-boundaries`、`workspace-tabs`、`user-management` 都不改，依 D1、D2、D5。
- design：
  - 照 D3 寫中性通知型別的位置與名稱。
  - 寫清楚兩個抽屜共用的只有載入中與讀取失敗兩塊。
- tasks：
  - 後端一組，TDD：先寫會失敗的時間一致性測試，再改 `role_settings.py`。
  - 前端兩組：抽出共用狀態元件；收斂通知型別。
  - 文件一組給 `technical-writer`，範圍照 D5。
  - 每組都要寫驗證指令。前端要證明畫面與行為不變：既有測試全過，兩個抽屜的載入中與失敗畫面與 `main` 一致。
- PR 說明：
  - 寫出 D5 的評估結論。
  - 列出 D1、D2 另開的 #1012，以及 D7 回報的既有差異。

## 已修正（P）

無。D3 的回修交給原撰寫角色 `ui-ux`：把 `ui-design.md` 暫採的 `components/ui/toast-notice.ts` 改成同檔的 `components/ui/toast.tsx`。這項在 planner 寫 specs、design、tasks 之前完成。
