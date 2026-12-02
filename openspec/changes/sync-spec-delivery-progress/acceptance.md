## 驗收：sync-spec-delivery-progress

結論：通過

本張驗收 SDD 流程設定。用 E1 已合併的 PR、歸檔驗收、目前開啟的接手 issue 及暫存 MDX 演練回寫。接手完工和並行 PR 為演練輸入，正式帳號索引於後續文件 PR 補登及驗收。

### Scenario 結果

| Scenario                   | 對應的規格書驗收標準                        | 證據                                                                                                                                                                         | 結果 |
| -------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 一頁分成多張功能單交付     | 01-04 §驗收標準                             | 暫存索引的 01-04 保留「已定案」、#872、#879 和 #890 的交付範圍，列 #866 的 7 條頭像情境及 #728 的 S89 待驗。                                                                 | 通過 |
| 歷史驗收證據與測試標籤分開 | 01-02、01-03 §驗收標準                      | 暫存索引依 #845 和 #846 歸檔驗收填已交付範圍，保留 10 條和 5 條未對應標籤的摘要。#728 的管理員端待驗另有 issue 紀錄。                                                        | 通過 |
| 缺少可靠證據的既有規格     | —                                           | 首次加欄的暫存版本不提供 01-02 的證據，該列顯示「尚未盤點」。Claude 和 Codex 的範本也使用此預設。                                                                            | 通過 |
| 驗收時發現跨模組移交       | 01-04-S89、01-05-S42                        | 依開啟的 #728、#781 接手清單及 ledger 回查原頁。演練的覆蓋表分別保留原頁、情境 ID、已驗的使用者端／資料端與新證據欄位。                                                      | 通過 |
| 舊移交只記在 issue 本文    | 01-03 §已確認決議 Q10、06-01 的四條連結情境 | #728 的「從 #724 移交」記錄仍待驗的管理員端，#846 歸檔列出四個情境完整名稱與使用端的既有證據。Ledger 沒有對應的 01-03 → #728 記錄，演練以原規格與完整情境名稱列入清單。      | 通過 |
| 驗收結束時仍有未完成情境   | 01-04-S89、01-05-S42                        | #728 的管理員更改 Email 和 #781 的畫面耗時顯示仍待驗。暫存索引兩列均保留接手 issue；已驗證的使用者端或資料端範圍獨立註明。                                                   | 通過 |
| 接手單只完成其中一項       | 01-05-S11、S18、S31、S38、S42               | 暫存版本假設 #728 的新 PR 驗完 S11。回寫 01-05 的新證據後仍列 S18、S31、S38 和 #781 的 S42。另一份 ledger 樣本驗證同一 issue 只結清有完整證據的項目，保留仍適用的 `owner`。  | 通過 |
| 重跑相同交付的歸檔收尾     | 01-05 §驗收標準                             | 暫存版本先保留 #864 及另一份已進 `main` 的示例 PR，套用相同新 PR 兩次後，新 PR 只出現一次，其餘交付與待驗情境均保留。                                                        | 通過 |
| 交付資訊漏寫或越界         | —                                           | 比對漏欄、誤報整頁交付、變更規格狀態、變更表外標題的四種 diff，均符合兩個 SDD 入口共用的退回條件。`AGENTS.md` 的授權範圍只及於模組索引表內的進度資訊和首次啟用欄位所需變動。 | 通過 |
| 產品 PR 沒有規格頁進度異動 | —                                           | 以本流程 PR 的 diff 演練無適用規格頁情境。覆蓋表記錄原因，模組索引未變，合併前核對仍可查。                                                                                   | 通過 |

### 規格頁驗收標準覆蓋

不適用。本 PR 變更流程設定與範本。E1 是整合驗收的證據來源，本張沒有交付或接手其中的產品 Scenario。

### E1 演練證據

