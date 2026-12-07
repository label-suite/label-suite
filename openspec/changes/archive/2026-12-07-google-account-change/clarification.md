# Clarification

## 檢查範圍

關卡模式：system-analysis、system-design、ui-design、api-contract、proposal。specs、design、tasks 尚未產生，相關檢查項標「後續產物」。

`sa` 的 7 條待決問題已在規劃期間處理完：第 1、2、3、5、7 題由維護者 2026-12-07 裁定（#953 留言「實作規劃中的決定」與 Ready gate 留言），第 4、6 題是主 session 技術決定 T1、T2；需要改規格的部分已由 PR #956、#965 合併進 `docs/specs/`。`sd` 的技術決定 D1–D10 由主 session 依常設授權採用，其中 D2–D4 在下方列明。因此本關卡沒有新的 Q。

## 檢查結論

| 面向             | 結論                                                                                                                                                           | 問題數 |
| :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----- |
| 規格完整性       | 問題：system-analysis 範圍仍寫 40 條、待決問題文字過期，已退回 `sa`（P1）；proposal 的 45 條涵蓋規格 01-04、01-05、01-01 本次所有條目                          | 1      |
| API Contract     | 通過：兩個新端點的欄位、錯誤碼、授權（`account.profile.edit`，PRD 01 帳號 E (o)）、不揭露其他帳號都有寫；operationId 動詞加資源且唯一                          | 0      |
| 邏輯一致性       | 問題：system-design 關鍵情境表缺 `01-04-S170`～`S173`、`01-01-S56`（P2）；ui-design 仍寫「由本單補 Logic Flow」（P3）。行為本身一致                            | 2      |
| 可行性           | 通過：沿用既有 Google 流程、重新驗證次數、登入狀態撤銷、稽核紀錄與寄信機制；`router/profile.py` 拆出 `router/google_link.py` 以守 400 行上限（B11）            | 0      |
| 邊界情況         | 通過：取消、驗證不通過、已連在別的帳號、選到同一個、沒有密碼、繞過畫面、併發刪除或停用（沿用 #942 鎖定再檢查）、寄信失敗都有對應                               | 0      |
| 跨功能影響       | 通過：登入的自動連結（01-01）、所有裝置重新登入（01-05）、使用者管理異動紀錄不顯示（06-01，負向驗收）、稽核個資清除（06-02）都有寫；無資料表變更、無 migration | 0      |
| 可測試性         | 通過：每條 Scenario 能以後端 integration（雙資料庫）、前端 Vitest、Playwright 覆蓋；後續產物需逐條對應                                                         | 0      |
| 規格範圍         | 通過：不改 PRD、prototype；`docs/specs/` 的需求已由規格 PR 定案，本 change 不再改                                                                              | 0      |
| 任務設定驅動     | 通過：不涉任務類型                                                                                                                                             | 0      |
| 測試集答案不外露 | 通過：只涉帳號自己的資料，標記員碰不到任何答案                                                                                                                 | 0      |

## 決議（Q）

無。

主 session 技術決定（常設授權，2026-12-07）：

- **T1** 通知信沿用其他帳號通知信的既有寄信機制；規格 01-04 Q59 的「不重寄」指寄送失敗後不另外補寄。
- **T2** ADR-004 D5 整段改寫，含背景理由與「什麼情況要重新討論」。
- **D2** 選到同一個 Google 帳號回 409 `ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED`，前端顯示資訊橫幅；不回 2xx，因為什麼都沒寫入。
- **D3** 稽核動作 `user.google_linked`、`user.google_changed` 用 `event` 型別加 details，不用 `change`：兩個 Google 帳號可能回報相同 Email，`change` 型別在前後相同時不寫紀錄。
- **D4** 平台沒記下的 Google Email 以 Google 回報的原始值補上，截到 1024 字（稽核註冊上限），確保更換紀錄的「之後」與通知信一定有值。

## 已修正（P）

| 編號 | 位置                                          | 問題                                                             | 修正                                             |
| :--- | :-------------------------------------------- | :--------------------------------------------------------------- | :----------------------------------------------- |
| P1   | `system-analysis.md` §範圍、§待決問題 1、5、7 | 範圍 40 條未含 PR #965 新增的 5 條；文字仍寫「後續規格 PR 會改」 | 退回 `sa`：改為 45 條，文字改為已由 PR #965 寫入 |
| P2   | `system-design.md` §關鍵情境                  | 缺 `01-04-S170`～`S173`、`01-01-S56` 的落點                      | 退回 `sd`：補列對應到 D4、D10 與既有序列圖分支   |
| P3   | `ui-design.md` 頁面表                         | 仍寫「由本單同步補模組 Logic Flow」                              | 退回 `ui-ux`：改為已由 PR #965 完成              |

## 移出本次的驗收標準

無。

## 交給後續產出

- specs：MODIFIED `google-account-link`、`account-login`、`login-session`；Requirement 標題逐字對照 `openspec/specs/` 現有標題，新增的用 ADDED；Scenario 名稱沿用規格頁驗收標準的名稱，45 條逐條對到。
- specs：`audit-log`、`mail-delivery`、`user-management`、`account-email-change`、`password-reset` 不改 requirement；`01-04-S168` 以負向測試驗證異動紀錄不出現。
- design：寫明 D1–D10 與 T1、T2，並說明 `router/profile.py` 拆檔理由。
- tasks：依角色標記（backend-developer、frontend-developer、technical-writer）；後端每組雙資料庫驗證；併發刪除或停用的競態測試沿用 #942 的寫法；前端 i18n 五個鍵中英逐字對規格；Playwright 覆蓋更換成功、選到同一個、失敗、沒有密碼的提示。
- tasks：technical-writer 改寫 ADR-004 D5（T2），並核對常駐文件五份與實作一致。
- tasks：不得列本機 `notecraftapp build`，文件以 CI `docs-site` 為準。
