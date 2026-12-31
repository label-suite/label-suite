# Spec Delta

## ADDED Requirements

### Requirement: 任務詳情讀別人的作答只有一個出口

任務詳情讀別人已提交作答 SHALL 只經一個出口；看作答的人的身分 SHALL 只在同一個出口建立。讀已提交作答的共用資料層 SHALL 只有這個出口與審核員清單的出口能用。違反時檢查 MUST 失敗，並指出檔案與是哪一種寫法。讀到作答內容的檔案 SHALL 照既有的規定列進「答案隔離」的名單。

來源：`AGENTS.md` Hard Rule 6；security-agent-rules S4；`system-design.md` §什麼一定不會出現；clarification P6、V1、V14；主規格「審核清單讀作答只有一個出口」；規格 04-01 第 71 條；#1279、#1317 移交。

#### Scenario: 繞過出口的寫法都被擋下

- **WHEN** 樣本程式在別的檔案分別：使用讀已提交作答的共用資料層、自己建立看作答的人的身分（各含換過名字的 import）
- **THEN** 都讓檢查失敗並指出檔案；現有的程式通過

#### Scenario: 標記員用的讀取碰不到這個出口

- **WHEN** 標記清單或標記工作區的讀取，直接或經由別的檔案使用這個出口
- **THEN** 既有的檢查失敗，指出那個檔案
