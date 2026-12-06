# Design

## Context

動機見 `proposal.md` §Why。技術現況已在 `system-design.md` §設計結論 › 後端已提供、本次照用 對過程式：每個錯誤外層都有 `traceId`，`apiFetch` 已把它放進 `ApiError.traceId`（非外層回應取 `X-Correlation-ID` 標頭，斷線、逾時、取消為 `null`）。斷點只在前端各處的 hook 把失敗化約成「哪一句」時丟掉了追蹤碼（`system-design.md` §前端的斷點與補法）。

限制：

- 後端、`openapi.json`、Orval 產物都不改（`api-contract.md` §端點總覽）
- 前端分層依 frontend-agent-rules F1：`components/` 不能 import `api/` 或 `features/`；`components/ui/` 不能 import `components/` 的組合元件
- 共用元件只能放 `frontend/src/components/`（F5），位置依 `ui-design.md` §元件樹
- 規格依據 07-01 Q25、Q26 與 S74～S82 在 PR #947，尚未合併（`clarification.md` §交給後續產出 › 合併順序）

## Goals / Non-Goals

**Goals:**

- 23 處用同一個共用元件畫追蹤碼那一行，行為與字面只定義一次（`specs/error-trace-display/spec.md`）
- 追蹤碼與說明句同生同滅，不出現只剩追蹤碼的中間狀態
- 所有讀進來的追蹤碼（回應標頭、導覽 state）都經同一道格式驗證（Hard Rule 9）
- 每條 07-01-S74～S82 都有標上 Scenario 編號的 Vitest 測試

**Non-Goals:**

- 不為 23 處既有的「哪一句」表示法另包一層共同型別（理由見 D3）
- 不改 `api/mutator.ts`、`ApiError` 的形狀、開發用健康檢查頁與 `features/system-health/`
- 不新增 S74～S82 的 Playwright 測試：clarification §檢查結論「可測試性」定為 Vitest 元件與整合測試覆蓋、瀏覽器對照由驗收補；Playwright 只修改因本次行為而失敗的既有斷言（D9）
- 不修正 `component-gallery` 主規格「十四個區塊」與實際 20 個區塊的既有落差（範圍外，見 §Risks）

## Decisions

### D1：取值與驗證放在 `api/api-error.ts`

`isTraceId(value)`（完全符合 `^[A-Za-z0-9-]{8,64}$`）與 `traceIdOf(error)`（是 `ApiError` 且 `traceId` 通過 `isTraceId` 才回值，否則 `null`）兩個同步純函式放 `frontend/src/api/api-error.ts`，由 `features/` 呼叫。依據 `system-design.md` §前端技術要點、§給使用者的介面說明。

- 替代方案 A：各處直接讀 `error.traceId`。否決：標頭值可能來自代理，沒有統一驗證；23 處各寫一次 `isApiError` 判斷
- 替代方案 B：在 `mutator.ts` 建 `ApiError` 時就驗證。否決：`api-contract.md` 與 `system-design.md` §前端技術要點 › 不改的 明列不動 `mutator.ts`；導覽 state 這條來源也不經過它

### D2：`TraceIdLine` 新建於 `frontend/src/components/trace-id-line.tsx`

只收 `traceId: string | null`；`null` 或空字串不畫。內含文字段、`Button`（`neutral-outline`、`xs`、`type="button"`）與視覺隱藏的 status 朗讀區。依據 `ui-design.md` §元件樹 › 共用元件 `TraceIdLine`、`system-design.md` §沿用與新增。

- 替代方案 A：放 `components/ui/`。否決：它組合了按鈕、文案與複製行為，不是 shadcn 原語，與 `components/blocked-screen.tsx` 同層（ui-design 已定）
- 替代方案 B：放 `features/auth/`。否決：被 `auth`、`account-profile`、`admin` 三個 feature 共用，F1 不允許 feature 互相 import

### D3：追蹤碼與句子放在同一個 state 值

各處在選中通用句子的那個分支，同一次狀態更新存 `traceIdOf(error)`；其他分支存 `null`。查詢錯誤直接從 query 的 `error` 取，不另存。依據 `system-design.md` §23 處的傳遞路徑、§前端技術要點 › 一致性。

- 替代方案 A：每處另開一個 `useState<string | null>`。否決：句子清掉而追蹤碼還在的中間狀態要另外同步
- 替代方案 B：新增共同載體型別包住所有「哪一句」。否決：各處表示法（布林、字串鍵、結果列舉、查詢聯集）差異大，要同時改 23 處的比較與渲染，換不到額外保證（`system-design.md` §沿用與新增 最後一列）

主 session 決定（2026-12-06，apply 期間發現的規劃缺陷）：有「重試」的檢查連結畫面（#6、#7、#9）在重試進行中，上一次的說明與追蹤碼一起留在畫面上，新結果回來才一起換掉，不在重試開始時清除；依 `ui-design.md` §畫面狀態 loading 列與 §版面與控制項對照（重試中「複製」仍可按）。

