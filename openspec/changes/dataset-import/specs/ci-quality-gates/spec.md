# Spec Delta

## ADDED Requirements

### Requirement: 容器編排驗證比對資料集的部署設定

容器編排驗證 SHALL 在起任何服務之前確認：正式層缺 `DATASET_DIGEST_KEY` 時編排工具拒絕解析；兩層都只有 `backend` 拿得到它；兩層都沒有任何服務帶 `DATASET_SOURCE_STAND_IN_ENABLED`；正式層的 `db` 以精簡的紀錄設定啟動。不符時 MUST 失敗並指出是哪一層、哪一項。

來源：ADR-008 D11；主規格 `container-runtime`、`runtime-config`。

#### Scenario: 資料集的部署設定錯誤時 CI 失敗

- **WHEN** PR 分別替正式層的 `DATASET_DIGEST_KEY` 加上預設值、把它傳給 `worker`、拿掉 `db` 的 `log_error_verbosity=terse`
- **THEN** 三次的容器編排驗證都在起任何服務之前失敗，輸出指出是哪一項

#### Scenario: 展開正式層時提供摘要密鑰

- **WHEN** CI 以 `.env.example` 起正式層
- **THEN** 使用當次產生的測試值，紀錄裡沒有它；repo 裡沒有可用的值

## REMOVED Requirements

### Requirement: 容器編排驗證比對資料集替身的設定

**Reason**: 替身的設定已移除，沒有東西可以比對。

**Migration**: 由「容器編排驗證比對資料集的部署設定」確認它沒有再出現。
