## 驗收：retire-token-aliases

結論：通過

驗收基準：分支 `feat/retire-token-aliases` @ `494ff578`；改前基準（合併基點，含 #968、#974）`0f49b401e7c30c54743ce7ce050fd208ec90186a`。本次驗收全部自行重跑，沒有沿用實作者的數字。

### Scenario 結果

規格：`specs/design-token-mapping/spec.md`，三個 Requirement、16 個 Scenario。

| Scenario                                           | 對應的規格書驗收標準       | 證據                                                                                                                                                                                                                                        | 結果                           |
| :------------------------------------------------- | :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------- |
| 前端原始檔不含任何已淘汰別名                       | 不適用（設計系統，見下節） | `frontend/src/styles/token-aliases.test.ts` 「finds no retired alias in any frontend source」；`pnpm --filter frontend test` 142 檔 2370 測試全過；`grep` 掃 `frontend/src` 除該測試檔自己外 0 命中                                         | 通過                           |
| 掃描範圍包含 `src/styles/theme.css`                | 同上                       | 測試「scans the shadcn mapping layer and leaves this test file out」通過                                                                                                                                                                    | 通過                           |
| 清單內每個名稱都能被比對到                         | 同上                       | 測試「matches every retired name against itself, including --color-text-soft」通過                                                                                                                                                          | 通過                           |
| 正式名稱不被誤判為別名                             | 同上                       | 測試「does not mistake a formal token name for an alias」通過                                                                                                                                                                               | 通過                           |
| 前端出現別名時檢查失敗並指出檔名與別名             | 同上                       | 測試「lists the file and the alias when a source uses one」以合成輸入 `var(--color-success-soft-bg)` 得 `["/src/widget.css","--color-success-soft-bg"]`                                                                                     | 通過                           |
| tokens.css 仍宣告保留的別名不影響前端檢查          | 同上                       | `tokens.css` 仍宣告 `--color-text-soft`（29、198 行），前端測試全綠                                                                                                                                                                         | 通過                           |
| 淺色主題的計算樣式與改名之前相同                   | 同上                       | 本次重跑比對（見「畫面對照」）：淺色 40 視圖，除展示頁 token 圖庫外差異 0                                                                                                                                                                   | 通過（含維護者裁定的圖庫例外） |
| 深色主題的計算樣式與改名之前相同                   | 同上                       | 同上，深色 40 視圖                                                                                                                                                                                                                          | 通過（同上）                   |
| 動態注入的樣式一併不變                             | 同上                       | `annotation-workspace#extra-md-anchor-injected` 與 `annotation-workspace.config.js` 注入頁，淺深各 diffs=0                                                                                                                                  | 通過                           |
| 被刪除的別名沒有殘留                               | 同上                       | `git grep -nP` 7 別名 + `--fg-2`/`--fg-3` 於 `design/prototype`、`design/system`（排除 `bundle.css`）、兩份 SKILL.md、`frontend/src`，除測試檔常數與註解（`token-aliases.test.ts`）外 0                                                     | 通過                           |
| 保留的別名與正式名稱沒有被誤改                     | 同上                       | `--color-text-soft` 排除 `tokens.css` 後 206 處、28 檔，與基準相同；`--color-primary-soft-bg` 95 處，與基準相同；`tokens.css` 淺色（29 行）與深色（198 行）各一個宣告                                                                       | 通過                           |
| 改名只置換名稱                                     | 同上                       | `git diff 0f49b401 HEAD --word-diff=porcelain` 於 `design/prototype`（排除 `tokens.css`）刪詞與增詞恰為 49 對：error-bg 17、error-border 9、success-bg 8、success-border 2、warning-bg 9（含 1 處引號內）、warning-border 4，無其他字元變動 | 通過                           |
| 刪除別名後重新產生的檔案通過一致性檢查             | 同上                       | `node scripts/build-design-artifact-tokens.mjs --check`：`check ok: 142 declarations ...; 95 tokens ...; 0 skipped`；`tokens.json` 無 `--fg-2`/`--fg-3`/`--color-text-muted`/soft 別名，仍含 `--color-text-soft`                            | 通過                           |
| 旁注指向未宣告的 token 時失敗                      | 同上                       | 於 `token-usage.json` 暫加 `"color-text-muted"` 旁注，`--check` 結束碼 1，訊息 `has a note for --color-text-muted, which tokens.css does not declare`；已還原，`git status` 乾淨                                                            | 通過                           |
| tokens.json 的值與 tokens.css 不符時一致性檢查失敗 | 同上                       | 暫把 `tokens.json` 的 `--color-ink-muted` light 改成 `#5e6b7e`，`--check` 結束碼 1，訊息 `--color-ink-muted (light): tokens.css "#5E6B7F" vs tokens.json "#5e6b7e"`；重產後 `git status` 乾淨、`--check` 通過                               | 通過                           |
| 對比清單不引用已刪除的 token                       | 同上                       | `contrast` 清單刪除 `color-text-muted`、`fg-3`、`fg-2` 三條；`color-ink-muted`（137 行）與 `color-text-soft`（138 行）條目仍在                                                                                                              | 通過                           |

