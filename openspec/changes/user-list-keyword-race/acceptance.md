## 驗收：user-list-keyword-race

結論：通過

驗收日期 2026-12-07，issue #952，PR #971，分支 `fix/user-list-keyword-race`，驗收的 HEAD 為 `b7a5d5e3`。這是只動前端的缺陷修正：沒有 API、資料表、`docs/specs/`、PRD、prototype、常駐文件異動（`git diff` 對 merge-base 在 `backend/`、`docs/specs/`、`openspec/specs/`、`design/` 為空）。

### Scenario 結果

spec delta 只有 `user-management` 的兩個 MODIFIED Requirement，共 14 個 Scenario（7 個既有、7 個新增）。測試檔簡寫：`UL` = `frontend/src/features/admin/user-management/user-list.test.tsx`，`HK` = 同目錄的 `use-user-list-params.test.tsx`，`BE` = `backend/tests/integration/account/test_user_list.py`，`E2E` = `e2e/admin/`。

| Scenario                               | 對應的規格書驗收標準                            | 證據                                                                                      | 結果 |
| :------------------------------------- | :---------------------------------------------- | :---------------------------------------------------------------------------------------- | :--- |
| 不分大小寫的部分比對                   | 06-01-S10                                       | `UL:183` `[06-01-S10]`；`BE:206`                                                          | 通過 |
| 沒有符合的帳號                         | 06-01-S11                                       | `UL:242` `[06-01-S11]`；`BE:220`；`E2E user-management.spec.ts` 四種狀態旅程              | 通過 |
| 關鍵字中的萬用字元當一般字元           | 06-01 §帳號列表 第 1 條（後端行為，無獨立編號） | `BE:241`                                                                                  | 通過 |
| 搜尋比對不到已刪除的帳號               | 06-01-S84                                       | `UL:748` `[06-01-S84]`；`E2E account-deletion-acceptance.spec.ts` S83 S84 旅程            | 通過 |
| 待套用期間清空關鍵字後切換狀態（新）   | 06-01-S13、S84 的交錯情境；第 1、2、5 條        | `UL:271`；`HK` 狀態案例；`E2E account-deletion.spec.ts` `[06-01-S64]` 旅程；瀏覽器重現 J1 | 通過 |
| 待套用期間清空關鍵字後切換角色（新）   | 06-01-S12 的交錯情境                            | `UL:298`；`HK` 角色案例；瀏覽器重現 J2                                                    | 通過 |
| 待套用期間輸入新關鍵字後切換篩選（新） | 06-01-S10、S13 的交錯情境                       | `UL:325`；瀏覽器重現 J5                                                                   | 通過 |
| 待套用期間按清除篩選（新）             | 06-01-S11 與第 5 條                             | `UL:350`；`HK` 清除篩選案例；瀏覽器重現 J6                                                | 通過 |
| 外部改變關鍵字時搜尋框跟著網址（新）   | 第 1 條與既有行為（不倒退防線）                 | `UL:381`（修正前即綠，保留為防線）                                                        | 通過 |
| 換到第 2 頁                            | 06-01-S14                                       | `UL:404` `[06-01-S14]`；`BE:291`                                                          | 通過 |
| 改為每頁 50 筆                         | 06-01-S15                                       | `UL:430` `[06-01-S15]`；`BE:309`                                                          | 通過 |
| 每頁筆數超過上限                       | 06-01 §帳號列表 第 6 條與 API 邊界              | `BE`（`limit` 101 的 422 案例，同檔 37 個全綠）                                           | 通過 |
| 待套用期間清空關鍵字後改每頁筆數（新） | 06-01-S15 的交錯情境                            | `UL:451`；`HK` 每頁筆數案例；瀏覽器重現 J3                                                | 通過 |
| 待套用期間輸入新關鍵字後換頁（新）     | 06-01-S14 的交錯情境                            | `UL:478`；`HK` 換頁與 `setPage(1)` 案例；瀏覽器重現 J4                                    | 通過 |

表中 14 列與 delta 的 14 個 Scenario 一一對應，每個 Scenario 都有至少一個通過的測試，沒有未對應的 Scenario。額外行為：無（修正後 `use-user-list-params.ts` 在延遲內關鍵字已等於網址 `q` 時自動作廢延遲，所以篩選或換頁寫入後到點不再多送一次查詢，已由 `UL:325`、`UL:478` 斷言「只多一筆」涵蓋）。

