# Spec Delta

## MODIFIED Requirements

### Requirement: 密碼區塊依有無本地密碼顯示欄位

「編輯個人資料與密碼」開著時，帳號有本地密碼的密碼設定區塊 SHALL 顯示現有密碼、新密碼、確認新密碼三欄與「修改密碼」按鈕；帳號沒有本地密碼時 SHALL 不顯示現有密碼欄，只有新密碼與確認新密碼兩欄，顯示資訊橫幅「設定密碼後即可同時使用電子郵件與密碼登入」，按鈕為「設定密碼」。那一格被關掉（`canEdit` 為 `false`）時，不論有沒有本地密碼，區塊 SHALL 只留標題「密碼設定」、留在原位，MUST NOT 顯示任何密碼欄、按鈕或那則資訊橫幅。

來源：規格 01-04 §密碼設定 第 1、5、7 條、§卡控機制「帳號還沒有密碼（已連結 Google 的）」、§已確認決議 Q14；Scenario「Google 帳號不顯示現有密碼欄」（01-04-S42）；`ui-design.md` §原型與規格的落差 第 4 條（橫幅字面以原型為準）；`api-contract.md` §getCurrentProfile `hasPassword`；規格 01-04 §權限設定收窄這一頁時 第 7、8、14 條、Q62、Q66；Scenario 01-04-S202、S203 的密碼設定部分。

#### Scenario: 有本地密碼時顯示三欄

- **WHEN** 有本地密碼、`canEdit` 為 `true` 的使用者開啟 `/account/profile`
- **THEN** 密碼設定區塊有「現有密碼」「新密碼」「確認新密碼」三欄與「修改密碼」按鈕，沒有資訊橫幅

#### Scenario: Google 帳號不顯示現有密碼欄

- **WHEN** 帳號已連結 Google、沒有本地密碼（`GET /api/v1/current-profile` 的 `data.hasPassword` 為 `false`）的使用者查看密碼設定區塊
- **THEN** 只有「新密碼」與「確認新密碼」兩欄，沒有「現有密碼」欄
- **AND** 區塊顯示「設定密碼後即可同時使用電子郵件與密碼登入」，按鈕文字是「設定密碼」

#### Scenario: 鎖住時密碼設定只留標題

- **WHEN** 權限設定關掉 `account.profile.edit`、`account.profile.view` 開著，有本地密碼的使用者查看密碼設定區塊
- **THEN** 區塊只有標題「密碼設定」，仍在「偏好設定」之後、「通知設定」之前
- **AND** 區塊裡沒有三個密碼欄，也沒有任何按鈕

#### Scenario: 鎖住時沒有本地密碼也只留標題

- **WHEN** `account.profile.edit` 被關掉，已連結 Google、沒有本地密碼的使用者查看密碼設定區塊
- **THEN** 區塊只有標題「密碼設定」，沒有密碼欄、「設定密碼」按鈕與「設定密碼後即可同時使用電子郵件與密碼登入」
