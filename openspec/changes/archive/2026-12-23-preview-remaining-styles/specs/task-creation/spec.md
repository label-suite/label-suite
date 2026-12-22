# Spec Delta

## ADDED Requirements

### Requirement: 檔案列的移除鈕滑過變紅

第一步資料集檔案與第四步附件的移除鈕，滑鼠移上去時 SHALL 變紅；任務詳情標記說明的附件移除鈕 SHALL 相同。「預覽資料集」不是移除，滑過 MUST 維持原本的顏色，靜態字色與旁邊的移除鈕相同。按鈕的大小、可存取名稱、停用的條件與按下的結果不變。

來源：issue #1177 與維護者 2026-12-22 的裁定（#1164 第 5 題）；原型 `.upload-file-remove`、`.guideline-item-remove`、`.upload-file-preview-btn`；ADR-005 D3、D4；frontend-agent-rules F5、F6；規格 03-02、03-03 沒有這些樣式的條文。

#### Scenario: 資料集檔案列的兩顆按鈕

- **WHEN** 上傳一個讀得到的資料集檔案，讀取「預覽資料集」與移除鈕的計算樣式，再把滑鼠依序移上去
- **THEN** 靜態時兩者都是透明底、字色 `--color-ink-muted`
- **AND** 滑鼠移上去時移除鈕的字色是 `--color-error`、底色 `--color-error-bg`；「預覽資料集」的字色是 `--color-primary-strong`、底色 `--color-primary-soft-bg`

#### Scenario: 附件的移除鈕

- **WHEN** 分別在新增任務第四步與任務詳情標記說明的編輯畫面加一個附件，把滑鼠移到移除鈕上
- **THEN** 兩頁的字色都是 `--color-error`、底色都是 `--color-error-bg`；移開後回到透明底、字色 `--color-ink-muted`
- **AND** 視窗寬度為 390px 時移除鈕仍在該列最右邊、完整可見