### 規格頁驗收標準覆蓋

本張直接涵蓋 `docs/specs/06-admin/01-user-management.mdx` §帳號列表 的 S09–S15 與關鍵字相關的 S84，以及第 1–6 條規則的交錯情境。沒有從其他規格頁接手的 Scenario，`clarification.md`「移出本次的驗收標準」為「無」。

| 原規格頁 | 驗收標準（ID 與 Scenario 名稱）                                                              | 去處   | 本次驗到哪裡、證據與移交來源                                                                                                        |
| :------- | :------------------------------------------------------------------------------------------- | :----- | :---------------------------------------------------------------------------------------------------------------------------------- |
| 06-01    | S09 列出所有帳號                                                                             | 已驗證 | `UL:118`、`BE`；全套 frontend 測試與 admin e2e 綠；無移交                                                                           |
| 06-01    | S10 不分大小寫的部分比對                                                                     | 已驗證 | `UL:183`、`BE:206`；新增交錯案例 `UL:325`                                                                                           |
| 06-01    | S11 沒有符合的帳號                                                                           | 已驗證 | `UL:242`、`BE:220`；新增「待套用期間按清除篩選」`UL:350`                                                                            |
| 06-01    | S12 只看系統管理員                                                                           | 已驗證 | `UL:201`；新增交錯案例 `UL:298`                                                                                                     |
| 06-01    | S13 只看停用的帳號                                                                           | 已驗證 | `UL:221`；新增交錯案例 `UL:271`                                                                                                     |
| 06-01    | S14 換到第 2 頁                                                                              | 已驗證 | `UL:404`、`BE:291`；新增交錯案例 `UL:478`                                                                                           |
| 06-01    | S15 改為每頁 50 筆                                                                           | 已驗證 | `UL:430`、`BE:309`；新增交錯案例 `UL:451`                                                                                           |
| 06-01    | S82 只看已刪除的帳號、S83 沒有已刪除的帳號、S84 搜尋比對不到已刪除的帳號                     | 已驗證 | `UL:713`、`UL:733`、`UL:748`；e2e `account-deletion-acceptance.spec.ts` S83 S84；`[06-01-S64]` 旅程改為清空後立即切換「已刪除」仍綠 |
| 06-01    | 規則：第 5 條「清除篩選」清空關鍵字與兩個篩選；第 6 條換頁或切換每頁筆數保留目前關鍵字與篩選 | 已驗證 | `UL:350`、`UL:451`、`UL:478`、`HK` 的 `setPage`／`setLimit`／`clearFilters` 案例，加瀏覽器 J1–J6                                    |

沒有「部分驗證 → #N」與「clarification 移出 → #N」，也沒有要寫入 `scenario-ledger.json` 的移交（確認過：本單沒有接手項，也沒有留下待驗範圍）。

### Decision Table

觸發發生在「已套用關鍵字（或搜尋框有待套用文字）、300 ms 延遲未到」時。頁面只有系統管理員能到達，平台成員與未登入者的存取由既有 S03、S04、S06 管（本次未動，admin e2e 全綠）。任務成員身分不適用。

| 系統角色   | 動作                                       | 資料／輸入狀態                                   | 預期（搜尋框／網址／查詢）                                                | 驗證方式                            | 結果 |
| :--------- | :----------------------------------------- | :----------------------------------------------- | :------------------------------------------------------------------------ | :---------------------------------- | :--- |
| 系統管理員 | 切換狀態為已刪除                           | 已套用 `q=old`，清空（空字串）                   | 框空；網址 `status=deleted`、無 `q`；查詢一次、無 `q`；延遲後仍空         | `UL:271`、瀏覽器 J1                 | 通過 |
| 系統管理員 | 切換角色                                   | 同上，清空                                       | `role=super_admin`、無 `q`、一次查詢                                      | `UL:298`、J2                        | 通過 |
| 系統管理員 | 改每頁 50 筆                               | 同上，清空                                       | `limit=50`、`offset=0`、無 `q`                                            | `UL:451`、J3                        | 通過 |
| 系統管理員 | 換第 2 頁                                  | 框改成新文字（有效值）                           | `q=新文字`、`offset=20`、一次查詢                                         | `UL:478`、J4                        | 通過 |
| 系統管理員 | 切換狀態為停用                             | 框改成「new」                                    | `q=new&status=inactive`、一次查詢，延遲到點不重複                         | `UL:325`、J5                        | 通過 |
| 系統管理員 | 清除篩選                                   | 已有角色、每頁 50、無符合的關鍵字；框輸入「new」 | 框空、無 `q`／`role`／`status`、`limit=50` 保留、`offset=0`、無舊文字查詢 | `UL:350`、J6                        | 通過 |
| 系統管理員 | 瀏覽器上一頁使 `q` 改變                    | 框有待套用文字                                   | 框顯示網址的 `q`，待套用作廢，不寫回                                      | `UL:381`                            | 通過 |
| 系統管理員 | 延遲內連續輸入再變更條件（邊界：空白修剪） | 框只有空白                                       | 修剪後視為空，不帶 `q`                                                    | `HK:96`（`[06-01-S10]` 修剪後套用） | 通過 |
| 系統管理員 | 無篩選、無關鍵字，只切換狀態（基準）       | 無待套用                                         | 一次查詢                                                                  | 瀏覽器基準（見下）                  | 通過 |

