# iaa-metric-registry Specification

## Purpose

定義平台唯一的一份登錄表：每種輸出類型用哪個一致性指標、預設門檻是多少，以及一個任務真正生效的門檻怎麼算，讓任務設定、試標回合與分析報告讀到同一個名稱與同一個數字。

用詞：「預設門檻」是登錄表給某個輸出類型的門檻，「目標門檻」是專案負責人替某個任務填的值，「生效門檻」是判定與顯示用的那一個數字。

## Requirements

### Requirement: 每種輸出類型登錄一個指標與預設門檻

登錄表 SHALL 替平台名單上的每一種輸出類型登錄恰好一種狀態：有指標也有預設門檻、有指標但還沒有門檻、永久沒有自動指標。指標名稱有中英文，隨請求語言回覆；預設門檻是 0 到 1 的數字。登錄兩階門檻的類型 SHALL 只登錄判定用的那一階，參考線 MUST NOT 登錄成門檻。

來源：規格 05-02 §八種輸出類型各自的主指標與門檻 第 1、2、5、7–9、11、12 條、§自由文字：永久沒有自動指標 第 1、4 條、§序列標註：算得出來，但還沒有門檻 第 4、5 條；規格 03-03 Q24；維護者 2026-12-22 裁定（issue #1115）（字面 G1）。

#### Scenario: 八種輸出類型的指標與預設門檻

- **WHEN** 以 `Accept-Language: zh-TW` 讀取建立選項，查看每個輸出類型的 `agreementMetric`
- **THEN** `single_label` 與 `multi_label` 是 `{ "name": "Krippendorff's Alpha（nominal）", "defaultThreshold": 0.8 }`
- **AND** `single_dimension` 是 `ICC（2,1）（Intraclass Correlation Coefficient）` 與 `0.75`，`multi_dimension` 是 `ICC（Intraclass Correlation Coefficient）` 與 `0.8`
- **AND** `entity_recognition` 是 `Pairwise Entity-level F1（strict）` 與 `0.8`，`relation_identification` 是 `Pairwise Triple-level F1` 與 `0.75`
- **AND** `sequence_tagging` 是 `{ "name": "Krippendorff 單位化 u-α", "defaultThreshold": null }`，`free_text` 是 `null`

#### Scenario: 指標名稱隨語言

- **WHEN** 以 `Accept-Language: en` 讀取同一份選項
- **THEN** 名稱依上一個情境的順序是 `Krippendorff's Alpha (nominal)`、`Krippendorff's Alpha (nominal)`、`ICC(2,1) (Intraclass Correlation Coefficient)`、`ICC (Intraclass Correlation Coefficient)`、`Pairwise Entity-level F1 (strict)`、`Pairwise Triple-level F1`、`Krippendorff's Unitizing u-α`，`free_text` 仍是 `null`
- **AND** 每個 `defaultThreshold` 都和中文回應相同

#### Scenario: 還沒有門檻與沒有自動指標是兩種狀態

- **WHEN** 查看 `sequence_tagging` 與 `free_text` 的 `agreementMetric`
- **THEN** 前者是有 `name` 的物件而 `defaultThreshold` 是 `null`，後者整個是 `null`

### Requirement: 登錄內容不合規則時服務起不來

登錄內容 SHALL 在服務啟動時檢查，不合規則 MUST 讓啟動失敗並列出全部問題，不得等到請求才回錯誤，也不得以預設值補上。「還沒有門檻」只能以不寫預設門檻表示。

來源：`AGENTS.md` Hard Rule 5；規格 05-02 §序列標註：算得出來，但還沒有門檻 第 5 條；ADR-006 D1。

#### Scenario: 缺少或寫錯登錄內容

- **WHEN** 分別以下列內容啟動：某個輸出類型沒有寫一致性指標、指標是一段文字、指標少了英文名稱、指標多了一個拼錯的 `default_treshold`
- **THEN** 每一次都啟動失敗，錯誤指出是哪一個輸出類型

#### Scenario: 預設門檻不合法

- **WHEN** 預設門檻分別是 `-0.1`、`1.1`、NaN、無限大、`true`、字串 `"0.8"`、`null`
- **THEN** 每一次都啟動失敗

#### Scenario: 0 與 1 是合法的預設門檻

- **WHEN** 預設門檻分別是 `0` 與 `1`
- **THEN** 服務正常啟動，選項裡的 `defaultThreshold` 分別是 `0` 與 `1`

### Requirement: 補登門檻或新增輸出類型只改登錄資料

替某個輸出類型補登預設門檻，或在平台名單加一種帶著指標的輸出類型，SHALL 只需要改登錄資料。程式 MUST NOT 依輸出類型的識別或名稱決定用哪個指標、有沒有門檻或屬於哪一種狀態，也 MUST NOT 需要改任何任務的資料。

