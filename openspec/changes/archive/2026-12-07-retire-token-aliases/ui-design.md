# UI Design

本次無 UI 變更。

理由：本次只把 `design/prototype/` 與設計系統文件裡的 7 個舊別名換成值相同的正式名稱，再從 `tokens.css` 刪除這 7 個別名。這 7 個別名與各自的正式名稱在淺色與深色兩個主題的值逐一相同（見下表），所以換名之後每個元素解析出來的顏色與換名之前一樣。沒有新增或移除任何頁面、路由、元件、控制項、文案或狀態，沒有響應式或 a11y 的變動，也沒有資料來源（沒有 operationId）。`--color-text-soft` 的深色值（`#A1A1AA`）與 `--color-ink-muted`（`#9CA3AF`）不同，所以它不改名、不刪除，只標棄用（system-analysis 待決問題 1，維護者已裁定）。

下面是前端與驗收照著做的名稱交接，不是畫面設計。這一節不是 schema 範本內容，是為了讓改名範圍與驗證可以直接照做才附上，不構成任何畫面規格。

## 常駐文件異動

本次無常駐文件異動（沒有路由或頁面元件變動，`frontend-routes.mdx` 不動）。

## 附：改名對照（不改畫面）

### 一、別名與正式名稱

七個別名的值已對過 `design/prototype/assets/tokens.css`，兩個主題都相同：

| 舊別名（刪除）                | 正式名稱（改成）         | 淺色      | 深色      |
| :---------------------------- | :----------------------- | :-------- | :-------- |
| `--color-text-muted`          | `--color-ink-muted`      | `#5E6B7F` | `#9CA3AF` |
| `--color-error-soft-bg`       | `--color-error-bg`       | `#FEF2F2` | `#2A1414` |
| `--color-error-soft-border`   | `--color-error-border`   | `#FECACA` | `#5B2222` |
| `--color-success-soft-bg`     | `--color-success-bg`     | `#F0FDF4` | `#0F2A18` |
| `--color-success-soft-border` | `--color-success-border` | `#BBF7D0` | `#1F5132` |
| `--color-warning-soft-bg`     | `--color-warning-bg`     | `#FEFCE8` | `#2A2210` |
| `--color-warning-soft-border` | `--color-warning-border` | `#FEF08A` | `#5C4A1A` |

不動：`--color-text-soft`（深色值不同，保留並標棄用，206 處 prototype 使用不改，兩處帶後備值的寫法也不動）。`--color-primary-soft-bg` 是正式名稱，名字雖含 `-soft-bg` 也不動；換名一律用整名比對（名稱後面接非字母與連字號的字元），不得用 `-soft-bg` 這種寬鬆比對。

### 二、`design/prototype/` 要改的檔案與處數（`tokens.css` 之外）

以 `git grep -noE` 實測，共 12 個檔案、49 處（41 行）；`--color-text-muted` 在 prototype 頁面為 0 處。