額外行為（spec 未描述）：`design/system/artifact/project/components/bundle.css` 第 15 行註解的 `tokens.css` 行號 281-325 改為 265-309，以及 `brand.md`、`design-gaps.md`、`MASTER.md` 的 `tokens.css:<行號>` 引用位移。依維護者 2026-12-07 第二則裁定，只改行號數字，`check-citations --strict` 0 錯誤。

### 規格頁驗收標準覆蓋

不適用。本次是設計系統與 prototype 的別名改名加前端檢查，沒有影響 `docs/specs/` 任何規格頁，也沒有從其他規格頁接手 Scenario；`clarification.md` 的「移出本次的驗收標準」為「無」。`git diff 0f49b401 HEAD --name-only` 沒有 `docs/specs/` 路徑。`scenario-ledger.json` 沒有指向 #969 的 `moved` 或 `partial` 項目，#969 本單也沒有移交區塊。

移交：無。沒有「部分驗證」，不需要接手 issue，也不需要更新 `scenario-ledger.json`。

### Decision Table

本次不涉及 API、系統角色或任務成員身分，改為以「別名名稱 × 位置 × 主題 × 處置」逐列驗證。

| 名稱                                      | 位置                                          | 淺色值 = 正式名稱（基準 `0f49b401` 的 `tokens.css`） | 深色值 = 正式名稱                    | 處置                       | 驗證方式                                                     | 結果 |
| :---------------------------------------- | :-------------------------------------------- | :--------------------------------------------------- | :----------------------------------- | :------------------------- | :----------------------------------------------------------- | :--- |
| `--color-text-muted`                      | prototype 使用處 0（宣告 29、207 行）         | `#5E6B7F` = `--color-ink-muted`                      | `#9CA3AF` = `--color-ink-muted`      | 刪宣告                     | `git show 0f49b401:design/prototype/assets/tokens.css`、grep | 通過 |
| `--color-error-soft-bg`                   | 17 處                                         | `#FEF2F2` = `--color-error-bg`                       | `#2A1414` = `--color-error-bg`       | 改名並刪宣告               | word-diff、grep、計算樣式比對                                | 通過 |
| `--color-error-soft-border`               | 9 處                                          | `#FECACA` = `--color-error-border`                   | `#5B2222` = `--color-error-border`   | 同上                       | 同上                                                         | 通過 |
| `--color-success-soft-bg`                 | 8 處                                          | `#F0FDF4` = `--color-success-bg`                     | `#0F2A18` = `--color-success-bg`     | 同上                       | 同上                                                         | 通過 |
| `--color-success-soft-border`             | 2 處                                          | `#BBF7D0` = `--color-success-border`                 | `#1F5132` = `--color-success-border` | 同上                       | 同上                                                         | 通過 |
| `--color-warning-soft-bg`                 | 9 處                                          | `#FEFCE8` = `--color-warning-bg`                     | `#2A2210` = `--color-warning-bg`     | 同上                       | 同上                                                         | 通過 |
| `--color-warning-soft-border`             | 4 處                                          | `#FEF08A` = `--color-warning-border`                 | `#5C4A1A` = `--color-warning-border` | 同上                       | 同上                                                         | 通過 |
| `--fg-2`、`--fg-3`                        | 無使用處（基準 `tokens.css` 167、168 行宣告） | 指向 `--color-text-soft` 與 `--color-text-muted`     | 同左                                 | 刪宣告與 `contrast` 條目   | grep 0、`--check`                                            | 通過 |
| `--color-text-soft`                       | 206 處、28 檔                                 | `#5E6B7F` 同 `--color-ink-muted`                     | `#A1A1AA` 與 `#9CA3AF` 不同          | 保留並標棄用，前端不得使用 | 計數 206、宣告各一、前端測試                                 | 通過 |
| `--color-primary-soft-bg`（正式名稱）     | 95 處                                         | 不適用                                               | 不適用                               | 不動，且不被誤判           | 計數與基準相同、`token-aliases.test.ts`                      | 通過 |
| `--color-text-soft, #5E6B7F` 兩處後備色值 | prototype                                     | 不適用                                               | 不適用                               | 不動                       | 206 處計數涵蓋                                               | 通過 |
| 前端使用別名（合成輸入）                  | `frontend/src`                                | 不適用                                               | 不適用                               | 檢查失敗並列出檔名與別名   | 單元測試                                                     | 通過 |
| 值不符、旁注指向未宣告 token              | `tokens.json`、`token-usage.json`             | 不適用                                               | 不適用                               | `--check` 非 0             | 暫時改動後還原                                               | 通過 |

