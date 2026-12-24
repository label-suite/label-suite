# Spec Delta

## ADDED Requirements

### Requirement: 每一次回到只給未登入的人的頁面都會轉走

已登入的人每一次來到登入頁、註冊頁、申請頁或設定密碼頁，不論前一次轉走是不是剛發生，畫面 SHALL 再以取代歷史紀錄的方式前往 `/dashboard/dashboard`，MUST NOT 停在空白畫面。歷史紀錄的筆數 MUST NOT 增加，最後 SHALL 停在儀表板，MUST NOT 來回轉個不停；帶 `taskInvitation` 的連結 MUST NOT 因此再取用一次。

來源：規格 01-01 §登入頁 第 9 條、§已確認決議 Q3；Scenario「已登入的人開登入頁直接進儀表板」；Issue #1457。

#### Scenario: 連按兩次上一頁也會進儀表板

- **WHEN** 使用者先開登入頁、再開註冊頁，之後登入並停在儀表板；他按上一頁回到註冊頁，在自動轉走之後、畫面還沒重畫之前再按一次上一頁
- **THEN** 網址是 `/dashboard/dashboard`，看得到儀表板，沒有登入卡、註冊表單或空白畫面
- **AND** 歷史紀錄的筆數沒有增加，網址停在儀表板之後不再改變

#### Scenario: 連按兩次上一頁不再取用邀請連結

- **WHEN** 同上，第一筆是帶 `taskInvitation` 的登入頁，那條連結已經處理過
- **THEN** 停在儀表板，沒有再送出接受邀請，也沒有再出現邀請的通知