| 規格  | 已合併的證據                                                                                                                                                                                                     | 現行對照結果                                                                                                                           |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 01-01 | [#743](https://github.com/label-suite/label-suite/pull/743) 登入與守門                                                                                                                                           | 53 條均有測試標籤。                                                                                                                    |
| 01-02 | [#845](https://github.com/label-suite/label-suite/pull/845) 自行註冊與 Email 驗證，見 `2026-11-29-self-register/acceptance.md`                                                                                   | 71 條中 61 條有對應標籤、10 條未對應。                                                                                                 |
| 01-03 | [#846](https://github.com/label-suite/label-suite/pull/846) 自助重設與受邀者使用連結，見 `2026-11-29-reset-password/acceptance.md`                                                                               | 54 條中 49 條有對應標籤、5 條未對應。管理員產生／寄出／重發邀請由 [#728](https://github.com/label-suite/label-suite/issues/728) 接手。 |
| 01-04 | [#872](https://github.com/label-suite/label-suite/pull/872) 個人設定、[#879](https://github.com/label-suite/label-suite/pull/879) 換 Email、[#890](https://github.com/label-suite/label-suite/pull/890) 通知重試 | 135 條中 127 條有對應標籤、7 條頭像由 [#866](https://github.com/label-suite/label-suite/issues/866) 接手、S89 部分驗證由 #728 接手。   |
| 01-05 | [#864](https://github.com/label-suite/label-suite/pull/864) 登入狀態與安全，見 `2026-12-01-login-state-security/acceptance.md`                                                                                   | 56 條中 51 條有對應標籤、4 條由 #728 接手、S42 部分驗證由 [#781](https://github.com/label-suite/label-suite/issues/781) 接手。         |

### 重現步驟

1. 在 repo 根目錄跑 `openspec validate sync-spec-delivery-progress --strict`、`node scripts/check-specs.mjs docs`、`node scripts/check-scenario-coverage.mjs --check-input` 和 `git diff --check 660fb865`。均以 0 結束。`git diff --name-only 660fb865 -- docs/specs design/prototype backend frontend e2e` 無輸出。
2. 讀 #728、#781、#866 的 issue 本文和當時狀態，將三張 issue 的狀態寫到暫存 `issues.json`，例如 `{"728":"open","781":"open","866":"open"}`。跑 `node scripts/check-scenario-coverage.mjs --issues <暫存 issues.json> --page 01-01,01-02,01-03,01-04,01-05` 對照上表，再查 `openspec/changes/archive/` 的驗收報告。覆蓋報告為線索，判讀交付以驗收證據為準。
3. 複製 `docs/specs/01-account/index.mdx` 到暫存目錄，只在「規格一覽」依兩套 `spec-writing` 範本把「狀態」改為「規格狀態」並新增「實作進度」。先留一列無證據，核對顯示「尚未盤點」，再依上表填入五列。以 `git diff --no-index` 核對原狀態值、原連結、說明及表外文字。將 #728 的 S11 模擬為驗收完成，保留同列的 #864、另一份示例 PR 和開放移交，再回寫同一示例 PR 兩次。核對同一筆交付只出現一次。另以漏欄、誤標整頁交付、改規格狀態與改表外內容的版本核對合併前退回條件。
4. 把 `scenario-ledger.json` 複製到暫存目錄，在複本把已有 `owner` 的 `01-01-S08` 加為 `partial → #728`，`01-05-S31` 保留原本的 `moved → #728`。製作另一份複本並追加同 ID 的 S31 指派，`node scripts/check-scenario-coverage.mjs --ledger <複本> --check-input` 會以 2 結束並指出重複 ID。對原樣本提供 `{"728":"closed","1001":"open"}`，以 `--issues <暫存 issues.json> --page 01-01,01-05 --kind EXPIRED` 核對兩個 ID 都因模擬關單失效。保留 S08 的 `owner` 與原理由，只清其 `status`、`issue`，並在 S31 原項目把接手 issue 改為模擬的 #1001。重跑輸入檢查及報告，兩個 ID 的發現都消失。
5. 主 session 以 Node 26.4.0 和 repo 固定的 NoteCraft 1.16.1 執行 `notecraftapp build docs --rebuild`。worktree 直接使用共用 checkout 的 pinned binary，與 repo 的 `pnpm exec notecraftapp build docs --rebuild` 相同。涵蓋 T3 的最終建置以 0 結束，共建置 85 頁。
