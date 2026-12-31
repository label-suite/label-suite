# Spec Delta

## MODIFIED Requirements

### Requirement: 定稿卡寫出結果與依據

經仲裁、負責人裁定或例外收尾定稿的卡 SHALL 依序有「標記員原答案」「最終結果」「定稿依據」；依據 SHALL 出現過的各寫一次；專案負責人裁定的 MUST NOT 寫成仲裁，而且 SHALL 寫出是哪一種情況；沒有爭議過而定稿的 MUST NOT 有依據。一起不列入的關係 SHALL 各有一列，不論有沒有爭議；連帶「無法判定」SHALL 只有一列，不逐筆寫。答案是空的寫「（無）」。採用的那一側沒有那一項時，結果裡沒有它。被排除的項 SHALL 寫「排除於資料集」，MUST NOT 有依據。

來源：規格 04-02 §定稿結果卡 第 6、8、9 條、Q42、Q127、Q129；`ui-design.md` N3；04-02-S338、S368、S372、S472、S483；03-03-S297。

#### Scenario: 經仲裁的定稿卡有三段

- **WHEN** 某單位有一個爭議項，仲裁採用審核員答案後定稿；查看定稿卡與流程抽屜，中文與英文各一次
- **THEN** 依序有「標記員原答案」「最終結果」「定稿依據」，依據寫「仲裁採用審核員答案」（`Arbitration adopted the reviewer answer`）；抽屜標的是仲裁那一條路

#### Scenario: 不列入的關係各一列

- **WHEN** 承「關係跟著實體不列入」的 (1) 與 (2)，查看定稿卡；中文與英文各一次；另看「關係全部不見也定稿」的那一個
- **THEN** (1) 有一列「左心耳→位於→心房：用到的實體不在最終答案裡，一起不列入」（`左心耳→位於→心房: left out because an entity it uses is not in the final answer`）；(2) 只有一列「關係識別一併記為無法判定，共用實體辨識的理由。」；最後一個的關係識別寫「（無）」（`(none)`）

#### Scenario: 沒有標的那一側在定稿卡寫同一個字

- **WHEN** 審核員刪掉「心房」，仲裁者採 B 而定稿；審核員查看
- **THEN** 衝突歷程那一列的審核員那一側是「不標這一項」；最終結果沒有「心房」

#### Scenario: 收尾的定稿卡寫出依據

- **WHEN** 某單位三項爭議：一項仲裁採標記員、一項在例外池採審核員、一項在例外池排除；另一個單位以自訂答案定稿；中文與英文各一次
- **THEN** 第一個的依據恰有「仲裁採用標記員答案」與「例外池採用審核員答案」（`Exception pool adopted the reviewer answer`），排除的寫「排除於資料集」；第二個是「例外池採用自訂答案」（`Exception pool adopted a custom answer`）；流程抽屜都標例外那一條路

#### Scenario: 仲裁者都不能裁時由負責人裁定到定稿

- **WHEN** 某單位有兩個爭議項；分三種：(1) 任務唯一啟用中的仲裁者就是審過它的審核員；(2) 沒有啟用中的仲裁者；(3) 唯一啟用中的仲裁者就是標記它的標記員；專案負責人一項採標記員、一項採審核員；審核員開啟定稿卡，中文與英文各一次
- **THEN** 三種都已定稿，沒有「仲裁採用」；(1)、(3) 的依據是「負責人裁定採用標記員答案（仲裁者都標記過或審過這個單位）」（`Leader adjudication adopted the annotator answer (every arbiter annotated or reviewed this unit)`）與審核員那一句；(2) 是「……（無指定仲裁者）」（`... (no arbiter designated)`）兩句
- **AND** 狀態軌的那一條線是「負責人裁定後」（`After leader ruling`），沒有「仲裁後」；流程抽屜寫「此單位經由「修正或無法裁決」進入爭議，專案負責人裁定後定稿。」（`This unit entered a dispute through “Modified or cannot adjudicate” and was finalized after the project leader ruled on it.`）

#### Scenario: 負責人裁定可辨識

- **WHEN** 沒有啟用中的仲裁者，負責人裁定定案之後，名冊才加了一位仲裁者；查看定稿卡與只能看的卡
- **THEN** 來源仍是「無指定仲裁者」那一種（匯出由 #1260 驗）
