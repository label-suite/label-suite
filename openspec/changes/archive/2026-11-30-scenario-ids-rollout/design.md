# Design

## Context

動機見 `proposal.md` §Why，範圍與決議見 `clarification.md` Q1～Q8、T1～T6。試跑已經完成 ID 欄驗證、A0～A3、前綴掃描、薄 ledger、對照報告與 CI 接線，細節以 `openspec/specs/scenario-coverage/spec.md` 與已歸檔試跑的 `system-design.md` 為準。本批的技術細節已寫在本 change 的 `system-design.md`（以下稱 sd）與 `api-contract.md` 附錄「命令列介面」，本份只記決策、取捨與它們對應的段落，不重抄。

限制：

- `docs/specs/` 歸維護者。19 頁只加 ID 欄的授權來自 2026-11-30 裁定，條文一字不改
- 三支檢查器只用 Node 內建模組（`specs` job 不安裝相依套件，sd §依賴方向）
- CI 只在 PR 頂端以 `--base HEAD^1` 比對，看不到 PR 內各 commit 的中間狀態（sd §只增不重排的補強「限制」）
- 回填前綴只改測試標題、`describe` 或 docstring，不改斷言（Q6）
- 同一個 worktree 一次只派一個角色提交

## Goals / Non-Goals

**Goals:**

- 每個 task 群組單獨提交後，`pnpm check:specs --base origin/main`、`pnpm check:flows`、`pnpm check:scenarios --check-input` 與它動到那一層的檢查都通過
- 推出後對照報告的文字輸出依頁收合，真正要處理的發現（`UNKNOWN_ID`、`MALFORMED`、`NO_OWNER`、`EXPIRED` 等）不被約 1,500 條「沒對到」淹沒
- 「加欄不改條文」以可重跑的命令客觀判定，不靠人工讀 2,002 列

**Non-Goals:**

- 不改任何一條判定、ledger 格式或結束碼（Q2、Q3、Q4）
- 不新增常駐的「加欄不改條文」規則（T1）
- 不讓檢查器分辨「真的改名」與「換了一條卻說是改名」（Q7 已承認做不到）
- 不改 `ci.yml`、`ci-workflow.test.mjs`（sd §CI 接線）

## Decisions

### D1. 「20 頁都有 ID 欄」另立 ADDED Requirement，01-01 那條只做最小的 MODIFIED

做法：新增 Requirement「已定案的規格頁都帶 ID 欄」，承載 20 頁都要有 ID 欄、19 頁加欄不改條文、第一次加欄時結構檢查照樣通過、加欄的變更紀錄不列 ID 範圍、報告涵蓋 20 頁這五個 Scenario。試跑的「01-01 是第一個帶 Scenario ID 的規格頁」保留原名與兩個 Scenario，只把「沒有任何發現」改成「沒有任何屬於 01-01 的發現」，Scenario 改帶 `--page 01-01`。

理由：01-01 那條是一個固定數字的基準（51 條、涵蓋 50、豁免 1），用來當回歸的錨點；「已定案頁都帶 ID 欄」則是會隨新頁定案而擴大的持續規則。兩者混在同一條，基準數字和適用範圍會互相牽動，以後每多一頁定案都要改 01-01 那條。01-01 那條本來就非改不可：推出後全體發現總數不再是 0，原 Scenario「發現總數為 0」會失敗，所以只把它收斂到 01-01 的範圍。

替代方案：(甲) 把 01-01 那條改名、改寫成涵蓋 20 頁——要用 RENAMED 加 MODIFIED，且會丟失試跑基準這個錨點；(乙) 不動 01-01 那條——它的 THEN 在推出後必然不成立。

### D2. 報告的收合與篩選只改輸出

照 sd §報告的收合與篩選、api-contract 附錄 `check-scenario-coverage.mjs` 一節實作：判定、ledger、摘要計數都不變，`formatText()` 收合 `UNMATCHED`，`filterResult()` 由文字與 `--json` 共用，`--json` 頂層加 `totalFindings`（Q3、T5）。收合只減少行數，發現總數仍逐條計算，所以 `N finding(s)` 與 `--json` 的 `findings` 長度一致。

另外照 sd 的三個細節寫進 spec：`--page` 的頁碼格式正確、但不是有 ID 欄的頁時，要讀完規格（`readSpecIds()` 之後）才判得出來，同樣以 2 結束；`--check-input` 只驗輸入，與格式正確的 `--page`、`--kind` 同時給時篩選無作用、不算錯，但格式不合的值在 `parseArgs()` 就是用法錯、以 2 結束，不分模式；篩選不影響結束碼。`--page` 對發現的歸頁：有 ID 的依 ID，`UNKNOWN_ID` 依標籤的頁碼，`LEDGER_UNKNOWN_ID` 依 ledger 那筆 `id` 的頁碼，讀不出 `NN-NN` 頁碼的 `MALFORMED` 一律保留，避免篩選把格式錯誤藏起來。

