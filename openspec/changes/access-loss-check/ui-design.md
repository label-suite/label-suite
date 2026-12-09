# UI Design

本次無 UI 變更

理由：本單只把「是否已失去權限」的判斷（401，或 403 且 `PERMISSION_DENIED`；`403 CSRF_FAILED` 不算）收成 `frontend/src/api/api-error.ts` 的 `isAccessLoss`，判斷結果與重構前在所有輸入上相同（見 `system-design.md` 待決 3 的逐項核對）。不新增、不移除、不改動任何畫面、路由、控制項、文案或 token，也不動 `design/prototype/`。因此不寫頁面與路由、元件樹、版面對照等節，也沒有常駐文件異動（`frontend-routes.mdx` 不動）。

## 受影響的頁面與元件（供驗收對照，不是設計變更）

這些呼叫點只換判斷的來源。各頁的四種畫面狀態（loading、error、empty、無權限）與失去權限後的反應（無權限畫面、守門導頁、通知）全部維持現狀，規格 06-01、06-02、07-03、01-05 的 Scenario 與驗收標準一字不動。

| 頁面或元件                           | 呼叫點                                                              | 失去權限時的既有呈現（不變）                                          |
| :----------------------------------- | :------------------------------------------------------------------ | :-------------------------------------------------------------------- |
| 使用者管理（規格 06-01）             | `features/user-management/use-user-list.ts`、`user-error-notice.ts` | 內容區換成規格 07-03 的無權限畫面，或由守門導頁；寫入失敗時的通知照舊 |
| 稽核抽屜（規格 06-01）               | `features/audit-log/audit-log-sheet.tsx`                            | 抽屜內的無權限呈現與關閉後的反應照舊                                  |
| 角色設定（規格 06-02）               | `features/role-settings/use-role-matrix.ts`、`use-matrix-save.ts`   | 內容區無權限畫面、儲存失敗的通知與守門導頁照舊                        |
| 角色設定的操作紀錄抽屜（規格 06-02） | `features/role-settings/role-audit-log-sheet.tsx`                   | 抽屜內的無權限呈現照舊                                                |

## 驗收時要確認

- 上述四處在 401、403 `PERMISSION_DENIED` 時，畫面與重構前一致（無權限畫面、守門導頁、通知文案與位置不變）。
- 403 `CSRF_FAILED` 仍不被當成失去權限，各頁照原本的錯誤處理。
- 其他狀態（404、5xx、網路中斷、逾時）的 error 呈現不變。
- 不涉及個人設定頁（`account-profile/profile-query.ts` 由 #989 的實作單處理）。
- 不涉及遮蔽欄位與測試集答案；後台管理頁不顯示測試集資料。
