# Spec Delta

## MODIFIED Requirements

### Requirement: 功能權限欄只顯示說明並隨語系切換

每一列的 `功能權限` 欄 SHALL 只顯示該鍵在目前語系的說明，MUST NOT 顯示權限鍵的原始名稱；切換語系時說明即時換成另一個語系。英文介面的系統管理員一律寫作 `System Admin`，畫面任何地方 MUST NOT 出現 `Super Admin`。

來源：06-02 §權限鍵 第 10 條、§兩層授權模型 第 5 條、§卡控機制「功能權限欄顯示權限鍵的原始名稱」；06-02-S04、S86。

#### Scenario: 語系切換即時更新

- **WHEN** 系統管理員停在角色設定頁，介面語言從中文切換成英文
- **THEN** 每一列的權限說明即時換成英文說明，沒有任何一列顯示權限鍵原始名稱（例如 `account.profile.view`）
- **AND** 「看資料匯入與版本」與「匯入資料並建立版本」兩列分別顯示 `View data imports and versions` 與 `Import data and create versions`
- **AND** 矩陣欄名與側欄的角色標示都顯示 `System Admin`，頁面文字中沒有 `Super Admin`

#### Scenario: 裁定爭議的說明涵蓋所有情況

- **WHEN** 系統管理員在角色設定頁查看「裁定爭議」那一列的說明；中文與英文各一次
- **THEN** 是「沒有仲裁者可以裁定時，由專案負責人裁定爭議」與 `Adjudicate disputes as project leader when no arbiter can`；沒有出現 `arbiter_ids`
