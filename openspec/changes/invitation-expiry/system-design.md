# System Design

對應 issue #1312。需求與情況表見 `system-analysis.md`，這裡只寫怎麼做。一句話：期限在讀取與加入的那一刻算，不靠排程；連結換掉、用掉、移除時留一筆不含個資的痕跡，讓舊連結答得出「已在任務裡」或「已失效」。

## 做法

| 問題               | 決定                                                                                                                             |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------- |
| 7 天放哪裡         | 常數 `INVITATION_VALID_DAYS = 7`，只在 `app/modules/task/invitation_validity.py`；清單、加入與信裡的句子都用它                   |
| 從哪一刻算         | `coalesce(resent_at, created_at)`。`resent_at` 是新欄位，空值就是沒有重寄過。`created_at` 不變，仍是「加入時間」                 |
| 剛好滿 7 天        | 算過期：寄出時間 `>` 現在 − 7 天才有效                                                                                           |
| 現在有效的連結     | `task_member_invitation.token_hash`，一列只有一個；重寄就換掉它                                                                  |
| 以前的連結         | 新表 `task_member_invitation_trace`：代碼雜湊、任務、角色、下場。沒有 Email、人、代碼原文，也不存時間                            |
| 過期               | 不寫任何東西、不寫稽核、不排工作；過期的列仍在，仍算重複邀請                                                                     |
| 清單的四種狀態     | 後端在 `page_members` 的 SQL 算出：`active`、`disabled` 照舊；邀請列是 `invited` 或 `invitation_expired`。同一頁用同一個「現在」 |
| 重寄               | 新端點，回更新後的那一列。先寄後記，和第一次寄出同一個順序                                                                       |
| 接受的答案         | `accepted` 留著，加 `linkInvalid`。兩者都是假時畫面不說話，所以「已在任務裡」與「連結是別人的」在回應裡相同                      |
| 猜代碼             | 不加上限：代碼是 256 位元的隨機值、只存雜湊，要登入才能試，猜中了還要 Email 相符。全域速率限制照 ADR-004 D7，不在後端做          |
| 重寄的次數         | 規格沒有次數或間隔，也沒有被擋時的句子，所以不加；同一個畫面寄送中按鈕不能再按                                                   |
| 稽核               | 重寄、過期、移除邀請都不寫（規格 03-03 §成員異動的稽核 第 4 條）。加入仍由 `MemberEventWriter` 恰好寫一筆                        |
| 任務類型與輸出類型 | 都沒有讀，也沒有依它分支                                                                                                         |

**痕跡會長多大**：一個連結最多一筆，總數不超過試著寄出的邀請信數。一筆連同主鍵索引約 300 bytes，寄 1 萬封約 3 MB；只用主鍵查，不會隨大小變慢，所以不清理。

## 分層與類別

搜過 `app/core/`、`app/mail/` 與本模組：代碼、雜湊、時鐘、寄信、授權、鎖任務、讀帳號都已經有，全部沿用。跨模組仍只經 `member_directory` 呼叫 `account`，**不加** `ignore_imports`。

| 層            | 檔案                                       | 這次改什麼                                                                                                                         |
| :------------ | :----------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- |
| 規則（新）    | `invitation_validity.py`                   | 7 天的常數與 `sent_after(now)`（現在 − 7 天）；純函式                                                                              |
| Router        | `router/members.py`                        | 新增 `create_task_member_invitation_mail`；沒有 body                                                                               |
| Router        | `router/self_service.py`                   | 把 service 的結果轉成兩個布林                                                                                                      |
| Service       | `service/member_invitations.py`            | 新增 `resend`；`invite` 寄出之後在鎖內再檢查一次重複；`accept` 改回三種結果 `AcceptOutcome`                                        |
| Service       | `service/members.py`                       | `remove_invitation`、`add` 刪邀請時在同一個交易留痕跡                                                                              |
| Service       | `service/member_reads.py`                  | `overview` 把同一個「現在」交給清單；時鐘的參數移到這一層                                                                          |
| Service       | `service/invitation_mail.py`               | 中英文各加一句期限，天數取自常數。第一次與重寄是同一封信                                                                           |
| Repository    | `repository/invitations.py`                | 新增 `replace_token`、`consume`、`add_trace`、`find_trace`；`delete` 與 `delete_matching` 改回被刪那一列的代碼雜湊，沒有刪到回空值 |
| Repository    | `repository/memberships.py`                | `page_members` 多收 `sent_after`，算出邀請列的狀態                                                                                 |
| Model、Schema | `models/invitations.py`、`schemas/` 兩個檔 | 新欄位、新 model；`MemberStatus` 多 `invitation_expired`、`TaskInvitationAcceptanceData` 多 `link_invalid`                         |

