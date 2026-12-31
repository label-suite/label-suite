# Spec Delta

## ADDED Requirements

### Requirement: 讀自己草稿與算分布的程式各有界線

讀看的人自己草稿的資料層 SHALL 只有任務詳情讀作答的那個出口能用，審核員清單也 MUST NOT 使用。算標記分布、上下界與換標籤名稱的程式 MUST NOT 使用資料庫、那個出口或回應的格式。違反時檢查 MUST 失敗，並指出檔案與是哪一種寫法。

來源：`AGENTS.md` Hard Rule 6；security-agent-rules S4；規格 04-01 第 71 條；#1258 clarification V1、V14、V15；主規格「任務詳情讀別人的作答只有一個出口」（#1258）。

#### Scenario: 繞過草稿出口的寫法都被擋下

- **WHEN** 樣本程式在別的檔案使用讀自己草稿的資料層（含換過名字的 import）；另一個在算上下界的檔案裡使用資料庫或那個出口；再一個讓審核員清單使用讀自己草稿的資料層
- **THEN** 都讓檢查失敗並指出檔案；現有的程式通過
