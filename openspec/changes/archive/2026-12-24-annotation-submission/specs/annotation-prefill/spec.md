# Spec Delta

<!-- 以 #778 的版本為底。 -->

## MODIFIED Requirements

### Requirement: 預填只在開啟時帶入一次

已經有存下的作答時 MUST NOT 帶入預填，空的就是空的。同一筆開著的時候，重新讀取 MUST NOT 再帶入一次，也 MUST NOT 改掉已經填的內容。取消「無法判定」時 SHALL 重新照預填開始；換到別筆再回來時照 `annotation-unsaved-work`。

來源：規格 04-02 §預填 第 1、3 條、Q79、§「無法判定」 第 3 條；`system-design.md` §畫面用這些資料時要守的。

#### Scenario: 重新讀取不蓋掉已改的

- **WHEN** 預填 positive，改成 negative，背景重新讀取完成
- **THEN** 仍是 negative

#### Scenario: 有存下的作答就不帶入

- **WHEN** 預填 positive，取消選取後存草稿，重新打開
- **THEN** 沒有選取任何標籤，沒有帶入 positive，也沒有預填的說明
