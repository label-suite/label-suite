# Spec Delta

## MODIFIED Requirements

### Requirement: 審核設定的編輯

審核設定的編輯 SHALL 有「審核員」與「仲裁者」兩份勾選清單，人選只來自啟用中的審核員；仲裁者清單只列已勾為審核員的人，沒有人時寫「先勾選審核員，才能從中指定仲裁者。」。取消某人的審核員勾選時，他的仲裁者勾選 SHALL 一起取消並以 `role="status"` 說明。編輯區常駐說明仲裁者保留處理仲裁、不收新的審核工作。儲存成功通知「審核設定已更新」。

來源：規格 03-03 §審核設定 第 5–15 條、§卡控機制「想把沒被勾為審核員的人勾成仲裁者」、§邊界情況「把一個同時是仲裁者的人取消審核員勾選」；Scenario 03-03-S142、S143、S144；ui-design §文案「審核設定」。

#### Scenario: 仲裁者人選限審核員

- **WHEN** 專案負責人在「審核設定」編輯狀態，啟用中的審核員有 R1、R2、R3，只勾了 R1、R2
- **THEN** 仲裁者清單只有 R1、R2，沒有 R3

#### Scenario: 取消審核員會連帶取消仲裁者

- **WHEN** R1 同時被勾為審核員與仲裁者，專案負責人取消 R1 的審核員勾選
- **THEN** R1 的仲裁者勾選一起被取消，`role="status"` 顯示「R1已取消審核員，仲裁者也一併取消，儲存後生效。」

#### Scenario: 編輯區講明仲裁者不接新審核

- **WHEN** 專案負責人在「審核設定」編輯狀態閱讀仲裁者清單的說明文字；中文與英文各一次
- **THEN** 有「被指定者保留處理仲裁，不會收到新的審核工作；仲裁時不能裁自己標記過或審過的那一單位。可留空，留空時由專案負責人裁定爭議。」；英文是 `Designated arbiters are reserved for arbitration and receive no new review work; an arbiter cannot rule on a unit they annotated or reviewed. Leave empty to have the project leader rule on disputes.`
