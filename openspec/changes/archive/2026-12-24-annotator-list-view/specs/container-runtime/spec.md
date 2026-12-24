# Spec Delta

## MODIFIED Requirements

### Requirement: 遷移先於後端完成

兩層編排 SHALL 在後端啟動前以一次性服務把資料庫遷移到最新版本，成功後在同一個服務補齊標記清單搜尋用的字；沒有要補的時候 MUST NOT 改動任何資料。補齊時資料庫連不上或寫不進去視同遷移失敗；單一任務的資料有問題 MUST NOT 擋住後端啟動。遷移失敗時後端 MUST NOT 啟動，`docker compose up --wait` MUST 以非 0 結束，錯誤只出現在遷移服務的 log。

來源：backend-agent-rules B6；ADR-008 D2；system-design D1。

#### Scenario: 遷移失敗時後端不啟動

- **WHEN** 以讓遷移無法完成的資料庫設定執行 `docker compose up --wait --wait-timeout 300`，遷移服務以非 0 結束
- **THEN** 指令以非 0 結束，後端容器沒有進入 running 狀態，遷移服務的 log 含遷移失敗的訊息

#### Scenario: 升版之後接著補齊搜尋的字

- **WHEN** 以上一版的資料庫（有一個試標中的任務、沒有搜尋用的字）啟動，之後不改任何東西再啟動一次；兩層各一次
- **THEN** 第一次後端啟動時那個任務已經搜得到；第二次遷移服務以 0 結束、沒有寫入任何一列