替代方案：ledger 的頁面或範圍豁免、自動判定「未開始」的頁、逐條補 `moved`，三者都已由 Q3 否決，理由見 clarification。

### D3. A2 收緊、新增 A4 與 A5，都以「這次新增的變更紀錄列」為輸入

照 sd §只增不重排的補強：`addedChangelogRows()` 拿現在的 §變更紀錄 表格列，以每列 trim 後的格用 `|` 接起來（`cells.join("|")`）當鍵，扣掉 base 已有的列（多重集合相減），剩下的就是這次新增的列。A2 要求被刪的 ID 以「刪除 `NN-NN-Snn`」記在新增列；A4 要求改名的 ID 出現在新增列；A5 禁止新增列記為刪除的 ID 還留在表上。三條都只在帶 `--base`、且該頁在 base 與現在都有 ID 欄時執行，錯誤訊息照 api-contract 附錄 `check-specs.mjs` 一節（A2 訊息要求寫成固定的「刪除 `ID`」）。

理由：如果拿整段變更紀錄比對，base 早就提過同一個號時，這次不寫紀錄也會通過（sd 的論證）。固定寫法讓 A5 有可靠的輸入（T2）。

替代方案：用 Given／When／Then 的相似度猜測換條——會誤判，不採；刪除的列留在表上標「已刪除」——試跑 Q4 已否決。

### D4. 決議連帶需要 MODIFIED 的 Requirement

clarification §交給後續產出 把 MODIFIED 列為 Q3、Q7 與 20 頁 ID 欄。照這幾項寫 Scenario 時，另外有四條既有 Requirement 的文字或 THEN 會與決議衝突，只改衝突的那幾句：

| Requirement                               | 衝突                                                                                 | 修改                                                          | 決議   |
| :---------------------------------------- | :----------------------------------------------------------------------------------- | :------------------------------------------------------------ | :----- |
| 對照報告列出每一種不一致                  | 「報告有一則 `UNMATCHED 01-01-S12`」在預設收合後不成立                               | 改成驗 `--json` 與 `--expand`；說明加「文字報告預設依頁收合」 | Q3     |
| 對照檢查在 CI 的位置                      | 「job 的輸出有 `UNMATCHED 01-01-S03`」在收合後不成立                                 | 改成 01-01 的收合行含 `S03`                                   | Q3     |
| 測試以 Scenario ID 前綴標出涵蓋的驗收標準 | 說明寫「01-01 試跑期間 Vitest 元件測試不標」                                         | 改成一般規則，並寫明夾具頁、元件展示頁上的驗證不算完整驗證    | Q5、Q6 |
| 撰寫規則與移交流程反映 Scenario ID        | writing-guide 只寫「刪除記入 §變更紀錄」，沒有固定寫法與改名記 ID；T3 那條仍限定試跑 | 說明補兩種寫法與 T3 一般規則，各加一個 Scenario               | Q5、Q7 |

A4、A5 是新行為，寫成兩條 ADDED Requirement，不擠進「已發出的 ID 只增不重排」；那一條只因 A2 收緊而 MODIFIED（改「刪除的 ID 沒有寫進變更紀錄」「刪除並記錄後的 ID 照樣通過」，「改名不換 ID 照樣通過」補上 A4 要求的變更紀錄，另加兩個 A2 的反例）。

### D5. 「加欄不改條文」用一次性比對命令

照 T1 與 sd §加欄不改條文的驗證：命令寫在 `tasks.md` 開頭的共用指令，不進 repo。它匯入 `check-specs.mjs` 的 `acceptanceTable`、`stripIgnored`，對每頁以 `git show origin/main:<頁>` 取舊表，依各列的行號回原始文字切格、trim 後比較，斷言：列數相同、表頭去掉 `ID` 後相同、每列去掉 ID 格後逐格相同、ID 依列序連號；表格以外，和 `origin/main` 相比（以行做多重集合相減）只能多出一列 §變更紀錄，且那一列不含本頁 ID；`updatedAt` 最多改一次，新增與移除的 `updatedAt` 行數必須相等且不超過 1——01-02、01-03、07-02 在 `origin/main` 上已是 2026-11-30，當天加欄時這一行不變。這樣驗的是「只動表格、`updatedAt` 與一列變更紀錄」與 T3。命令已驗過試跑 PR #850 前後的 01-01（以 `63a1959e^1` 為比較基準）、`updatedAt` 會改的 02-01、`updatedAt` 不變的 01-02 三種情況。為什麼回原始文字取格：`stripIgnored()` 會把行內程式碼換成空白，用它的格比對會漏掉行內程式碼裡的改字。

替代方案：常駐規則（sd 的「乙」）——推出後不會再有「無 ID 欄變成有 ID 欄」的轉換，會變成死碼（R4）。

### D6. 回填前綴的判斷與 ledger

