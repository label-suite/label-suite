# Spec Delta

## ADDED Requirements

### Requirement: 準備任務資料的指令只寫 e2e 自己的資料庫

直接寫入資料庫來準備任務資料的 e2e 指令 SHALL 只接受 e2e 執行目錄底下的 SQLite 檔；環境有 `DATABASE_URL`，或檔案在別處時 SHALL 以錯誤結束、什麼都不寫。這些指令 MUST NOT 是產品的一部分，也 MUST NOT 有對應的端點或環境變數開關。

來源：testing-agent-rules T8；`AGENTS.md` Hard Rule 6。

#### Scenario: 指到別的資料庫時拒絕

- **WHEN** 環境有 `DATABASE_URL`，另一次 SQLite 檔在執行目錄以外，各執行一個準備資料的指令
- **THEN** 兩次都以非零結束碼與說明結束，指定的資料庫沒有改變

#### Scenario: 產品程式沒有準備資料的指令

- **WHEN** 檢查後端的產品程式與介面描述
- **THEN** 沒有引用這些指令，也沒有寫入回合完成、提交或排除的測試專用路徑