### D4：四種呈現容器各多一個選填屬性；`Toast` 用節點插槽

`FormErrorBanner`、`OneTimeLinkRetryPanel`、`FieldMessage` 多 `traceId`；直接用 `Alert` 的四處（#11、#18／#19、#20、#21）在 `AlertDescription` 左欄放 `TraceIdLine`；`Toast` 多一個選填的 `trace` 節點插槽，由 `components/app-shell/shell-main.tsx` 放入 `TraceIdLine`；在追蹤碼那一行按下指標時不啟動 Toast 的滑動關閉，讓使用者能拖曳選取追蹤碼。`ToastRequest`（`features/app-shell/toast-store.ts`）、`ShellNotice`（`components/app-shell/types.ts`）、`AdminNotice`（`features/admin/notice.ts`）各多一個**選填**的 `traceId?: string | null`：其他呼叫端（`app/workspace-tabs/tab-effects.ts`、`features/admin/user-management/user-action-notices.ts`、`features/account-profile/` 的通知呼叫）不必改；不帶追蹤碼的分支不寫這個鍵，既有以 `toEqual` 比對整個提示物件的測試因此不變。依據 `ui-design.md` §四種呈現怎麼放這一行 A～D、`system-design.md` §分層與類別。

- 替代方案：`toast.tsx` 直接 import `TraceIdLine`。否決：`components/ui/` 不 import `components/` 的組合元件（F1）

### D5：跨畫面帶值（#3、#4、#19）

登入狀態快取的 `signedOut` 與兩種導覽 state 各多一個 `traceId`；寫入時 `null` 就不寫鍵。讀的一側只在說明本身是通用說明時讀它（登入頁 `loginNotice === "unavailable"`、個人設定頁 `googleLinkUnavailable === true`），否則一律當作 `null`，因為導覽 state 可被竄改成「非通用說明加上合格追蹤碼」；讀到的值再經 `isTraceId` 驗證，不合格當作 `null`；顯示一律以 React 文字節點輸出。`completeLink` 的 401 路徑 `backToLogin(exit, session.notice)` 也要帶 `session.traceId`。依據 `system-design.md` §前端的斷點與補法 第 2 列、§23 處的傳遞路徑 說明第 3、4 點；`clarification.md` §交給後續產出「跨畫面帶值」。

- 替代方案：把追蹤碼放進網址查詢參數。否決：網址會被分享與記錄，且 ui-design §資料來源 定不放 URL

### D6：複製與剪貼簿不允許時的退路

`navigator.clipboard.writeText` 成功 → 可見字「已複製」、status 區念「已複製」，2000ms 後還原；拒絕或 API 不存在 → 以 Selection API 選取追蹤碼那個元素，不顯示、不朗讀任何訊息。計時器在卸載與 `traceId` 改變時清掉（F3）。按鈕的可存取名稱固定「複製追蹤碼」，可見字不進無障礙樹。依據 `system-design.md` §Scenario: 複製追蹤碼、§Scenario: 剪貼簿不允許寫入；`ui-design.md` §元件樹、§無障礙；proposal 的 T2 與朗讀決定。

- 替代方案：用已淘汰的 `document.execCommand("copy")` 當退路。否決：規格 07-01 §邊界情況 定的是「選取文字讓使用者自己複製」

### D7：觸發條件不看狀態碼

是否附上只看「該分支選的是通用句子」與「`traceIdOf` 不是 `null`」；#23（`ACCOUNT_SETUP_MAIL_FAILED`）依核可的 23 處範圍明列納入，是唯一的例外（spec Requirement「設定密碼信寄送失敗的提示是例外」）。使用者管理頁的 `VALIDATION_FAILED` 在新增與編輯時是表單自己的句子（`form.invalid`），不附；停用、啟用、重發時走 `unexpected()` 的通用提示，依 T1 附上；`ACCOUNT_SETUP_NOT_PENDING` 不附。依據 `system-design.md` §23 處的傳遞路徑 說明第 1 點；`clarification.md` §交給後續產出「T1 的寫法」。

### D8：儀表板只改註解與主規格 Scenario

`features/dashboard/dashboard-load-error.tsx` 的元件說明改寫成「接上真的資料來源後，改用共用的追蹤碼那一行」，元件行為與既有測試斷言不變。依據 `system-design.md` §23 處的傳遞路徑 說明最後一點；維護者裁定 D3。

### D9：測試的層與位置

