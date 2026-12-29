# Spec Delta

## ADDED Requirements

### Requirement: 審核清單讀作答只有一個出口

審核員清單的讀取 SHALL 只經一個檔案取得作答，而且只有已送出的；從它的 router 與 service 追得到的其他檔案 MUST NOT 讀作答、決策草稿、送出過的審核內容或資料集的內容，樣本的文字只經既有的那一個入口。標記員的清單與工作區 MUST NOT 用到審核清單的任何檔案。分布統計與名稱的算法 MUST NOT 匯入 service、repository、schema 或資料庫。

來源：`AGENTS.md` Hard Rule 6；security-agent-rules S4；`system-design.md` §誰看得到答案、§標記分布統計。

#### Scenario: 審核清單的越界都被擋下

- **WHEN** 分別在審核清單的 service 直接讀作答、讀決策草稿、讀資料集，在標記員的清單匯入審核清單的檔案，在統計的算法匯入 repository，隔一個中性名稱的檔案也各試一次
- **THEN** 檢查每一種都失敗並指出檔案；現在的程式通過
