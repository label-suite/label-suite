## ADDED Requirements

### Requirement: 展示頁展示追蹤碼那一行的樣本

元件展示頁 SHALL 有一個「追蹤碼」區塊（錨點 `#trace-id`），排在「無權限與找不到」與「Token 對照」之間，目錄裡也有指向它的連結。區塊依序展示五個樣本：錯誤橫幅、區塊載入失敗、區段錯誤訊息、錯誤提示、64 字元的長追蹤碼；每個樣本可被測試辨識為「元件、維度、值」。說明句與追蹤碼只用固定的示意字面與示意值；開啟展示頁 MUST NOT 把焦點移到任何樣本。

來源：規格 07-01 §已確認決議 Q26（表單錯誤、區塊載入失敗、區段錯誤訊息與錯誤提示都用同一行）；Scenario 07-01-S78「表單錯誤附上追蹤碼」、07-01-S79「區塊載入失敗附上追蹤碼」、07-01-S80「區段錯誤訊息附上追蹤碼」、07-01-S81「錯誤提示附上追蹤碼」；frontend-agent-rules F5；error-trace-id `ui-design.md` §元件樹 › 元件展示頁。

#### Scenario: 區塊展示五個追蹤碼樣本

- **WHEN** 介面語言為 `zh-TW`，渲染元件展示頁的「追蹤碼」區塊
- **THEN** 區塊依序有 `trace-id-line` 的 `context` 為 `banner`、`block`、`field`、`toast`、`longId` 五個展示項目
- **AND** `banner`、`block`、`field`、`longId` 四個樣本各有一行以「追蹤碼：」開頭的文字，與一個可存取名稱為「複製追蹤碼」的按鈕；`block` 樣本另有一個可存取名稱為「重試」的按鈕

#### Scenario: 錯誤提示樣本按下開啟鈕才出現

- **WHEN** 渲染「追蹤碼」區塊，按下 `toast` 樣本的開啟鈕
- **THEN** 畫面上出現一則 error 提示，提示內最後一列以「追蹤碼：」開頭，旁邊有可存取名稱為「複製追蹤碼」的按鈕

#### Scenario: 目錄有指向追蹤碼的錨點

- **WHEN** 開啟 `/dev/gallery#trace-id`
- **THEN** 目錄中的「追蹤碼」連結帶 `aria-current`，它排在「無權限與找不到」與「Token 對照」之間，指向的區塊是以「追蹤碼」命名的 `section`

#### Scenario: 長追蹤碼樣本不撐破版面

- **WHEN** 視窗寬度分別為 390px 與 1470px，開啟 `/dev/gallery#trace-id`
- **THEN** `longId` 樣本完整顯示 64 個字元的示意追蹤碼，樣本容器與「追蹤碼」區塊的 `scrollWidth` 都不大於各自的 `clientWidth`

#### Scenario: 開啟展示頁不搶焦點到追蹤碼樣本

- **WHEN** 開啟 `/dev/gallery#trace-id`
- **THEN** 焦點不在任何「複製追蹤碼」按鈕或「重試」按鈕上
