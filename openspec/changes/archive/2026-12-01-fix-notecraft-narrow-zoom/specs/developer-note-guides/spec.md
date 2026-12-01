## ADDED Requirements

### Requirement: 文件圖解的放大檢視可直接關閉

共用放大檢視 SHALL 讓讀者在 390 px 與 1440 px 寬度看見完整的關閉及 PNG 匯出按鈕，並可點擊關閉或以 Escape 回到筆記。來源為 [Issue #870](https://github.com/label-suite/label-suite/issues/870)。

#### Scenario: 在 390 px 視窗點擊關閉

- **WHEN** 讀者在 390 px 寬的視窗開啟文件圖解的放大檢視
- **THEN** 關閉及 PNG 匯出按鈕完整位於視窗內，點擊關閉按鈕後覆蓋層消失，圖解回到筆記內

#### Scenario: 在桌面視窗點擊關閉

- **WHEN** 讀者在 1440 px 寬的視窗開啟文件圖解的放大檢視
- **THEN** 可見檔名、拖曳與縮放提示、PNG 匯出及關閉按鈕，點擊關閉按鈕後圖解回到筆記內

#### Scenario: 在兩種視窗以 Escape 關閉

- **WHEN** 讀者在 390 px 或 1440 px 寬的視窗開啟放大檢視後按 Escape
- **THEN** 覆蓋層消失，圖解回到筆記內