```mermaid
classDiagram
  direction LR
  class TaskMemberInvitationService {
    <<修改>>
    +invite(grant AccessGrant, request TaskMemberInvitationCreate) TaskMemberData
    +resend(grant AccessGrant, invitation_id UUID) TaskMemberData
    +accept(principal Principal, token str) AcceptOutcome
  }
  class AcceptOutcome {
    <<新增>>
    accepted
    link_invalid
    unchanged
  }
  class TaskInvitationRepository {
    <<修改>>
    +replace_token(task_id UUID, invitation_id UUID, token_hash str, resent_at datetime) bool
    +consume(task_id UUID, invitation_id UUID, token_hash str, sent_after datetime) bool
    +add_trace(trace TaskMemberInvitationTrace) None
    +find_trace(token_hash str) TaskMemberInvitationTrace | None
  }
  class TaskMemberInvitation {
    <<model，修改>>
    +token_hash str
    +created_at datetime
    +resent_at datetime | None
  }
  class TaskMemberInvitationTrace {
    <<model，新增>>
    +token_hash str
    +task_id UUID
    +task_role str
    +outcome str
  }
  class TaskMemberWriteRepository {
    <<沿用>>
    +lock_task(task_id UUID, leader_user_id UUID | None, now datetime) bool
  }
  class TaskMembershipRepository {
    <<修改>>
    +page_members(task_id UUID, limit int, offset int, sent_after datetime) MemberPage
    +holders(task_id UUID, task_role TaskRole) frozenset~UUID~
  }
  class MemberEventWriter {
    <<沿用>>
  }
  class MailService {
    <<app.mail，沿用>>
  }
  TaskMemberInvitationService --> TaskInvitationRepository
  TaskMemberInvitationService --> TaskMemberWriteRepository
  TaskMemberInvitationService --> TaskMembershipRepository
  TaskMemberInvitationService --> MailService
  TaskMemberInvitationService --> MemberEventWriter : 只有加入時
  TaskMemberInvitationService ..> AcceptOutcome
  TaskInvitationRepository ..> TaskMemberInvitation
  TaskInvitationRepository ..> TaskMemberInvitationTrace
```

### 什麼時候留痕跡

都和造成它的寫入在同一個交易，在鎖住任務之後。兩種 `not_recorded` 例外：信算沒寄出，以及鎖不到任務（先 ROLLBACK）。它們另開交易只新增這一筆，因為代碼不會重複，不需要鎖。`outcome` 只供資料庫查核，程式不依它判斷，也不進任何回應。

| `outcome`         | 什麼時候                                                                                                                             |
| :---------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| `accepted`        | 受邀者接受（含他本來就有那個角色，只把邀請結清）                                                                                     |
| `resent`          | 重寄成立，換下來的舊代碼                                                                                                             |
| `removed`         | 專案負責人移除邀請                                                                                                                   |
| `added_by_search` | 改用搜尋加入，還沒接受的邀請被結清                                                                                                   |
| `not_recorded`    | 沒有生效的新代碼，第一次寄出與重寄都算：信算沒寄出（逾時的信可能還是到了）、鎖內發現重複、邀請已不在、任務剛封存，或寄的人剛失去角色 |

## 關鍵情境

### Scenario: 重寄邀請寄出新的信

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.members.manage）
  participant Service as TaskMemberInvitationService.resend
  participant Mail as MailService.send_now
  participant DB as 資料庫（經 Repository）
  Client->>Auth: POST …/task-member-invitations/{invitationId}/task-member-invitation-mails
  alt 沒有登入／沒有任務角色或已封存／不是專案負責人
    Auth-->>Client: 401／404／403
  else 通過
    Auth->>Service: resend(grant, invitation_id)
    opt 沒有寄信服務
      Service-->>Client: 409 TASK_MEMBER_INVITATION_UNAVAILABLE
    end
    Service->>DB: 讀任務名稱與這一筆邀請（不看有沒有過期）
    opt 邀請已被接受、移除或結清
      Service-->>Client: 404 NOT_FOUND（沒有寄信）
    end
    Service->>DB: ROLLBACK（寄信時不開交易、不握鎖）
    Service->>Mail: 寄一次到同一個 Email，帶新代碼
    opt 寄信失敗
      Service->>DB: 新交易留痕跡 not_recorded，COMMIT
      Service-->>Client: 503 TASK_MEMBER_INVITATION_NOT_SENT（邀請不變）
    end
    Service->>DB: lock_task（任務未封存、呼叫者仍是專案負責人）
    opt 鎖不到
      Service->>DB: ROLLBACK，另開交易留痕跡 not_recorded，COMMIT
      Service-->>Client: 404／403
    end
    Service->>DB: 鎖內重讀這一筆邀請
    alt 已經不在
      Service->>DB: 新代碼留痕跡 not_recorded，COMMIT
      Service-->>Client: 404 NOT_FOUND
    else 還在
      Service->>DB: 現在的代碼留痕跡 resent；換上新代碼與 resent_at，COMMIT
      Service-->>Client: 201 envelope（status 是 invited，joinedAt 不變）
    end
  end
