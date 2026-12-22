# Spec Delta

## ADDED Requirements

### Requirement: 容器編排驗證比對資料集替身的設定

容器編排驗證 SHALL 在起任何服務之前確認：Lite 層恰好只有後端帶 `DATASET_SOURCE_STAND_IN_ENABLED`、值為 `false`，值為空時展開也一樣；正式層沒有任何服務帶它。不符時 MUST 失敗並指出是哪一層。

來源：ADR-008 D11；主規格 `runtime-config`「只有 Lite 層編排把資料集替身的設定傳給後端」。

#### Scenario: 資料集替身的設定傳錯時 CI 失敗

- **WHEN** PR 讓 Lite 層的後端不帶 `DATASET_SOURCE_STAND_IN_ENABLED`、讓它的預設值不是 `false`、讓 Lite 層的其他服務帶它，或讓正式層的任何服務帶它
- **THEN** CI 的容器編排驗證在起任何服務之前失敗，輸出指出是哪一層不符
