# Design

## Context

流程專用檔案靠相對匯入協作，頁面透過功能公開入口組合畫面。依 [system-design.md](system-design.md) §搬移矩陣，每個檔案有單一落點，可沿同一份映射核對來源、測試收集及現行引用。遷移目的見 [proposal.md](proposal.md)。

## Goals / Non-Goals

**Goals**

- 同一流程的元件、hooks、測試、專用 helper 及資源一起歸位。驗證跨流程共用狀態仍由原有功能階層提供。
- 以完整案例、Scenario 及公開匯出比對驗證遷移，並同步實際指向搬移檔案的現行引用。

**Non-Goals**

- `system-analysis.md` §範圍界定這次遷移。產品畫面與對外契約以 `ui-design.md` 和 `api-contract.md` 的現況為準。

## Decisions

### D1 流程檔同放並維持既有匯入方向

依 `system-design.md` §搬移矩陣，用同一批次移動每組流程的程式、測試、helper 與資產。流程之間的依賴仍使用功能內部相對匯入。功能根 `index.ts` 只調整重匯出的來源路徑，沿用既有公開名稱與型別。流程內增加 barrel 會再增加一層公開面，與 F1 的入口約定衝突。

保留 `account-profile/use-profile-data.ts` 和 `frontend/src/app/profile-page.test.tsx` 的整頁職責。通知區塊隨測試移入 `notification-preferences/`，沿用 #886 的首次等待、局部重試及其他表單草稿。保留 `app-shell/route-declaration.ts` 同時供側欄與工作頁籤查詢的共用位置，並透過根入口維持開發健康頁的語系註冊。參照 `system-design.md` §路徑及行為邊界。

### D2 按原案例及匯出名稱驗證遷移

依 `system-design.md` §關鍵情境，用 Vitest 執行期展開的 `file` 和完整 `name` 比對排序多重集合。將新路徑依映射還原為原路徑，只用總數會掩蓋參數案例、遺漏或重複的差異。用 `scanTestTags` 比對 `key`、`location` 及映射後的 `file`，並比較格式檢查結果。五個公開入口獨立比對值與型別匯出，保留 `as` 所定義的對外名稱。

lint 驗證相依方向，TypeScript 檢查程式及測試引用，完整 Vitest 驗證現有行為。正式建置驗證登入流程的 SVG 資源解析，並沿用既有開發頁的建置邊界。依 `api-contract.md` 沿用既有契約，重新產生前端 API 產物並核對 Git 差異與狀態。

### D3 同一份映射同步現行文件

按 `system-design.md` §常駐文件異動，修正 `docs/diagrams/architecture/frontend-routes.mdx` 的現行程式位置，及 `.notecraft/components/frontend-route-to-api.tsx` 的登入、註冊 controller 和 view 測試四筆路徑。逐檔掃描設計系統「程式實作」與其他現行引用，依引用用途和既有落點判斷修正項目。歸檔證據記錄的是當時的交付位置。

## Risks / Trade-offs

- 相對匯入、mock 或靜態資產的路徑寫錯會造成載入或收集失敗。以完整收集、測試和正式建置檢查，並比較搬移前後的 Google SVG 內容。
- 整頁載入與局部重試分屬不同層。用既有頁面整合測試保護 #886，搭配搬移後的通知區塊測試及受影響 Playwright 旅程。

## Migration Plan

程式、測試、資產、公開入口與引用在同一個可建置單位交付，回滾時一併還原該提交。