```

- `resent_at` 是信寄出之後讀的時鐘，和第一次寄出的 `created_at` 相同做法。
- 兩人同時重寄：兩邊都成功，鎖讓寫入排隊；後記下的先把前一封的代碼留成痕跡，再換上自己的，所以只有一封有效。
- **信算沒寄出**：逾時（10 秒）的信可能還是到了，而 `MailOutcome` 不說是哪一種失敗，所以每一種都留痕跡，已經加入的人點那封信才不會看到「已失效」。先留痕跡再回 `503`；第一次寄出也一樣，清單仍沒有多一列。痕跡寫不進去時回 `500`，邀請同樣不變。沒有設定寄信服務時沒有寄，不留。
- **第一次寄出**（`invite`）也補上同一道保險：鎖住任務之後再查一次「同一個 Email、同一個角色已受邀」與「那個帳號已持有這個角色」。有重複就把新代碼留成 `not_recorded` 並 COMMIT，再回既有的 `409 TASK_MEMBER_DUPLICATE`，不多一列；資料庫的唯一限制仍在。鎖不到時的做法和重寄相同。
- 那個 Email 已屬於持有同一角色的人時照常重寄，不擋、也不說。

| 寄出之後才出事                 | 專案負責人看到                    | 舊連結               | 剛寄出的連結                                     |
| :----------------------------- | :-------------------------------- | :------------------- | :----------------------------------------------- |
| 對方已經接受                   | 404，畫面說狀態已經改變並重讀清單 | 已用掉               | 無效；他已在任務裡，不顯示通知                   |
| 邀請已被移除                   | 同上                              | 無效                 | 無效，顯示通知                                   |
| 任務已封存、他不再是專案負責人 | 404 或 403，照頁面失去權限的處理  | 任務沒封存就照舊有效 | 沒有生效；點的人已在任務裡就不顯示通知，否則顯示 |
| 資料庫寫不進去                 | 500，操作失敗                     | 照舊有效             | 連痕跡也沒有，認不得，顯示通知；再重寄就好       |

### Scenario: 點失效的邀請連結會說明

```mermaid
sequenceDiagram
  participant Client
  participant P as get_current_principal
  participant Service as TaskMemberInvitationService.accept
  participant DB as 資料庫（經 Repository）
  Client->>P: POST /api/v1/task-invitation-acceptances
  alt 沒有登入
    P-->>Client: 401 AUTH_REQUIRED
  else 已登入
    P->>Service: accept(principal, token)，讀時鐘
    Service->>DB: 以代碼雜湊找邀請，找不到再找痕跡
    alt 沒有邀請、已滿 7 天，或任務已封存
      Service->>DB: 認得出任務與角色時，看他是否持有那個角色（未移除，含停用）
      Service-->>Client: 200：持有就兩個都是假，否則 linkInvalid 為真
    else 有效，但他的 Email 不是受邀的
      Service-->>Client: 200，兩個都是假（邀請不變）
    else 有效而且 Email 相同
      Service->>DB: lock_task，再讀一次時鐘，以「同一筆、同一個代碼、未滿 7 天」刪邀請
      alt 鎖不到或沒有刪到（剛被封存、重寄、移除或接受）
        Service->>DB: ROLLBACK，照第一種情況判斷
        Service-->>Client: 200
      else 刪到
        Service->>DB: 留痕跡 accepted；還沒有那個角色才新增成員並寫一筆 member.added，COMMIT
        Service-->>Client: 200，accepted 為真
      end
    end
  end
