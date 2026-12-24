# Spec Delta

<!-- 以主規格為底；#1317 改的是 container-runtime，不是這一條。2026-12-24 比過。 -->

## MODIFIED Requirements

### Requirement: 每個安全標頭只出現一次

公開入口的每一個回應中，「安全標頭的完整值」所列的每個標頭 MUST 恰好出現一次；上游回應若帶同名標頭，最終回應 MUST NOT 出現兩個值。

來源：issue #568 §驗收條件 2；nginx-security-headers clarification Q4、system-design D3。

#### Scenario: 經後端轉發的回應沒有重複的安全標頭

- **WHEN** 對公開入口送出 `GET /api/v1/health` 與 `GET /api/v1/does-not-exist`，逐行讀取原始回應標頭
- **THEN** 兩個回應中七個標頭各恰好一行

#### Scenario: 檔案下載沒有重複的安全標頭

- **WHEN** 對公開入口下載任務詳情的指引附件，並讀標記工作區的一份 PDF、圖片與 Markdown 說明，逐行讀取原始回應標頭
- **THEN** 每個回應中七個標頭各恰好一行，值和「安全標頭的完整值」相同