### 瀏覽器重現（Playwright，真實後端）

環境：SQLite 後端 `http://localhost:8010`、前端 `http://localhost:5183`（埠與主 repo 的 5173／8000 分開，沒有碰 5432 與 6379；後端的 `REDIS_URL` 由 e2e 設定指向關閉的埠）。用另寫的暫時 spec（沒有提交，副本在 `/private/tmp/claude-501/-Users-mandy610425-project-label-suite-oss/06c86cc0-619f-464f-88ff-58192a17dc21/scratchpad/zz-keyword-race.acceptance.spec.ts`）：建立 22 筆同前綴帳號以便分頁，系統管理員真實登入，監聽 `GET /api/v1/users` 的 request、`requestfailed`、console error 與 pageerror，每個動作之後立刻與 800 ms 後各記一次搜尋框文字與網址。

先以修正後的程式碼的正式建置（`vite build` 後 `vite preview`）執行，因為 dev server 會因 React StrictMode 把每個查詢送出兩次（第二次讓第一次 `ERR_ABORTED`），這在沒有關鍵字的基準操作也會出現（`?status=deleted` 兩筆 REQ、一筆 FAILED、一筆 FIN），與本修正無關，所以請求次數以正式建置計。

| 旅程              | 動作                                                               | 立即與 800 ms 後的搜尋框／網址                                | 動作期間送出的列表請求                           | 結果 |
| :---------------- | :----------------------------------------------------------------- | :------------------------------------------------------------ | :----------------------------------------------- | :--- |
| J1 狀態           | 套用關鍵字，清空後立刻切到已刪除                                   | 框 `""`／`?status=deleted`，兩次相同                          | 1 筆：`?status=deleted&limit=20&offset=0`        | 通過 |
| J2 角色           | 清空後立刻切到系統管理員                                           | 框 `""`／`?role=super_admin`，兩次相同                        | 1 筆：`?role=super_admin&limit=20&offset=0`      | 通過 |
| J3 每頁筆數       | 清空後立刻改 50                                                    | 框 `""`／`?limit=50`，兩次相同                                | 1 筆：`?limit=50&offset=0`                       | 通過 |
| J4 換頁           | 框改成「前綴-」後立刻換第 2 頁                                     | 框 `kwr…-`／`?q=kwr…-&offset=20`，兩次相同                    | 1 筆：`?q=kwr…-&limit=20&offset=20`              | 通過 |
| J5 新關鍵字加篩選 | 框輸入「new」後立刻切到停用                                        | 框 `new`／`?q=new&status=inactive`，兩次相同                  | 1 筆：`?q=new&status=inactive&limit=20&offset=0` | 通過 |
| J6 清除篩選       | 每頁 50、角色平台成員、無符合關鍵字，框輸入「new」後立刻按清除篩選 | 框 `""`／`?limit=50`，兩次相同                                | 1 筆：`?limit=50&offset=0`                       | 通過 |
| 全程              | 登入完成後的失敗請求、console error、pageerror                     | 0 筆（登入前的 401 屬進入頁面的既有現象，監聽改在登入後掛上） | —                                                | 通過 |

結果：8 passed（含 setup）。六個旅程每一個都是「一次動作、一筆查詢、查詢沒有舊的 `q`、搜尋框與網址在延遲到點後不變」。