### 畫面對照

本次無 UI 變更（`ui-design.md` 寫明「本次無 UI 變更」）。依 tasks 4.2 與 spec 仍做計算樣式比對，證明改名後畫面與改前相同。

做法：自行重跑，不是只看實作者的 `compare-result.txt`。用實作者的擷取腳本 `/private/tmp/claude-501/-Users-mandy610425-project-label-suite-oss/06c86cc0-619f-464f-88ff-58192a17dc21/scratchpad/capture969/capture.mjs`、`compare.mjs`（視窗 1440×900）。基準為唯讀分離工作樹 `.claude/worktrees/issue-969-acc-baseline` 於 `0f49b401e7c30c54743ce7ce050fd208ec90186a`（以 `rev-parse HEAD` 確認），在 `PROTOTYPE_PORT=4343` 服務，並以 `curl` 確認它仍含 `--color-error-soft-bg`；分支在 `PROTOTYPE_PORT=4344` 服務，確認不含。擷取完成後已終止兩個服務並以 `git worktree remove`（不加 `--force`）移除基準工作樹，`git worktree list` 不再列出；主 checkout 與使用中的 4330、4331、4326 埠未動。輸出放在 `/private/tmp/claude-501/-Users-mandy610425-project-label-suite-oss/06c86cc0-619f-464f-88ff-58192a17dc21/scratchpad/acc969/`（`base.json`、`after.json`、`compare.txt`）。

| 區塊                                                                                                                                                                  | 來源                               | 視窗寬度 | 畫面狀態                                                                 | 預期               | 實際                                                                                                                                                                                                                                                             | 證據                                                                                    | 結果                                       |
| :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------- | :------- | :----------------------------------------------------------------------- | :----------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------- | :----------------------------------------- |
| 9 個頁面共 40 個視圖（dashboard、account/profile、role-settings、user-management、annotation-list、annotation-workspace、task-new、task-detail、components-showcase） | 改前 `0f49b401` vs 改後 `494ff578` | 1440     | 淺色與深色各 40，共 80 視圖，含 `state-*`、`modal-*`、`role-*`、注入元素 | 逐元素逐屬性差異 0 | 79 個非展示頁視圖 diffs=0；展示頁 `components-showcase#state-default` 淺色 87、深色 89，共 176                                                                                                                                                                   | `compare.txt`：`views=80 elementPropsCompared=665400 rulesCompared=45046 viewDiffs=176` | 已核可例外（見下）                         |
| 展示頁 token 圖庫                                                                                                                                                     | 同上                               | 1440     | `components-showcase#state-default`                                      | 圖庫少 9 列        | 176 個差異全部落在 `section#palette` 與 `section#state-colors` 兩個 token-grid 內（`out.mjs` 比對：inside 148 鍵、outside 0，其中含規則層 0）；`tokens.css` 宣告名稱基準 104、改後 95，少的恰為 `--color-text-muted`、六個 soft 別名、`--fg-2`、`--fg-3`，新增 0 | `acc969/out.mjs`                                                                        | 已核可例外（維護者 2026-12-07 實作中裁定） |
| 保留 token 值                                                                                                                                                         | 同上                               | 不適用   | 兩主題解析                                                               | 與改前相同         | 190 個保留 token 值，`tokenDiffs=0`                                                                                                                                                                                                                              | `compare.txt`                                                                           | 相符                                       |

