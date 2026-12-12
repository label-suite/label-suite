# Spec Delta

## ADDED Requirements

### Requirement: 後端測試的輸入已通過時不重跑

`backend-sqlite`、`backend-postgres`、`backend-redis` SHALL 以合併後內容裡後端測試的全部輸入、workflow、工具版本與服務映像算出雜湊，並以 job 名稱加雜湊查詢通過紀錄。紀錄 MUST 只在該 job 的檢查全部通過後寫入，並存下該 job 的覆蓋率檔。命中時 job SHALL 略過檢查步驟、上傳紀錄裡的覆蓋率檔並以成功結束。fork 的 PR MUST NOT 讀取或寫入紀錄。

來源：testing-agent-rules T10；agent-hook-contract §H7；ADR-003 D1；Issue #1039 第 3 項。

#### Scenario: 同樣輸入已通過時不重跑

- **WHEN** 同一張同 repo 的 PR 再次執行，後端 job 的輸入雜湊與先前一次全部通過的執行相同
- **THEN** 該 job 略過 lint、型別檢查、pytest 與 skipped 檢查，上傳紀錄裡的覆蓋率檔並以成功結束；`coverage` 仍合併三份實測的後端覆蓋率資料，不以 `--skip-backend` 執行

#### Scenario: 沒有紀錄時照常全跑

- **WHEN** 後端 job 的輸入雜湊沒有通過紀錄
- **THEN** 該 job 執行全部檢查，`backend-postgres` 與 `backend-redis` 在有 skipped 的測試時失敗；只有全部通過時才寫入紀錄

#### Scenario: 失敗的執行不留下紀錄

- **WHEN** 後端 job 的任一檢查步驟失敗
- **THEN** 不寫入通過紀錄，同樣輸入的下一次執行仍跑全部檢查

#### Scenario: fork 的 PR 每次全跑

- **WHEN** pull request 來自 fork
- **THEN** 三個後端 job 不讀取也不寫入通過紀錄，每次執行全部檢查