修正前對照：把 `de4bee69`（只有測試、尚未修正）的 `frontend/` 另行建置並用同一份 spec 跑，J1 立刻失敗：動作後搜尋框回到舊關鍵字，網址為 `?q=kwr3e7030&status=deleted`（斷言 `Expected: not "kwr3e7030"`），確認原缺陷在真實瀏覽器中存在、修正後消失。J2 之後因旅程串接設定為 serial 而未執行，未對照。

### 畫面對照

本次無 UI 變更：`ui-design.md` 明寫沒有任何畫面、版面、控制項、文案、圖示或 token 的異動，不列版面與控制項對照；`git diff` 對 `design/`、`frontend/src/components/`、i18n 與樣式為空（frontend 變更只有 `use-user-list-params.ts`、`user-list-toolbar.tsx`、`user-management-view.tsx` 與測試）。因此沒有量測，也沒有與 prototype 的比對。使用者可見的互動行為已由上表的瀏覽器重現與元件測試驗證。

### API 驗收

本次無 API 變更：`api-contract.md` 寫明 `listUsers` 路徑、參數、回應、錯誤碼與授權不變，`openapi.json` 與 `frontend/src/api/generated/` 不需重產，`endpoint-authorization.mdx` 不動，所以沒有端點授權矩陣、遮蔽欄位與 payload 逐欄位核對要做。仍驗了：瀏覽器送出的 `GET /api/v1/users` 的 query 與 contract 一致（`q`、`role`、`status`、`limit`、`offset`），後端 `BE` 的 37 個案例全綠（SQLite）。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                | 結果                 |
| :----------------- | :---------------------------------------------------------------------------------------------------------------------- | :------------------- |
| 5 任務設定驅動     | 不涉任務類型：只動系統管理員帳號列表的查詢參數寫入，沒有任務輸入或輸出組合可換；`git diff` 沒有出現任務類型字樣         | 不適用（無涉及）     |
| 6 測試集答案不外露 | 該頁僅系統管理員可達，標記員到不了；本次沒有新增端點或欄位，列表 payload 不變，前端改動不讀取也不寫入任務或標準答案資料 | 通過（無新增暴露面） |

### DoD

| 項目                                                    | 指令與結果                                                                                                                                                      | 結果   |
| :------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----- |
| 後端 pytest                                             | 本次未動後端；只跑相關檔 `uv run pytest tests/integration/account/test_user_list.py -q`：37 passed（SQLite）                                                    | 通過   |
| 前端 lint                                               | `pnpm --filter frontend lint`：`eslint . --max-warnings 0`，結束碼 0                                                                                            | 通過   |
| 前端型別                                                | `pnpm --filter frontend typecheck`：`tsc -b`，無輸出                                                                                                            | 通過   |
| 前端測試                                                | `pnpm --filter frontend test`：141 files、2346 tests passed                                                                                                     | 通過   |
| 前端 build                                              | `pnpm --filter frontend build`：`built in 460ms`（只有既有的 chunk 大小警告）                                                                                   | 通過   |
| e2e                                                     | `E2E_BASE_URL=http://localhost:5183 E2E_API_URL=http://localhost:8010 pnpm --filter e2e exec playwright test admin/ --workers=2`：33 passed（含 `[06-01-S64]`） | 通過   |
| 場景覆蓋                                                | `pnpm check:scenarios --page 06-01`：90 scenarios、covered 88、exempt 2、unmatched 0、undetermined 0、0 finding                                                 | 通過   |
| openspec 驗證                                           | `openspec validate user-list-keyword-race --strict`：`Change 'user-list-keyword-race' is valid`                                                                 | 通過   |
| Alembic upgrade→downgrade→upgrade（SQLite、PostgreSQL） | 本次沒有 migration、沒有資料表異動，不適用；e2e 啟動時 `alembic upgrade head` 在 SQLite 成功。PostgreSQL 層沒有跑（未碰 localhost:5432，且無相關變更）          | 不適用 |
| openapi.json 無差異                                     | 無後端與 API 異動，不重匯出                                                                                                                                     | 不適用 |
| 動到 `docs/` 或 `scripts/`                              | 沒有，不跑 `check:specs`、`test:scripts` 與文件站建置                                                                                                           | 不適用 |
| 後端與前端能 build 並啟動                               | 前端 build 通過，e2e 的後端與 dev server、正式建置的 preview 都能啟動並回應                                                                                     | 通過   |
| 文件同步                                                | `tasks.md` 2.2 的 system-design classDiagram 差異由 `b7a5d5e3 docs: align keyword race artifacts with the implementation` 對齊；沒有 TBD 的主規格 Purpose 異動  | 通過   |