與實作者結果一致：80 個視圖、665,400 個元素屬性、45,046 條規則、176 個圖庫差異、190 個 token 值、`tokenDiffs=0`。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                         | 結果           |
| :----------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- | :------------- |
| 5 任務設定驅動     | 不適用：本次不涉及任務類型、`input_type` 或 `outputs[]`，只改設計 token 名稱。`git diff 0f49b401 HEAD --name-only` 沒有 `backend/`、任何任務邏輯 | 不適用，未違反 |
| 6 測試集答案不外露 | 不適用：沒有 API、payload 或標記員可達畫面變動；變動限 CSS 變數名稱、設計文件、前端檢查測試。`frontend/src` 只新增 `token-aliases.test.ts`       | 不適用，未違反 |

### DoD

| 項目                                                               | 指令與結果                                                                                                                                                                                                                                                                    | 結果   |
| :----------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----- |
| Scenario 全數驗證                                                  | 見上，16 個全過（展示頁圖庫為維護者核可例外）                                                                                                                                                                                                                                 | 通過   |
| 畫面對照                                                           | 無 UI 變更；計算樣式比對見上                                                                                                                                                                                                                                                  | 通過   |
| 規格頁覆蓋                                                         | 不適用，無接手、無移出                                                                                                                                                                                                                                                        | 通過   |
| Decision Table                                                     | 見上                                                                                                                                                                                                                                                                          | 通過   |
| 前端 lint                                                          | `pnpm --filter frontend lint`（`eslint . --max-warnings 0`）結束碼 0                                                                                                                                                                                                          | 通過   |
| 前端型別檢查                                                       | `pnpm --filter frontend typecheck`（`tsc -b`）無輸出、通過                                                                                                                                                                                                                    | 通過   |
| 前端測試                                                           | `pnpm --filter frontend test`：`Test Files 142 passed (142)`、`Tests 2370 passed (2370)`                                                                                                                                                                                      | 通過   |
| 前端建置                                                           | `pnpm --filter frontend build`：`✓ built in 453ms`（僅有 chunk 大於 500 kB 的既有提示）                                                                                                                                                                                       | 通過   |
| 設計 token 一致性                                                  | `node scripts/build-design-artifact-tokens.mjs --check`：`check ok: 142 declarations ...; 95 tokens ...; 0 skipped`                                                                                                                                                           | 通過   |
| 引用檢查                                                           | `node scripts/check-citations.mjs --strict`：`2729 citations ... 0 errors`，結束碼 0                                                                                                                                                                                          | 通過   |
| 規格檢查                                                           | `node scripts/check-specs.mjs docs`：`check-specs: docs OK`                                                                                                                                                                                                                   | 通過   |
| OpenSpec 嚴格驗證                                                  | `/Users/mandy610425/project/label-suite-oss/node_modules/.bin/openspec validate retire-token-aliases --strict`：`Change 'retire-token-aliases' is valid`                                                                                                                      | 通過   |
| 殘留計數                                                           | 7 別名 + `--fg-2`/`--fg-3`：`design/prototype`、`design/system`（排除 `bundle.css`）、兩份 SKILL.md 為 0（`frontend/src` 僅測試檔自身的常數與註解 14 行）；`--color-text-soft` 206 處、28 檔；`tokens.css` 淺深色各一個宣告；兩份 `label-suite-design/SKILL.md` `diff` 無差異 | 通過   |
| 未動範圍                                                           | `git diff 0f49b401 HEAD --name-only` 沒有 `docs/specs/`、`design/system/handoff/`、`openspec/changes/archive/`；`bundle.css` 只改第 15 行註解的行號（維護者核准）                                                                                                             | 通過   |
| Alembic 雙資料庫、後端 pytest、openapi 重新匯出、`e2e/` Playwright | 不適用：沒有後端、API、資料庫、migration 或路由變動，無 `docs/` 之外的契約                                                                                                                                                                                                    | 不適用 |
| `pnpm check:specs`、`pnpm test:scripts`                            | `check-specs.mjs docs` 通過（上列）；本次未動 `scripts/`，`pnpm test:scripts` 不適用                                                                                                                                                                                          | 通過   |
| 文件站建置                                                         | 本次動到 `design/`、`.claude/skills/`、`.agents/skills/` 與 `openspec/`，未動 `docs/`，不適用                                                                                                                                                                                 | 不適用 |
| 文件同步                                                           | `status-pill.md`、`brand.md`、`design-gaps.md`、`project/README.md`、兩份 SKILL.md、`token-usage.json`、`tokens.json` 已同步；`docs/specs/` Purpose 無 TBD 變動                                                                                                               | 通過   |

### 人工驗收步驟（留作紀錄）

