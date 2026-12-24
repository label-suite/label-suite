# Proposal

## Why

成員清單的順序固定是專案負責人在前、再依加入時間。成員多的時候，專案負責人很難照姓名找人，也看不出誰的待審最多。

規格 03-03 已寫定四欄可以排序（#1366、Q126、Q127），共用的元件（#1369）與後端排序（#1370）也做好了。這是同一套做法的第三張，接在 #1371、#1372 之後。

## What Changes

- **表頭排序**：姓名、審核負荷、加入時間、最後活動可以排序，手機另有一顆排序按鈕。預設不變：加入時間舊到新。沒有篩選。
- **專案負責人**固定在最前面，不論怎麼排。
- **怎麼比**：姓名比那一列顯示的字，還沒接受的邀請用 Email；審核負荷比待審筆數；沒有值的列都在最後。
- **不外流**：從順序看不出受邀的 Email 有沒有帳號，也看不出已刪除的帳號原本是誰。
- **網址**：多一個 `mm_sort`。預設不寫，無效的拿掉，不留瀏覽紀錄。
- **輪流分派**照舊用固定順序，和畫面的排序無關。
- **API**：`getTaskMemberOverview` 多一個可以省略的 `sort`，八個值以外回 `422`。整個回應改成同一刻的資料。

沒有 **BREAKING**、migration、新端點或新錯誤碼；誰看得到成員清單不變。

### 不在這次範圍

| 項目                               | 由誰接手                     |
| :--------------------------------- | :--------------------------- |
| 待審與已完成的真實數字             | #1327（合併佇列）            |
| 任務列表、使用者管理的排序         | #1371、#1372                 |
| 標記進度、標記結果、工時紀錄的排序 | #1258、#771                  |
| 共用元件與排序規則本身             | 不改，已由 #1369、#1370 完成 |

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `task-members`：四條 MODIFIED。「讀取成員管理一次回成員清單、審核指派與邀請可用與否」多 `sort` 與順序；「成員清單的頁碼記在網址的 mm_page 與 mm_limit」加 `mm_sort`；「成員管理分頁由上而下是加入成員、成員清單與審核指派」多表頭排序；「成員管理的載入中、載入失敗與沒有未儲存變更」加換排序時失敗的焦點。另新增「成員清單依看得到的內容排序」「手機的成員清單有排序按鈕」。
- `task-detail`：「審核員直連成員管理時導回概覽並改寫網址」把 `mm_sort` 一起拿掉。
- `task-publication`：「正式標記取全部剩餘樣本並輪流指派」寫明用固定順序。

`list-controls`、`list-sorting`、`page-url-params` 照用，不改。

## Impact

- **後端**：`backend/app/modules/task/` 的 `router/members.py`、`schemas/members.py`、`service/member_reads.py`、`repository/memberships.py`，新增 `service/member_list_order.py`；`openapi.json`。
- **前端**：`task-detail/members/`、`task-detail/use-task-detail-params.ts`、`frontend/src/lib/`（把 #1372 的焦點做法移成共用）、產生的 API 用戶端。
- **文件**：`backend-modules.mdx`、`frontend-routes.mdx`。
- **其他單**：#1327 先合併，兩張都改 `member_reads.py`、成員清單的測試與 E2E、`task-members` 主規格（不同條）、`backend-modules.mdx`、`scenario-ledger.json`。#1371、#1372 也先合併，重疊在文件與產生的檔案。
- **測試集答案**：回應沒有標記資料；審核員與標記員讀不到。

## 需求來源

- Issue #1373
- 規格 03-03 §成員管理 第 12、16、20、29、32、33 條、§網址與畫面狀態同步 第 1、2、6、9 條、§試標回合與修訂紀錄 第 17 條、§卡控機制、§邊界情況、Q113、Q116、Q126、Q127
- 規格 03-03 S471～S483；規格 03-01 §表頭排序
- system-analysis 待決問題 1、2（clarification T2、T4）