### 人工驗收步驟（留作紀錄）

1. **啟動**：在 worktree 根目錄 `cd /Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-952-user-list-keyword-race`；不設 `DATABASE_URL`（走 SQLite）。自動化旅程用 `E2E_BASE_URL=http://localhost:5183 E2E_API_URL=http://localhost:8010 pnpm --filter e2e exec playwright test admin/`，Playwright 會自行啟動後端（`http://localhost:8010`）、前端 dev server（`http://localhost:5183`）與信件 stub（`http://127.0.0.1:4319`）。要手動操作時另起：後端 `cd backend && uv run alembic upgrade head && uv run uvicorn app.main:create_app --factory --port 8000`，前端 `pnpm --filter frontend dev --port 5173`（`VITE_API_BASE_URL=http://localhost:8000`）；主 repo 若已占用 5173／8000，換成其他空的埠並同步 `CORS_ALLOWED_ORIGINS`。
2. **用什麼身分登入**：系統管理員。e2e 用輔助指令自建，Email 與密碼由 `e2e/shared/accounts.ts` 的 `createAccount({ role: "super_admin" })` 隨機產生；手動時用專案 Seeder 初始化指令建立的管理員帳號（密碼由初始化指令輸出）。
3. **要點開哪幾個畫面**：登入後開 `/admin/user-management`。先確保至少有 21 筆名稱含同一前綴的帳號（可用「新增使用者」建立）。
4. **每一步預期看到什麼**：
   - 搜尋框輸入前綴，等列表更新（網址出現 `q=前綴`）；清空搜尋框，**300 ms 內**把狀態改為「已刪除」。預期：搜尋框維持空白，網址只有 `status=deleted`（沒有 `q`），開發者工具 Network 只多一筆 `status=deleted&limit=20&offset=0`；等 1 秒後搜尋框仍空、網址不變。
   - 同上，改切換角色為「系統管理員」：網址 `role=super_admin`、無 `q`、一筆查詢。
   - 同上，改每頁顯示 50：網址 `limit=50`、無 `q`，回到第一頁。
   - 套用前綴後，搜尋框改成「前綴-」並立刻點分頁 2：網址 `q=前綴-` 且 `offset=20`，一筆查詢。
   - 搜尋框輸入「new」並立刻把狀態改為「停用」：網址 `q=new&status=inactive`，一筆查詢，到點後不再多送。
   - 先設角色與每頁 50，再搜尋 `zzznomatch` 得到空狀態；搜尋框輸入「new」並立刻按「清除篩選」：搜尋框空、網址只有 `limit=50`，之後沒有帶「new」的查詢。
5. **刻意要試的失敗路徑**：以平台成員身分開 `/admin/user-management`，預期仍被擋（本次未動，見 S04）；搜尋框待套用時按瀏覽器上一頁，預期搜尋框顯示網址上的 `q` 而不是剛輸入的文字。注意 dev server 因 StrictMode 會對每個查詢多送一筆被中止的請求，核對請求次數要看已完成的請求或用正式建置。
6. **收尾**：Playwright 的 SQLite 檔在 `e2e/test-results/` 底下，下次執行會清掉，不需手動清；手動啟動的後端與前端用 Ctrl+C 關掉。驗收用的暫時 spec 已移出 `e2e/`，worktree 沒有未提交檔案。

### 缺陷

無。

### 觀察

1. 開發模式（dev server）下列表請求因 React StrictMode 每次送出兩筆、其中一筆被中止（`net::ERR_ABORTED`）；沒有關鍵字的基準操作同樣如此，與本修正無關。因此 e2e 的「`requestfailed` 為零」若要在 dev server 上斷言，需排除這種配對的中止請求。範圍外，不擋這次。
2. `tasks.md` 1.1 與 specs delta 曾把「停用」寫成 `status=disabled`，實際值為 `inactive`，delta 現已是 `inactive`，`tasks.md` 1.3 有記錄；本驗收以 `inactive` 為準。

### 待處理

無。
