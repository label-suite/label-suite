# Spec Delta

## ADDED Requirements

### Requirement: 資料集替身只在非正式層可開啟

`DATASET_SOURCE_STAND_IN_ENABLED` SHALL 是布林值，未設時為 false。設了 `DATABASE_URL` 而它為 true，或值無法解析為布林時，服務 MUST 拒絕啟動、以非零狀態結束。錯誤訊息 MUST 指出 `DATASET_SOURCE_STAND_IN_ENABLED` 與原因，MUST NOT 印出任何設定值。worker、`scheduler` 與每日工作的觸發指令 MUST NOT 讀它。

來源：#1146 本文「資料集項目來源」；backend-agent-rules B10；security-agent-rules S9。

#### Scenario: 正式層打開資料集替身時拒絕啟動

- **WHEN** 以 `DATABASE_URL=postgresql://user:CANARY-pw@db/app` 加 `DATASET_SOURCE_STAND_IN_ENABLED=true` 與其他合法設定啟動服務
- **THEN** 以非零狀態結束，錯誤訊息含 `DATASET_SOURCE_STAND_IN_ENABLED`，且不含 `CANARY-pw`

#### Scenario: 資料集替身預設是關的

- **WHEN** 不設 `DATABASE_URL`，`DATASET_SOURCE_STAND_IN_ENABLED` 分別不設、設為 `false` 與 `true`；設了合法的 `DATABASE_URL` 時分別不設與設為 `false`
- **THEN** 都載入成功，只有設為 `true` 那一次是開的

#### Scenario: 資料集替身的值不是布林時拒絕啟動

- **WHEN** 以 `DATASET_SOURCE_STAND_IN_ENABLED=CANARY-maybe` 載入服務的設定
- **THEN** 載入失敗，錯誤訊息含 `DATASET_SOURCE_STAND_IN_ENABLED`，且不含 `CANARY-maybe`

### Requirement: 只有 Lite 層編排把資料集替身的設定傳給後端

Lite 層的編排檔 SHALL 把 `.env` 的 `DATASET_SOURCE_STAND_IN_ENABLED` 只傳給後端，未設或為空時傳 `false`。正式層的編排檔 MUST NOT 對任何服務傳入它。

來源：ADR-008 D3、D4；backend-agent-rules B10；#1146 本文「資料集項目來源」。

#### Scenario: Lite 層預設不開資料集替身

- **WHEN** 以 `.env.example` 複製出 `.env`、不修改任何值，展開 `docker-compose.yml` 的有效設定；再以空值展開一次
- **THEN** 兩次的 `backend` 都是 `false`，其他服務都沒有這個設定

#### Scenario: Lite 層以 .env 打開資料集替身

- **WHEN** 以 `--env-file` 疊加含 `DATASET_SOURCE_STAND_IN_ENABLED=true` 的檔案，展開 `docker-compose.yml` 的有效設定
- **THEN** 只有 `backend` 有這個設定，值是 `true`

#### Scenario: 正式層編排不傳資料集替身的設定

- **WHEN** 同樣疊加 `true`，展開 `docker-compose.prod.yml` 的有效設定
- **THEN** 所有服務都沒有 `DATASET_SOURCE_STAND_IN_ENABLED`
