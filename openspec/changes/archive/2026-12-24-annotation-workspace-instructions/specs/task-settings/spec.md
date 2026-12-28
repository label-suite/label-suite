# Spec Delta

<!-- 以主規格為底；#778 的 delta 改的是別條。2026-12-24 比過。 -->

## MODIFIED Requirements

### Requirement: 指引附件只以版本、組別與序號下載

下載指引附件 SHALL 對專案負責人與審核員回 `200` 與附件本身（不是 JSON），標頭帶存著的 `Content-Type`、`Content-Disposition: attachment` 與原檔名、`X-Content-Type-Options: nosniff`、`Cache-Control: private, no-store`。版本不是這個任務的、組別不是 `annotator` 或 `reviewer`、序號超出或格式不對，以及檔案不在儲存裡，SHALL 一律回 `404 NOT_FOUND`。它 MUST NOT 接受物件鍵或檔案路徑。儲存本身故障是 `500 INTERNAL_ERROR`。

來源：規格 03-03 §標記說明 第 2 條；`AGENTS.md` Hard Rule 6；api-contract §getTaskGuidelineAttachment；issue #1280 規劃時的決定。

#### Scenario: 審核員下載審核員那一組的附件

- **WHEN** 審核員下載目前版本 `reviewer` 那一組的第 0 個附件
- **THEN** 回 `200`，本文是上傳時的位元組，`Content-Disposition` 是 `attachment` 並帶原檔名，`X-Content-Type-Options` 是 `nosniff`

#### Scenario: 不存在的版本、組別或序號

- **WHEN** 專案負責人分別以 `versionNo=99`、`versionNo=abc`、`group=leader`、`index=7` 下載
- **THEN** 四次都回 `404 NOT_FOUND`，回應本文除 `traceId` 與 `timestamp` 外相同

#### Scenario: 拿別的任務的版本下載不到

- **WHEN** 專案負責人以任務 T 的路徑帶任務 U 才有的版本號下載
- **THEN** 回 `404 NOT_FOUND`

#### Scenario: 附件不在儲存裡

- **WHEN** 附件的紀錄還在而檔案已經不在儲存裡，專案負責人下載它；另一次儲存讀不到磁碟
- **THEN** 前者是 `404 NOT_FOUND`，和不存在的序號除 `traceId` 與 `timestamp` 外相同，紀錄檔有一行、沒有檔名；後者是 `500 INTERNAL_ERROR`
