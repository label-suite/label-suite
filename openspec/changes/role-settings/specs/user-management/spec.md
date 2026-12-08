# Spec Delta

## MODIFIED Requirements

### Requirement: 使用者管理與角色設定兩個分頁

使用者管理頁 SHALL 在頁首下方提供「使用者管理」與「角色設定」兩個分頁，進入時「使用者管理」為目前分頁並顯示全平台帳號列表；點「角色設定」分頁 SHALL 進入角色設定頁 `/admin/role-settings`（規格 06-02），角色設定頁的分頁列同樣是這兩個分頁，「角色設定」為目前分頁。

來源：06-01 §存取與分頁切換 第 1、2 條；06-02 §怎麼進來 第 2 條；Scenario 06-01-S01、S02（role-settings change 接手，原移交自 user-management clarification Q3）。

#### Scenario: 進入系統管理頁

- **WHEN** 系統管理員從側欄進入「系統管理」
- **THEN** 網址為 `/admin/user-management`，「使用者管理」分頁帶 `aria-selected="true"`，下方顯示全平台帳號列表

#### Scenario: 切換到角色設定

- **WHEN** 系統管理員在使用者管理分頁點「角色設定」分頁
- **THEN** 網址為 `/admin/role-settings`，畫面是角色設定頁並顯示角色權限矩陣，沒有落回儀表板
- **AND** 角色設定頁的「角色設定」分頁帶 `aria-selected="true"`，「使用者管理」分頁帶 `aria-selected="false"`