1. **啟動**：不需資料庫與後端。在 worktree `/Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-969-retire-token-aliases` 執行 `PROTOTYPE_PORT=4344 node scripts/serve-prototype.mjs`，原型網址 `http://127.0.0.1:4344/`（預設埠 4331 常被主 checkout 佔用，改用別的埠；更動前先用 `curl http://127.0.0.1:4344/assets/tokens.css | grep -c color-error-soft-bg` 確認結果為 0，避免看到舊服務）。前端檢查不需啟動，直接 `pnpm --filter frontend test -- src/styles/token-aliases.test.ts`。
2. **用什麼身分登入**：不需要，原型是靜態頁，沒有登入。
3. **要點開哪幾個畫面**：`/components-showcase.html`、`/pages/admin/role-settings.html`、`/pages/admin/user-management.html`、`/pages/annotation/annotation-list.html?entry=nav`、`/pages/annotation/annotation-workspace.html?task_id=T015`、`/pages/account/profile.html`、`/pages/task-management/task-new.html`、`/pages/task-management/task-detail.html`、`/pages/dashboard/dashboard.html`；在頁面右上切換淺色與深色（或設 `localStorage['label-suite-theme']`）。
4. **每一步預期看到什麼**：各頁的成功、錯誤、警告提示區塊（例：role-settings 的警告提示、`.status-submitted` 綠底、`.status-saved` 黃底、錯誤區塊紅底紅框）與改前外觀完全相同；`components-showcase.html` 的「Palette」與「State Colors」token 圖庫少了 `--color-text-muted`、六個 `-soft-` 別名、`--fg-2`、`--fg-3` 共 9 列，這是預期結果，其餘 96 列不變。
5. **刻意要試的失敗路徑**：在 `frontend/src` 任一 `.css` 暫加 `color: var(--color-success-soft-bg);`，執行 `pnpm --filter frontend test -- src/styles/token-aliases.test.ts`，預期失敗，訊息含該檔路徑與 `--color-success-soft-bg`；加入 `--color-text-soft` 也必須失敗。試完用編輯還原該檔。另可暫把 `design/system/artifact/project/tokens.json` 中 `--color-ink-muted` 的 light 值改一個字元，`node scripts/build-design-artifact-tokens.mjs --check` 預期非 0 並列出兩邊的值；用 `node scripts/build-design-artifact-tokens.mjs` 重產還原。
6. **收尾**：用 `Ctrl+C` 關掉 serve；不需清資料。若建立過比對用的基準工作樹，用 `git worktree remove <路徑>`（不加 `--force`）移除。

### 缺陷

無。

### 觀察

實作者回報與驗收時看到、都不在本次範圍的項目，只記錄、不擋：

1. 改前基準 commit 為 `0f49b401e7c30c54743ce7ce050fd208ec90186a`。本機 `main` 分支過期，`git merge-base HEAD main` 不是分支起點，tasks 3.1 已更正為用 `origin/main` 計算；實作者基準服務在 4333、改後在 4332（4331 被主 checkout 佔用）；本次驗收自己用 4343、4344。
2. 實作者的 `compare-result.txt` 末行 `A tokens.css has "removed in #969": false; B: false` 只是旗標值，不影響比對（分支把「removed in #969」註解行連同宣告一併刪除，所以 B 也是 false）。
3. `design/system/components/status-pill.md` 關於「`-soft-bg` 比 `-bg` 更淡」的語意敘述（約 48、50 行）未動：兩者值相同，敘述本身與事實不符，屬後續文件校正。
4. `design/system/artifact/project/README.md` 與 `StatusPill/README.md`（後者不在本次處理清單）可能仍有別名說明；本次只處理前者。`StatusPill/README.md` 屬範圍外。
5. `design/system/artifact/project/components/bundle.css` 仍使用 `--color-success-soft-bg`、`--color-warning-soft-bg`、`--color-error-soft-bg`、`--color-error-soft-border`（422、423、1712、1730、1731 行共 5 處）。依維護者裁定不動，留待下次 design-handoff 重跑；在那之前這份打包檔引用的變數在 `tokens.css` 已不存在。
6. `node scripts/check-handoff-pin.mjs` 輸出 WARN（`manifest.json` 釘住的 prototype tree 與 HEAD 不同），為預期，不處理。
7. `--color-text-soft` 保留，深色值 `#A1A1AA` 與 `--color-ink-muted` 的 `#9CA3AF` 不同，待維護者裁定是否統一。

### 待處理

無。
