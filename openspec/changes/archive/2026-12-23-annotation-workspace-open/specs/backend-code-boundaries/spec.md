# Spec Delta

## ADDED Requirements

### Requirement: 標記工作區的讀取碰不到作答與整個任務的進度

標記工作區三個讀取的程式 MUST NOT 使用作答內容的出口、標記進度與整個任務的合計；讀資料集 SHALL 只經產生樣本文字的那一處。檢查 SHALL 從這幾個讀取的入口沿著匯入找到每一個用到的檔案。違反時檢查 MUST 失敗，並指出檔案與被禁止的來源。

來源：`AGENTS.md` Hard Rule 6；security-agent-rules S4、S5；`system-design.md` §測試「靜態檢查」。

#### Scenario: 工作區的三種越界都被擋下

- **WHEN** 樣本程式在標記工作區的讀取裡分別使用作答內容的出口、標記進度的合計，以及直接讀資料集
- **THEN** 三種都讓檢查失敗，各指出檔案；經另一個中性名稱的檔案間接讀作答也一樣；現有的程式通過