- unit：`frontend/src/api/api-error.test.ts`（`isTraceId`、`traceIdOf`）、`frontend/src/components/trace-id-line.test.tsx`（自行 stub `navigator.clipboard` 成功與拒絕、刪除 clipboard，假時鐘驗 2000ms，S76、S77、S82）
- integration：各處既有的 Vitest＋RTL＋MSW 測試補「有追蹤碼」與「斷線或逾時」兩案，與 07-01 Scenario 編號標在測試名稱（`[07-01-S74]` 等）；沿用 `frontend/src/test/*-fixtures.ts` 已有的 `traceId`（`session-fixtures.ts` 只有 MSW handler，不需要改；改到 `SessionState` 形狀的既有字面斷言在 tasks 3.1 逐一列出）
- e2e：只修改既有斷言，由 acceptance-verifier 在驗收時改（frontend-developer 的角色定義不含根目錄 `e2e/`，`rules.tasks` 的角色標記也只有四個實作角色，所以列在 tasks 的 Workflow follow-up）。`e2e/shared/api-stubs.ts` 的 `errorEnvelope` 帶 `traceId: "e2e-stub"`（符合格式），用 `toHaveText` 比對整個錯誤橫幅的既有案例會多出追蹤碼那一行，要改成比對說明句並斷言那一行；`[07-01-S69]` 改為斷言顯示追蹤碼；`e2e/system-health/dev-gallery.spec.ts` 的目錄連結數 20 改 21。另外兩條以 `scrollWidth` 判定的 Scenario（`error-trace-display`「長追蹤碼完整顯示且不撐破版面」、`component-gallery`「長追蹤碼樣本不撐破版面」）jsdom 量不到版面，由 acceptance-verifier 寫成標上 Scenario 名稱的 Playwright 測試
- 依據 testing-agent-rules T1（三層位置）、`system-design.md` §前端技術要點 › 測試前提

### D10：元件展示頁新增「追蹤碼」一節

新檔 `frontend/src/pages/dev-gallery/trace-id-section.tsx`，樣本值 `traceIdSampleValues`（`banner`、`block`、`field`、`toast`、`longId`）與示意追蹤碼宣告在 `variant-catalog.ts`，`gallerySections` 在 `blocked` 與 `tokens` 之間加 `trace-id`。依據 `ui-design.md` §元件展示頁；`docs/diagrams/architecture/frontend-routes.mdx` §元件展示頁 已由 ui-ux 先寫好，實作後校正。

## Risks / Trade-offs

- [既有測試以整段文字比對錯誤區塊，加上這一行後失敗] → tasks 列出已知要改的檔；每個前端群組跑完整 `pnpm --filter frontend test`，e2e 群組跑受影響的 spec 檔
- [導覽 state 可被使用者竄改，注入字串或 HTML] → D5 讀取側一律 `isTraceId`；只以文字節點輸出；spec 有負向 Scenario「帶過去的追蹤碼格式不合時當作沒有」
- [說明句消失而追蹤碼殘留] → D3 同一個 state 值；各處測試驗「句子清掉時那一行也消失」
- [錯誤提示裡拖曳選取追蹤碼時，提示被滑動手勢關掉] → D4 在追蹤碼那一行按下指標時不啟動滑動關閉，tasks 2.3 附測試；`ui-design.md` §版面與控制項對照 D 手機列第 3 點由 acceptance 以 Playwright 再驗
- [01-02-S51 已有帳號的 Email 看不出差別] → 兩種情況的追蹤碼都是各自隨機產生，不構成差別（`system-design.md` §權限檢查點）
- [核可的 artifact 在規劃中無法開啟，按鈕變體依 decisions 檔描述選定（ui-design 待決 3）] → frontend-developer 交付前與 artifact 對一次；不同時以 artifact 為準並回報
- [`component-gallery` 主規格「展示頁列出每個宣告的項目」「目錄依網址錨點標示目前區塊」寫十四個區塊，程式已有 20 個] → 既有落差，本次的 ADDED Requirement 不寫總數，只寫新區塊的位置；落差列在 tasks 的 Workflow follow-up 回報主 session 另案處理，不在本 change 修
- [PR #947 未合併時本 change 先合併，openspec 會指向 `main` 上不存在的 07-01 條文；`pnpm check:scenarios --page 07-01` 在本分支也讀不到 S74～S82] → tasks 9.1 以「PR #947 已合併、且 `origin/main` 已併進本分支」為前提，Workflow follow-up 列合併順序檢查

## Migration Plan

- 沒有資料表、migration 或後端異動，不需要 Alembic
- 部署：前端靜態資源隨版本更新；後端照舊
- 合併順序：PR #947（規格 07-01 Q25、Q26、S74～S82）先合併，本 change 的 PR 後合併
- 回滾：revert 本 change 的 PR 即回到「不顯示追蹤碼」；後端與資料不受影響。回滾後 `app-shell-sidebar`、`dashboard` 主規格要隨同 revert 回到原條文

## Open Questions

無。ui-design 待決 3（與 artifact 對照按鈕外觀）由 frontend-developer 在實作時對照，不影響 specs 與 tasks 的拆分。