- 什麼算「完整驗證」以 testing-agent-rules T3 為準，加上 Q5、Q6：Vitest 只在它是唯一完整驗證的測試時標；夾具頁與元件展示頁上的 e2e 不算完整驗證，那一條不補測試、不寫 ledger、不帶前綴
- 兩個以上位置都完整驗證時寫一筆 `owner`，`note` 用英文寫一句理由，與現有七筆一致（sd §歷次移交補寫的技術做法 的 note 慣例）
- 不寫任何新的 `moved`／`partial`（Q4、Q6）
- 一個測試可以同時帶不同頁的前綴（例 `[01-01-S05][01-05-S03]`），檢查器已支援（sd §設計摘要「回填前綴」）
- 角色照試跑 tasks 的前例：`backend/tests/**` 派 `backend-developer`，`frontend/src/**` 的測試與 `e2e/**` 派 `frontend-developer`，`scenario-ledger.json` 的 `owner` 由寫到該條第二個位置的那個角色寫
- 讀測試時判斷某條只驗了一部分、或無法確定是否完整驗證，停下回報主 session，不自行決定標或不標（故障類中斷）

### D7. 群組順序

照 Q1：檢查器（`check-specs.mjs`，然後 `check-scenario-coverage.mjs`）→ 各模組加 ID 欄 → 各模組回填前綴 → 規則文件。檢查器排最前，後面的提交才會在 A2、A4、A5 與收合之下驗證。加欄依模組拆成七個群組，每組只動一個模組的規格頁，方便逐段審查。某頁的前綴一定排在該頁加欄之後，否則前綴會被報成 `UNKNOWN_ID`。writing-guide 與 T3 的文件放最後：它們描述的是已經落地的檢查行為，與加欄、回填互不依賴。

### D8. acceptance 覆蓋表

本 change 不實作任何規格頁的驗收條目，「規格頁驗收標準覆蓋」表涵蓋的是本 change 的 spec delta，另外依 Q6 列出替身頁驗證的條目（07-02 的夾具頁、07-03 的元件展示頁）與它們的接手 issue，取自已歸檔 `workspace-tabs`、`denied-and-not-found` 的移交清單。這些條目都不寫 ledger。

## Risks / Trade-offs

- [加欄時誤改條文，會讓走查對應與跨頁引用壞掉] → D5 的比對命令在每個加欄群組與 acceptance 各跑一次；`pnpm check:flows` 與 `pnpm check:specs` 也會擋下名稱改字
- [加欄讓每一列都變動，`git diff` 幾乎整表都變，人工讀不出改字] → 審查以 D5 命令的結果為準；`docs/` 在 `.prettierignore` 內，不會被格式化工具重新對齊
- [PR 很大] → 依 D7 分群組提交，每組的驗證命令寫在 task 裡、由實作角色在本機跑；code-reviewer 依群組看
- [「完整驗證」的判斷有主觀成分，可能多標或漏標] → D6 的規則，加上無法確定就停下回報；漏標只會在只報告的報告上多一則 `UNMATCHED`，不會讓 CI 失敗
- [A2 收緊後，往後刪除驗收列必須照固定寫法] → writing-guide 同一張 PR 寫入固定寫法；錯誤訊息直接寫出要怎麼記（api-contract 附錄）。現有 20 頁都沒有已刪除的 ID，收緊不會讓既有頁失敗（sd）
- [A4、A5 仍分不出真改名與換條，也看不到 PR 內各 commit 的中間狀態] → 規則把紀錄帶到審查看得到的地方，writing-guide 寫明這個限制；這是 Q7 接受的取捨
- [CI 預設輸出收合後，逐條清單不在 job log] → 本機執行 `pnpm check:scenarios --expand` 或 `--json`；收合行已列出完整的 ID 範圍
- [07-01 移給已關閉 #722、#725 的 6 列，以及替身頁條目，報告上都是「沒對到」] → Q4、Q6 接受的取捨；追蹤責任仍在接手 issue 的移交清單，acceptance 覆蓋表列出替身頁條目
- [三位數序號] → `SCENARIO_ID_RE` 與前綴文法都是 `\d{2,}`，`S100` 自然進位，比對命令以 `padStart(2)` 產生預期值，`S100` 起不補零

## Migration Plan

- 沒有資料庫、API 或部署變更，不需要 Alembic migration
- 推出順序就是 D7 的群組順序，全部在同一張 PR 內完成；PR 寫 `Closes #820`（Q2）
- 回滾：revert 合併 commit。revert 後 20 頁回到沒有 ID 欄（01-01 例外，它的 ID 欄在 main 上早已存在，revert 不會碰到）。A1～A5 只對現在有 ID 欄的頁執行，A0 只看新增的頁，所以拿掉 ID 欄的 revert 能通過 `check-specs --base`；前綴與 `owner` 一起還原，報告回到推出前的樣子。檢查器的改動可以單獨 revert，A2 會回到試跑的寬鬆版

## Open Questions

無。