| 別名                          | 處數／檔案數 | 檔案（處數）                                                                                                                                                                                                                                                                                                                                                                    |
| :---------------------------- | :----------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--color-text-muted`          | 0／0         | 無（只在 `tokens.css` 的 `--fg-3`，該行隨 `--fg-3` 刪除）                                                                                                                                                                                                                                                                                                                       |
| `--color-error-soft-bg`       | 17／9        | `pages/task-management/task-config.css`（5）、`pages/admin/role-settings.html`（2）、`pages/task-management/task-new.html`（2）、`pages/task-management/task-detail.html`（2）、`pages/shared/sidebar.css`（2）、`pages/account/profile.html`、`pages/annotation/annotation-workspace.html`、`pages/dashboard/dashboard.layout.css`、`pages/admin/user-management.html`（各 1） |
| `--color-error-soft-border`   | 9／7         | `pages/admin/role-settings.html`（2）、`pages/task-management/task-config.css`（2）、`pages/task-management/task-new.html`、`pages/task-management/task-detail.html`、`pages/dashboard/dashboard.layout.css`、`pages/shared/sidebar.css`、`pages/admin/user-management.html`（各 1）                                                                                            |
| `--color-success-soft-bg`     | 8／4         | `pages/admin/user-management.html`（4）、`pages/annotation/annotation-list.html`（2）、`pages/account/profile.html`、`components-showcase.html`（各 1）                                                                                                                                                                                                                         |
| `--color-success-soft-border` | 2／2         | `pages/account/profile.html`、`pages/annotation/annotation-list.html`（各 1）                                                                                                                                                                                                                                                                                                   |
| `--color-warning-soft-bg`     | 9／5         | `pages/admin/role-settings.html`（3）、`pages/annotation/annotation-list.html`（3）、`pages/annotation/annotation-workspace.config.js`、`components-showcase.html`、`pages/admin/user-management.html`（各 1）                                                                                                                                                                  |
| `--color-warning-soft-border` | 4／3         | `pages/admin/role-settings.html`（2）、`pages/annotation/annotation-list.html`、`pages/admin/user-management.html`（各 1）                                                                                                                                                                                                                                                      |

兩種形式都要處理：CSS 與內嵌 `<style>` 的 `var(--…)`，以及 `annotation-workspace.config.js` 內的字串。`tokens.css` 本身：刪 7 個別名的淺色 7 行與深色 7 行、刪 `--fg-2`、`--fg-3`（無使用處，待決問題 2），更新 `--color-ink-muted` 的註解（淺 34 行、深 212 行附近）與 `--color-text-soft` 的棄用註解（寫明深色與 `--color-ink-muted` 不同、待裁定）。

與 system-analysis 的出入：分析稿第三節 255 處／28 檔是含 `--color-text-soft` 的總數；本表只算要改名的 7 個別名（49 處／12 檔）。

### 三、`design/system/` 要改名的文件（只改名稱，語意不變）

只有這幾處含 7 個別名之一（`git grep` 實測；`--color-text-soft` 因保留而不改，所以 `components/*.md` 裡的 accordion、breadcrumb、chip、content-tabs、empty-state、metric、modal、pagination、sheet 與 `pages/account-profile.md` 都只有 `--color-text-soft`，沒有任何要改的別名）：

| 檔案                                      | 位置                            | 改成                                                                                                                                     |
| :---------------------------------------- | :------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------- |
| `design/system/components/status-pill.md` | 15、16、30 行（30 行兩處）      | `--color-success-soft-bg` 改 `--color-success-bg`、`--color-warning-soft-bg` 改 `--color-warning-bg`                                     |
| `design/system/brand.md`                  | 176 行                          | 「`--color-text-muted` 是舊別名……」整句改成不再提已刪除的名稱；是否改寫成指向保留的 `--color-text-soft` 見待決問題                       |
| `design/system/design-gaps.md`            | 29 行（G 條目依據欄的反例引文） | 引文裡的 `--color-success-soft-bg` 改 `--color-success-bg`；該行引的是 `components-showcase.html:379`，改完後行號要與 prototype 實際對上 |

`design/system/artifact/project/components/bundle.css` 不動（維護者已裁定）。

另兩類同步（維護者已裁定）：

- 手寫的 `design/system/artifact/token-usage.json`：別名旁注刪除、`fg-2`、`fg-3` 旁注刪除、`contrast` 清單裡以 `fg-3`、`fg-2`、`color-text-muted` 為前景色的條目直接刪除（不改名；`color-ink-muted` 已涵蓋同樣的配對），`color-text-soft` 條目保留並補棄用說明；再以 `scripts/build-design-artifact-tokens.mjs` 重新產生 `artifact/project/tokens.json`，並以 `--check` 驗證。`tokens.json` 不手改。
- 未在維護者裁定名單、但含別名的設計系統檔案：`design/system/artifact/project/README.md` 第 33 行（`--fg-2`、`--fg-3`、`--color-text-muted`）、`components/Breadcrumb/README.md`、`Card/preview.html`、`Pagination/README.md`、`StepIndicator/README.md`。其中後四者經 `git grep` 只含 `--color-text-soft`，不用改；`project/README.md` 第 33 行含已刪除的名稱，屬待決問題。

### 四、兩份 label-suite-design SKILL.md

`.claude/skills/label-suite-design/SKILL.md` 與 `.agents/skills/label-suite-design/SKILL.md` 第 45 行同樣一句「`--color-text-muted` 是 `--color-ink-muted` 的舊別名，新元件不要用」。兩份同步改成：已刪除的別名不再列出，並寫明 `--color-text-soft` 為棄用保留（深色值與 `--color-ink-muted` 不同，待裁定，新元件不要用）。兩份內容必須一致。

### 五、不動的地方

`docs/specs/`、PRD、`bundle.css`、`design/system/handoff/*`、`openspec/changes/archive/*`、`frontend/src`（別名 0 處）。`design/system/handoff/manifest.json` 記的 prototype 樹會因此落後，`scripts/check-handoff-pin.mjs` 只發 WARN、不擋合併（依 #854 事後重跑 handoff）。

## 附：驗證計畫（畫面與改之前完全相同）

原則：同一批頁面在「改之前」與「改之後」各取一份 computed style 快照，逐項比對，差異必須為零。

1. **兩份來源**：改之前用唯讀的 detached worktree `/Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-969-baseline`，檢出本分支與 `origin/main` 的 merge-base（實作時以 `git merge-base HEAD origin/main` 取得，並把 commit 雜湊記進驗證輸出；不得從過期的主 checkout 起服務），`PROTOTYPE_PORT=4331 node scripts/serve-prototype.mjs`；改之後用本 worktree，`PROTOTYPE_PORT=4332 node scripts/serve-prototype.mjs`。兩者都要重啟 serve，不吃 rebuild；開頁後先比對頁面文字確認不是舊內容。baseline worktree 不修改、用完移除。
2. **頁面與狀態範圍**：含別名的 12 個檔案所屬頁面，加上載入 `pages/shared/sidebar.css` 的每個頁面（側欄用到 error 系列別名）。每個頁面取 `design/system/handoff/manifest.json` 中該頁全部 `state-*`、`modal-*`、`role-*` 視圖，加上頁面本身的基底視圖；`toast-*`、`param-*`、`sim-*`、`proto-*` 視圖不取（與 tasks 3.1、4.2 一致）。涉及頁面：`components-showcase.html`；`admin/role-settings`；`admin/user-management`；`annotation/annotation-list`；`annotation/annotation-workspace`（涵蓋 `.config.js` 的 warning 字串）；`account/profile`；`task-management/task-new`、`task-management/task-detail`（`task-config.css` 的 error 系列）；`dashboard`（`dashboard.layout.css`）。視圖網址以 manifest 的視圖 ID 為準。
3. **兩個主題**：每頁每個狀態各跑淺色與深色（`localStorage['label-suite-theme']` 設 `light`、`dark`，或點頁面的主題切換），確認 `html[data-theme]` 為預期值才取樣。
4. **取樣內容**：對頁面內每個元素，用 `getComputedStyle` 取 `color`、`background-color`、`border-{top,right,bottom,left}-color`、`outline-color`、`box-shadow`、`text-decoration-color`、`fill`、`stroke`、`caret-color`，輸出為 JSON（以元素的選取路徑為鍵）。兩份 JSON 逐鍵比對，期望零差異。
5. **重點元素**：另外明列斷言，每一條在兩個主題都要成立。例如 `.status-submitted` 與 `.status-saved`（`components-showcase.html`）的底色分別等於 `--color-success-bg`、`--color-warning-bg` 解析值；error 區塊（表單錯誤、`task-config.css`、側欄的錯誤項）的底與邊框等於 `--color-error-bg`、`--color-error-border`；`role-settings` 與 `user-management` 的 warning 提示底與邊框等於 `--color-warning-bg`、`--color-warning-border`；`annotation-workspace.config.js` 注入的元素底色等於 `--color-warning-bg`。
6. **互動狀態**：hover、focus、展開這類只在互動時出現的規則，快照取不到，補一道靜態檢查：以 `git diff --word-diff=porcelain` 抽出所有改動，確認每個被刪的詞與新增的詞恰好是第一節對照表裡的一組，沒有其他字元變動（尤其不得動到 `--color-text-soft`、`--color-primary-soft-bg`）。
7. **殘留檢查**：改完後 `git grep` 七個舊名稱，在 `design/prototype/`、`design/system/`（排除 `bundle.css`）、兩份 SKILL.md 皆為 0；`--color-text-soft` 的處數與改之前相同：`design/prototype/` 內 206 處、28 個檔案，不含 `assets/tokens.css`；`tokens.css` 淺色與深色各保留一行宣告。
8. **產生物**：`node scripts/build-design-artifact-tokens.mjs --check` 通過；`pnpm check` 與前端對 `virtual:design-tokens.css` 的建置通過。

不需要 loading／error／empty／無權限四種畫面狀態設計，也不需要版面與控制項對照：沒有任何區塊、斷點或控制項的預期變動。驗證計畫的第 2 點是在驗證既有狀態沒有被改變，不是新狀態。

## 待決問題

| #   | 問題                                                                                                              | 狀態                                                                                                                                                                                                                                           |
| :-- | :---------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `brand.md` 176 行、兩份 SKILL.md 第 45 行、`design/system/artifact/project/README.md` 33 行的「舊別名」句子怎麼寫 | 已決（主 session）：四處都改成只說「`--color-text-soft` 保留並棄用」，不再提已刪除的名稱；`project/README.md` 納入範圍（同時移除 `--fg-2`、`--fg-3`）                                                                                          |
| 2   | `status-pill.md` 48、50 行「`-soft-bg` 比 `-bg` 更淡」的語意描述                                                  | 已決（主 session）：維持原文，屬語意、不在範圍，於 PR 說明記一筆                                                                                                                                                                               |
| 3   | 改名範圍                                                                                                          | 已決（主 session）：除 prototype 檔與 `tokens.css` 外，只改含 7 個別名的文件：`status-pill.md`、`brand.md`、`design-gaps.md`、`artifact/project/README.md`；`components/*.md` 其餘與 `pages/account-profile.md` 只含 `--color-text-soft`，不動 |
