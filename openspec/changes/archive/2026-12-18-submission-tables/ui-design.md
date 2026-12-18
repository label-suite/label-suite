# UI Design

本次無 UI 變更。

理由：本單是後端共用基礎建設（作業資料表、遷移、成員失效交接處理器、作業數讀取來源），不新增頁面、路由、元件、文案或狀態；`design/system/` 與 `design/prototype/` 都不需要異動。

## 附註：既有停用、移除確認視窗的作業數

成員管理的停用、移除確認視窗（規格 03-03，#766 已實作）已經從 API 讀作業數；本單只把數字來源換成真的，視窗本身不變。逐項核對如下：

- 數字來源：確認視窗的內文由試算結果 `impact`（`openAnnotations`、`pendingReviews`、`annotatorShortfall`、`reviewerShortfall`）組成；呼叫點在 `frontend/src/features/task-management/task-detail/members/member-list-panel.tsx:130`，介面定義在 `use-member-actions.ts:58`。
- 標記員的作業數：`member-action-copy.ts:63` 在 `open > 0` 時才加「{{count}} 筆還沒送出的作業會改為未指派，草稿一併作廢。」（`taskDetail.json` zh-TW `members.dialog.annotatorOpen`，見 `frontend/src/lib/i18n/locales/zh-TW/taskDetail.json:459`）。
- 審核員的待審數：`member-action-copy.ts:72`（停用）與 `:78`（移除）在 `pending > 0` 時才加「{{count}} 筆待審…」（zh-TW `reviewerPendingDisable`、`reviewerPendingRemove`，見 `taskDetail.json:463`、`:465`）。
- 數字為 0 時的呈現：整句不出現，內文只剩既有的固定句。這個分支在數字全為 0 的現況（後端 `backend/app/modules/task/service/workload.py` 的 `NoWorkRecorded`）已經在跑，數字變真之後不需要新分支。
- 呈現位置：內文段落在 `member-action-dialog.tsx:77`，警示列在 `:79-83`；本單不改這兩處。
- 新增控制項：無。確認與取消兩顆按鈕、Esc 與點外側的行為都不變。
- 新增文案：無。`annotatorOpen`、`reviewerPendingDisable`、`reviewerPendingRemove` 三句在 zh-TW 與 en 都已存在。
- 新增狀態：無。試算失敗的 `members.notices.impactFailed`（zh-TW `taskDetail.json:481`）已經涵蓋「讀不到數字」，不新增。
- 邀請（invitation）列不經過試算，固定用 `NO_IMPACT`（`member-list-panel.tsx:22-27`），本單不影響。

結論：確認視窗不需要新增文案或狀態，因此沒有待決問題。
