# Design

基底：#1385 歸檔後的主規格與程式（分支 `fix/session-expired`，`2f887efc6`）；成員管理的畫面另以 #1395 合併後的程式為底。

## Context

動機見 `proposal.md`。做法寫在 [system-design.md](./system-design.md)（下稱 sd）與 [ui-design.md](./ui-design.md)（下稱 ui），這裡只記決策、理由與取捨。限制有三個：

- 寄信不能復原，也不能放在握著鎖的交易裡（backend-agent-rules B4）。
- 回應不能透露任務、邀請人、失效的原因，或某個 Email 有沒有帳號。
- 處理連結的地方在登入之後，而登入有四條路：Email、Google、註冊完成、本來就登入。

## Goals / Non-Goals

**Goals:** 期限只有一個定義；一個連結在一個分頁只處理一次；舊連結答得出「已在任務裡」或「已失效」。

**Non-Goals:** 不加重寄的次數上限（clarification Q16）；不做同意畫面（#962）；不改 `app/core/` 與 `app/mail/`。

## Decisions

### D1. 先寄信，後記下

見 sd §重寄邀請寄出新的信。先記後寄的話，信寄不出去時舊連結已經失效，規格 03-03 §邀請的期限與重寄 第 6 條要求它照舊有效。代價是信寄出之後才發現邀請已不在：在鎖內重讀，並留一筆 `not_recorded`，點那封信的人才得到正確的答案。寄信服務回失敗或逾時也留一筆，因為信可能其實送到了。

### D2. 期限用時間算，不靠排程

見 sd §做法。讀清單與加入的那一刻各自和寄出時間比；加入的那一刻是鎖住任務之後再讀的時間，不是請求進來的時間。用排程改狀態會讓「滿 7 天」差到下一次執行，而且排程沒跑時過期的連結還能用。期限的天數只有一個常數，清單、加入與信都用它。

### D3. 用痕跡表記不再有效的連結

見 sd §什麼時候留痕跡。邀請列在接受或移除時就刪掉，沒有痕跡就分不出「已在任務裡」與「已失效」。考慮過把邀請列留下來改狀態：會把 Email 留到用不著的時候，清單、重複檢查與唯一限制也都要多一個條件。

### D4. 回應只有兩個布林，不分「已在任務裡」與「連結是別人的」

見 `api-contract.md` §createTaskInvitationAcceptance。兩種都不必說話；分開回答等於告訴拿到連結的人，那個連結是寄給別人的。考慮過回一個原因代碼：畫面用不到，卻會說出是過期、重寄還是移除。

### D5. 連結在登入之後的一處處理，記號放 `lib/`

見 sd §連結怎麼撐過登入。留在守門與 Google 回程頁各自處理，註冊完成與 Google 取消後改用 Email 這兩條路會漏掉。處理的地方只設記號，由 `DashboardPage` 顯示，因為規格要求到了儀表板才說。

### D6. 重寄的流程自成一個 hook

放 `frontend/src/features/task-management/task-detail/members/use-invitation-resend.ts`：寄送中的列是一組，不是 `member-list-panel.tsx` 的 `pending`（ui §按下「重寄邀請」）。`MemberListPanel` 持有這個 hook，所以換頁不影響它。放進原檔會超過 300 行的上限。

### D7. 接受邀請移到自己的檔案

`accept` 從 `service/member_invitations.py` 移到新檔 `service/invitation_acceptance.py`，類別 `TaskInvitationAcceptanceService`；sd 的類別圖把它畫在 `TaskMemberInvitationService`，以這裡為準。加上重寄與鎖內檢查之後，原檔會逼近 400 行的上限，而接受邀請與寄信沒有共用的步驟。`__init__` 不收寄信服務。

### D8. 狀態的新值和畫面的標籤一起進來

`api:sync` 之後，`member-status-badge.tsx` 的對照表少一個值就過不了型別檢查。所以產生型別的那個 task 一併加上標籤與兩個語言檔的「邀請已過期」；#1395 沒有改這三個檔。按鈕與其餘文字留給前端。

## Risks / Trade-offs

- [信寄出後資料庫寫不進去] → 那個連結連痕跡都沒有，點了一律顯示已失效；再重寄一次。
- [改版前就接受過的人再點舊連結，會看到不正確的「已失效」] → 沒有紀錄可以分辨（clarification Q2）；只有升級之前接受的人會遇到。
- [重寄沒有次數上限，可以對同一個 Email 一直寄信] → 只有專案負責人按得到，寄送中不能再按；是否設限交給維護者（Q16）。
- [平台沒有回答時，每次重新載入都多等最多 5 秒] → 有上限；自己登出就不再試。
- [和 #1317 同時改 `task` 模組] → 程式的檔案不重疊，重疊的都是登記處與產生檔，列在 `tasks.md`；後合併的一方重新產生。

## Migration Plan

一個 revision：加一個可空的欄位、建一張表，不改既有的列（sd §資料模型異動）。先升級資料庫，再換後端，最後換前端；舊前端遇到 `invitation_expired` 會畫成「啟用」那一組按鈕，所以前後端在同一個 PR 上線。

降級會失去重寄時間與全部痕跡，還在的邀請會重新變成一直有效。

revision 的先後照 sd §revision 的先後：合併 `main` 後若有兩個 head，由還沒合併的這一支改自己的 `down_revision`。