```

- **先看連結死了沒有，再看 Email**：失效的連結不論誰點都是同一句（規格 §邀請的期限與重寄 第 5 條）。
- **刪除時再比一次代碼**：讀到邀請與鎖住任務之間可能剛好重寄；只比識別碼的話，舊連結會加入成功。
- **鎖住之後再讀一次時鐘**：期限看的是加入的那一刻，等鎖時可能剛好滿 7 天；刪邀請、成員資格與稽核事件都用鎖住之後的時間。`invite` 與 `resend` 不必：它們記的是信寄出的時間，不拿它和期限比。
- **不多說**：回應只有兩個布林，不帶任務、邀請人、角色、原因，也看不出那個 Email 有沒有帳號。
- 認不得的連結（被截斷、改過，或這次改版前就接受過的）顯示同一句。

## 連結怎麼撐過登入

後端不參與；前端把現在三處的處理收成一處。以 #1385 合併後的程式為底。

1. **記下**：打開帶 `taskInvitation` 的登入頁時，在導向或登入之前就把代碼存進這個分頁的 `sessionStorage`（後開的蓋掉先開的；存不了時改放記憶體）。超過 128 字的只取前 128 字，後端一定認不得，所以結果也是「已失效」。
2. **處理**：只有一處，放 `frontend/src/app/`，在 `RequireAuthRoute` 之下、`AppShellLayout` 之上。Email、Google、同一個分頁完成註冊、Google 取消後改用 Email、已經登入，都會經過它。處理完之前只畫底色，之後重讀任務角色並畫頁面。`PublicOnlyRoute` 與 Google 回程頁不再自己送出。
3. **最多等 5 秒**：從送出起算，含更新登入狀態與重送的時間。只設 `timeoutMs` 不夠，它是每一次送出各算一次；要用一個 5 秒的 `AbortSignal`，而且時間一到就開頁面，不等請求結束。
4. **有答案**（`200` 或 `422`）：代碼用掉，刪除它；存著的已經是另一個代碼時不刪。`linkInvalid` 為真就設一個記號，**這一處不顯示通知**，由 `DashboardPage` 顯示（見 `ui-design.md` §儀表板的通知）。
5. **沒有答案**（滿 5 秒、連不上、`5xx`、`401`、`403`）：不說話、照常開頁面，代碼不算用掉；這個分頁下一次重新載入，或登入狀態結束後同一個人再登入時再試。同一次載入不重試，換頁也不重試。
6. **只替同一個人再試**：送出之前，把登入者的帳號識別碼存在代碼旁邊（同一個分頁的 `sessionStorage`）。下次處理時先比對：是別人就丟掉代碼，不送出也不說話。還沒送過的代碼沒有帳號，誰先登入就替誰處理；再打開一次連結會重新記下代碼、清掉帳號。
7. **送達了但回應遺失**：再送一次時他已經在任務裡，兩個布林都是假，安靜結束。
8. **答案晚到**：送出時取 `sessionSignal(queryClient)`，答案回來時它已中止，就不設記號、也不刪代碼。

### 代碼與記號什麼時候丟掉

記號放 `frontend/src/lib/` 的一個小模組，只在記憶體：`pages/dashboard` 不能 import `app/`，而 `app/` 與 `pages/` 都能用 `lib/`。

| 發生什麼事                                               | 代碼                                                                                                                                    | 記號與畫面上的通知                      |
| :------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------- |
| 自己按登出，或自己改了帳號而被登出                       | 丟掉：`markSignedOut`                                                                                                                   | 清掉：`AppRoot`，由登入變成登出的那一步 |
| 同一個瀏覽器換成別的帳號，中間沒有登出                   | 丟掉：`dropPreviousAccount`                                                                                                             | 清掉：`AppRoot`，換帳號時               |
| 登入狀態自己結束（過期、被撤銷）                         | 留著；同一個人再登入就再試，別人登入就丟掉（第 6 步）                                                                                   | 清掉：和第一列同一步                    |
| 連結或更換 Google 帳號、驗證新的 Email，完成後要重新登入 | 同上。`google-callback-handler.tsx` 的 `completeLink` 與 `use-verify-email-change-controller.ts` 都不經過 `markSignedOut`，不必另外處理 | 同上                                    |
| 還沒登入的人打開連結，或註冊完成而登入                   | 留著                                                                                                                                    | 不動                                    |

- 代碼**不能**在 `removeQueriesOtherThanSession` 丟：註冊完成時也會跑它，連結就不見了。
- `AppRoot` 要記得上一次是不是登入中，不能只看現在是登出：還沒登入的人打開連結時也是登出。

代碼不進落點網址、記錄檔或通知。#962 的同意畫面上線時，要排在第 2 步之前。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                    | 異動 | 摘要                                                       |
| :-------------------- | :--- | :--------------------------------------------------------- |
| §03-03 成員管理       | 新增 | 小節「邀請的期限與重寄（規劃中）」：期限、痕跡、重寄與接受 |
| §預定模組與資料表歸屬 | 修改 | `task` 多一張 `task_member_invitation_trace`（規劃中）     |
| §決策紀錄             | 新增 | 一列                                                       |

錯誤碼與端點授權的異動見 `api-contract.md`。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                             | 異動   | 欄位／索引                                                                                                                                   | 波及的表         | Alembic migration 可逆         | SQLite 與 PostgreSQL 的差異                           |
| :----------------------------- | :----- | :------------------------------------------------------------------------------------------------------------------------------------------- | :--------------- | :----------------------------- | :---------------------------------------------------- |
| `task_member_invitation`       | 加欄位 | `resent_at` `timestamptz` 可空                                                                                                               | 無；沒有表參照它 | 結構可還原；降級會失去重寄時間 | 都是原生 `ADD COLUMN`／`DROP COLUMN`，SQLite 不重建表 |
| `task_member_invitation_trace` | 新表   | `token_hash` `char(64)` PK；`task_id` FK → `task.id` RESTRICT；`task_role`、`outcome` 各一條 CHECK。不加別的索引：只以主鍵查，任務也不會被刪 | `task`           | 結構可還原；降級會失去全部痕跡 | 同一份 `create_table`；欄位說明只有 PostgreSQL 會存   |

**既有的列**：不改、不補值。`resent_at` 是空的，所以從原本寄出的時間算 7 天；更早的一升級就顯示「邀請已過期」，按一下就能重寄。

**升級**：加欄位、建表，一個 revision。**降級**：刪表、刪欄位；SQLite 先做一個不影響任何列的 `DELETE` 讓驅動程式開始交易（和 `b4e8d1c60a27` 相同，理由寫在 docstring）。降級之後舊程式不看期限：還在的邀請會重新變成一直有效，用重寄信裡的那個連結；再升級時，重寄過的邀請改從第一次寄出算起。

**revision 的先後**：寫這份設計時 head 是 `b4e8d1c60a27`；#778、#1280、#1338 都會再加。這次的 revision 和它們碰的表不重疊，先後都可以：

1. 開工時先跑 `uv run alembic heads`，接在當時唯一的 head 之後，不要照抄這裡的編號。
2. 合併 `main` 之後若出現兩個 head：還沒合併進 `main` 的這一支改自己的 `down_revision` 與 docstring 的 `Revises`，接到 `main` 的 head；不建 merge revision，不改別人的。
3. 改完在兩種資料庫各跑一次升級、降級到前一個、再升級。本機開發庫已跑過舊順序的，先降級再改，或重建。
4. 測試以這次的 revision id 為起訖，不寫 `head` 或 `-1`，別人接在後面才不會壞。

## 給使用者的介面說明

本次無共用元件異動：`app/core/` 與 `app/mail/` 都不改。

## 權限檢查點

| 動作         | 檢查                                                                                                                                               |
| :----------- | :------------------------------------------------------------------------------------------------------------------------------------------------- |
| 重寄         | `require_permission(task.members.manage)`，只有專案負責人；寄出之後鎖任務時再確認一次。別的任務的邀請識別碼、不是 UUID、已經不在，都是同一個 `404` |
| 看清單的狀態 | 同一格，和現在相同；不回到期時間、代碼，也不說那個 Email 有沒有帳號                                                                                |
| 接受         | 只要登入。Email 取自資料庫目前的值，不收請求帶來的；成為的角色就是邀請上的角色                                                                     |

沒有超出 PRD §權限矩陣。**測試集答案隔離**：這次的表、信、回應與記錄檔都沒有標記內容、答案或測試集辨識資訊，也沒有查詢它們。

## 技術待決問題

沒有擋住後續工作的。已接受的取捨：信寄出之後資料庫寫不進去時，那個連結連痕跡都沒有，點了一律顯示已失效，再寄一次就好。

`data-field-inventory.mdx` 的「成員狀態」仍寫三種：它是凍結的歷史快照，不改；字典已寫四種。
