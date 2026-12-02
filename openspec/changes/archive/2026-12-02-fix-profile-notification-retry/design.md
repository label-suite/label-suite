# Design

## Context

`useProfileData` 彙整個人資料、通知偏好與登入選項的查詢結果，`ProfilePage` 依結果呈現整頁骨架、整頁錯誤或各區塊。通知沒有可用資料時，重新讀取會再次進入 `isPending`，現行整頁判斷因此使表單卸載。原因與影響見 [proposal.md](proposal.md)。

## Goals / Non-Goals

**Goals**

- 由現有因應查詢結果的兩層狀態表示首次載入與局部重試，讓表單維持自身的草稿和控制項狀態。
- 在整頁整合測試中控制讀取時序，覆蓋首次尚未回應和首次已回覆錯誤後的重試。

**Non-Goals**

- `api-contract.md` 記錄 API 沿用現行契約。`system-design.md` §常駐文件異動、§資料模型異動定義本次適用範圍。

## Decisions

### D1 整頁等待通知的第一次查詢結果

在 `frontend/src/features/account-profile/use-profile-data.ts` 讓整頁骨架只等待尚無成功或失敗結果的通知查詢。使用既有查詢的 `isPending` 與 `isFetched` 區分首次等待和無資料重試。只以 `isPending` 判斷會把兩個階段合併，完全移除通知的整頁等待則會提前顯示表單。查詢已回應過後，依現有 `preferencesState` 呈現通知的內容、錯誤或忙碌狀態。保留個人資料與部署選項的等待條件，以及現有整頁錯誤與登入失效分支。參照 `system-design.md` §分層與類別、§關鍵情境及 `ui-design.md` §資料來源、§畫面狀態。

### D2 沿用通知區塊和各表單的本機狀態

沿用 `ui-design.md` §元件樹所列的 `NotificationSection` 與其現有帶 `aria-busy` 的骨架容器。各表單在原有的元件階層中保持掛載，原有欄位和控制項繼續使用各自的草稿。把草稿移到全域狀態或編寫恢復流程均會增加另一處資料來源。參照 `system-design.md` §關鍵情境及 `ui-design.md` §無障礙。

### D3 控制整頁整合測試的回應時序

主責覆蓋為 `frontend/src/app/profile-page.test.tsx` 的 Vitest、Testing Library、MSW 整合測試。在通知 GET 的 MSW handler 控制回應，等到區塊進入忙碌並完成對其他區塊的斷言後才放行。立即回應會略過最容易卸載表單的等待期。先重現 `503` → 重試中使表單消失的紅燈，再確認 `200` 與再次 `503` 都保留草稿；另覆蓋其他第一次查詢已完成而通知尚未回應的首次骨架。測試標題與說明指向 [通知設定規格差異](specs/notification-preferences/spec.md) 及 `ui-design.md` §畫面狀態。驗收階段用 Playwright 重現同一狀態，依 `ui-design.md` §版面與控制項對照量測 1470 px 與 390 px 畫面並記入 `acceptance.md`。

## Risks / Trade-offs

- 通知快取已有可用資料時可能在背景更新。沿用目前 `preferencesState` 優先顯示資料的規則，局部骨架只用在缺少資料且請求進行中的狀態。
- 首次進入的通知 GET 可能比其他查詢慢。先讓其他 GET 回應並暫扣通知回應，確認整頁骨架仍維持到通知首次回應。
- 錯誤回應可能快於測試觀察。以可釋放的回應控制同步測試，各分支完成後檢查同一通知區塊、完整聯絡方式及可操作控制項。

## Migration Plan

隨前端部署發佈。回滾時還原本次前端版本即可，資料庫及持久化資料維持現有格式。