來源：`AGENTS.md` Hard Rule 5；規格 03-03 §抽樣設定 第 12 條、§邊界情況「某個輸出類型之後被登錄了預設門檻」。

#### Scenario: 替還沒校準的輸出類型補登預設門檻

- **WHEN** 任務有 `sequence_tagging`，服務改以替它登錄了預設門檻 `0.65` 的內容啟動，專案負責人再讀任務設定並以 `0.7` 儲存它的目標門檻
- **THEN** 儲存前它的生效門檻是 `0.65`，儲存成功後是 `0.7`；兩次之間沒有改過這個任務的資料

#### Scenario: 名單多一種輸出類型

- **WHEN** 服務以多一種 `probe_output`、指標名稱「測試指標」、預設門檻 `0.6` 的內容啟動
- **THEN** 選項裡 `probe_output` 的 `agreementMetric` 是 `{ "name": "測試指標", "defaultThreshold": 0.6 }`

### Requirement: 生效門檻有填取目標門檻沒填取預設門檻

一個任務的每個輸出類型 SHALL 只有一個生效門檻：專案負責人填過目標門檻就是那個值，沒填就是登錄的預設門檻。達標、高風險的判定與任何顯示都 SHALL 使用生效門檻，MUST NOT 另外比對預設門檻。沒有填過的任務 MUST NOT 替它存一份預設門檻。

來源：維護者 2026-12-22 裁定（issue #1115）：判斷用的門檻；規格 03-03 §抽樣設定 第 10 條、Q57；規格 05-02 §八種輸出類型各自的主指標與門檻 第 8 條。

#### Scenario: 有填與沒填

- **WHEN** 任務有實體辨識與關係識別，只有實體辨識填過 `0.9`，專案負責人讀取任務設定
- **THEN** 實體辨識的生效門檻是 `0.9`，關係識別是 `0.75`、目標門檻是 `null`

#### Scenario: 填 0 也算有填

- **WHEN** 實體辨識的目標門檻是 `0`
- **THEN** 它的生效門檻是 `0`，不是 `0.8`

#### Scenario: 預設門檻之後改了數字

- **WHEN** 服務改以實體辨識預設門檻 `0.85` 的內容啟動，一個任務沒填過、另一個任務填過 `0.9`
- **THEN** 前者的生效門檻變成 `0.85`，後者仍是 `0.9`

### Requirement: 沒有預設門檻就沒有生效門檻

輸出類型沒有登錄預設門檻時，生效門檻 SHALL 是「沒有」，即使任務還存著以前填的目標門檻也一樣。任何回應與畫面 MUST NOT 以 0、0.80 或其他數字代替。

來源：規格 05-02 §序列標註：算得出來，但還沒有門檻 第 2、5 條、§達標顏色只給真的有門檻的型別；規格 03-03 §抽樣設定 第 11 條。

#### Scenario: 還沒校準與沒有自動指標的輸出類型

- **WHEN** 任務有序列標註與自由文字，專案負責人讀取任務設定
- **THEN** 兩者的目標門檻與生效門檻都是 `null`

#### Scenario: 存著舊的目標門檻但預設門檻已經拿掉

- **WHEN** 任務的實體辨識存著 `0.9`，服務改以實體辨識沒有預設門檻的內容啟動
- **THEN** 它的生效門檻是 `null`，任務的資料沒有改變

### Requirement: 登錄表唯讀且不帶任務資料

平台 MUST NOT 提供任何修改登錄表的端點或畫面。登錄內容 SHALL 是全平台相同的設定，MUST NOT 含任務、樣本、計算結果或答案；某個任務的目標門檻與生效門檻 MUST NOT 出現在能新增任務的人都讀得到的回應裡。

來源：`AGENTS.md` Hard Rule 6；PRD §權限矩陣「03 任務詳情」標記員 `—`；規格 03-03 §抽樣設定 第 9 條。

#### Scenario: 標記員從建立選項只讀得到平台設定

- **WHEN** 任務「金標任務」的實體辨識目標門檻是 `0.4321`、資料含標準答案 `gold_label`，這個任務的標記員（可以新增任務）讀取建立選項
- **THEN** 回 `200`，實體辨識的 `defaultThreshold` 是 `0.8`；回應本文找不到 `0.4321`、`gold_label`、「金標任務」、`targetThreshold` 或 `effectiveThreshold`

#### Scenario: 介面描述沒有修改登錄表的操作

- **WHEN** 查看後端匯出的介面描述文件
- **THEN** `agreementMetric` 只出現在讀取建立選項與讀取設定選項的回應，沒有任何請求內容帶它
