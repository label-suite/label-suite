# Spec Delta

## MODIFIED Requirements

### Requirement: 只有 PDF 可以在頁面裡直接載入

檔案 SHALL 原封不動地給，帶存著的類型、原檔名、長度、`nosniff` 與 `private, no-store`。只有 PDF 可以內嵌，其他類型一律當成下載；存著的類型不在支援的五種裡時，SHALL 當成一般的二進位檔下載，檔案清單照常列出它，但點了只說打不開。能執行程式的檔案 MUST NOT 被內嵌。標記員與審核員讀到的規則相同。

來源：規格 03-02 §標記說明 第 4–6 條；security-agent-rules S6；`system-design.md` §檔案怎麼給；clarification R3。

#### Scenario: 每一種類型的標頭

- **WHEN** 標記員讀 PDF、PNG、JPEG、WebP 與 Markdown 各一份，檔名含中文、引號與換行字元
- **THEN** 只有 PDF 是 `inline`，其他是 `attachment`；檔名以百分比編碼，每一份都有長度、`nosniff` 與 `Cache-Control: private, no-store`，內容和上傳時的位元組相同

#### Scenario: 不認得的類型

- **WHEN** 一個檔案存著的類型是 `text/html`
- **THEN** 給的是 `application/octet-stream` 與 `attachment`，不會被當成網頁
- **AND** 工作區照常打開，清單列出那個檔案；點它顯示「無法開啟「{檔名}」。標記可以照常進行。」、沒有追蹤碼那一行，沒有送出讀檔案的請求

#### Scenario: PDF 不下載兩次

- **WHEN** 打開一份 20 MB 的 PDF
- **THEN** 先問狀態的那一次在收到標頭後就停止，收到的遠小於檔案；伺服器停止讀檔並關掉它

#### Scenario: 審核員讀檔案的規則相同

- **WHEN** 審核員分別讀兩組說明裡的 PDF、PNG 與存著 `text/html` 的檔案
- **THEN** 標頭與標記員讀到的規則相同：只有 PDF 是 `inline`，`text/html` 以 `application/octet-stream` 下載
