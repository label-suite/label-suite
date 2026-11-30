# Spec Delta

## ADDED Requirements

### Requirement: scheduler 的紀錄與 worker 用同一個格式

`scheduler` 行程啟動時 SHALL 以本專案的紀錄設定取代背景工作框架自己的紀錄設定，與 worker 相同：它輸出的每一筆紀錄，包括背景工作框架 `celery.*` logger 的紀錄，SHALL 依「紀錄輸出為一行 key=value 文字」的格式輸出，等級由 `LOG_LEVEL` 決定，`traceId` SHALL 為 `-`；紀錄帶例外資訊時 MUST 只寫例外型別。框架啟動時直接印到標準輸出的橫幅不是紀錄，不在此列。

來源：ADR-008 D4、D11；security-agent-rules S9；主規格 `server-logging`「worker 的紀錄與 API 用同一個格式」；daily-scheduler clarification Q4。

#### Scenario: scheduler 的啟用紀錄為一行 key=value

- **WHEN** Lite 層全部健康後執行 `docker compose logs --no-log-prefix scheduler`，取出含 `scheduler=enabled` 的行
- **THEN** 該行符合 `^timestamp=\S+Z level=INFO logger=\S+ traceId=- .*scheduler=enabled at=\d{2}:\d{2}Z jobs=\S+.*$`

#### Scenario: scheduler 以 LOG_LEVEL 決定輸出等級

- **WHEN** 以 `LOG_LEVEL=WARNING` 觸發背景工作框架的紀錄設定訊號，之後排程啟動並寫出啟用紀錄，`celery.beat` logger 另寫一筆 `WARNING` 紀錄
- **THEN** 輸出沒有任何 `level=INFO` 的行（含 `scheduler=enabled` 那一行），那一筆 `WARNING` 紀錄以一行 `key=value` 輸出且 `traceId=-`

#### Scenario: scheduler 的例外紀錄只寫例外型別

- **WHEN** 觸發紀錄設定訊號後，`celery.beat` logger 附帶例外資訊寫一筆紀錄，例外為 `ValueError("CANARY-beat")`
- **THEN** 該筆紀錄恰好一行、含 `excType=builtins.ValueError`，輸出不含 `CANARY-beat` 與 `Traceback`
