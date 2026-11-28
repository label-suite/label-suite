# Spec Delta

## ADDED Requirements

### Requirement: 寄信服務的位址可在非正式層換成替身

設了 `RESEND_API_BASE_URL` 時，當場寄與背景工作對寄信服務的每一次請求 SHALL 送到該位址下的同一個寄信路徑，請求的標頭、冪等鍵與內容與送到正式位址時相同；未設時送到正式位址。這個設定只在非正式層可用（見 `runtime-config`），寄信紀錄 MUST NOT 含這個位址。

來源：self-register clarification D2；`system-design.md` §技術待決問題 T9；backend-agent-rules B10；security-agent-rules S9。

#### Scenario: 設了替身位址時信送到替身

- **WHEN** Lite 層以 `RESEND_API_BASE_URL=http://127.0.0.1:<替身埠>` 與齊全的寄信設定啟動，呼叫端以排入背景（eager）交出一封信
- **THEN** 替身恰好收到一次寄信請求，帶 `Idempotency-Key` 與設定的寄件人、收件者、主旨、純文字內文
- **AND** 全部紀錄輸出都不含替身的位址

#### Scenario: 沒設替身位址時送到正式位址

- **WHEN** 不設 `RESEND_API_BASE_URL`，以替身攔截所有對外請求後交出一封信
- **THEN** 唯一的寄信請求送往寄信服務的正式位址

## MODIFIED Requirements

### Requirement: 信件參數與紀錄不含測試集答案

寄信工作的參數 SHALL 只有信件識別碼與信件的五個內容欄位，MUST NOT 含任何資料庫識別碼，背景工作 MUST NOT 依參數回頭讀取業務資料，因此不做 B9「在自己的行程裡重新查權限與資料版本」。寄信參數、信件內容與寄信紀錄 MUST NOT 含標準答案或測試集辨識資訊；每個寄信的消費者 change 在其 clarification 第 10 面向對信件內容負責。寄信能力本身 MUST NOT 提供任何端點。

來源：`AGENTS.md` Hard Rule 6；security-agent-rules S6；backend-agent-rules B9；email-celery-worker clarification §檢查結論「測試集答案不外露」；self-register（消費者新增端點後，原「change 前後 `openapi.json` 位元組相同」的判準改為不得有屬於寄信能力的端點）。

#### Scenario: 寄信參數只有信件識別碼與內容欄位

- **WHEN** 呼叫端以排入背景交出一封信，讀取送進佇列的工作參數
- **THEN** 參數的鍵恰為信件識別碼與收件者、主旨、純文字內文、HTML 內文、種類，沒有其他鍵

#### Scenario: 寄信入口到不了測試集答案

- **WHEN** 寄信能力的程式 import 任一業務模組（例如保存測試集答案的模組），執行後端分層檢查
- **THEN** 檢查以非 0 結束，指出「Mail entry does not import modules」被違反

#### Scenario: 寄信能力不新增標記員能到達的端點

- **WHEN** 列出匯出的 `openapi.json` 中所有操作的 tag 與路徑
- **THEN** 沒有任何操作的 tag 是 `mail`，也沒有任何路徑含 `/mail`
