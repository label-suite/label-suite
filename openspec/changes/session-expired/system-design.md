# System Design

這次只改前端，後端、契約與資料庫都不動。要做的決定只有一個：**登入狀態結束這件事，在前端的哪一處判定**。答案是 HTTP 出口（`frontend/src/api/`）：它本來就負責延續登入狀態，也是所有讀取與寫入必經的地方。頁面的程式一行都不用改。

待決問題 1～9 都照 `system-analysis.md` 的建議定案，下文以 Q1～Q9 稱呼。

## 分層與類別

沒有 Router、Service、Repository、Model 的異動。下圖畫的是前端的模組（檔案），粗分兩層：`api/` 不認識登入功能，登入功能用 `api/`。

```mermaid
classDiagram
  class mutator {
    <<修改 api/mutator.ts>>
    +apiFetch(config, options) Promise~ApiResponse~
  }
  class sessionRefresh {
    <<修改 api/session-refresh.ts>>
    +refreshSession() Promise~void~
  }
  class sessionWatch {
    <<修改 api/session-watch.ts>>
    +rememberSession(value) void
    +stillSameAccount() Promise~boolean~
    +knownSession() string|null
    +leaveSession() void
    +sessionStands(asked) boolean
    +mayHandOver(asked) Promise~boolean~
  }
  class sessionEnd {
    <<新增 api/session-end.ts>>
    -code SessionEndCode|null
    +noteSessionEnd(asked, error) void
    +sessionEndCode() SessionEndCode|null
    +forgetSessionEnd() void
  }
  class sessionQuery {
    <<修改 features/auth/session-query.ts>>
    +sessionQueryOptions()
    +reloadSessionState(client) Promise~SessionState~
    +clearSessionNotice(client) void
    +markSignedOut(client) void
    +removeQueriesOtherThanSession(client) void
  }
  class notice {
    <<修改 features/auth/notice.ts>>
    +noticeForSessionError(error, endCode) LoginNotice|null
  }
  class useSignOut {
    <<修改 features/auth/use-sign-out.ts>>
    +signOut() void
  }
  class listFocus {
    <<沿用 lib/list-focus.ts>>
    +clearListFocus() void
  }
  mutator --> sessionRefresh
  mutator --> sessionWatch
  sessionRefresh --> sessionEnd
  sessionEnd --> sessionWatch
  sessionQuery --> sessionWatch
  sessionQuery --> sessionEnd
  sessionQuery --> notice
  sessionQuery --> listFocus
  useSignOut --> sessionQuery
  useSignOut --> sessionWatch
```

### 沿用什麼、新增什麼

「重新問登入狀態、同時很多個請求只問一次」已經有現成的：`session-watch.ts` 的 `stillSameAccount()`。`AppRoot` 啟動時以 `watchSession` 登記了怎麼問，現在只在發現別的分頁換了登入時使用。這次讓「延續之後仍是 `401`」也走同一個問題，所以不必改 `frontend/src/app/`，也不必另做一套合併。

找過 `frontend/src/api/`、`frontend/src/lib/` 與 `frontend/src/features/auth/`，沒有地方記「為什麼結束」；`lib/session-signal.ts` 只說結束了、不說原因，而且以查詢快取為鍵，`api/` 拿不到。所以新增 `session-end.ts` 一個小檔。

### 一段登入狀態怎麼辨認

沿用 `session-watch.ts` 已經記著的值：上次確認有登入時的 `__Host-ls_csrf`，未登入時是 `null`。同一段登入狀態延續時它不變，重新登入就換一個值；延續失敗把 cookie 清掉之後，記著的值還在。

`sessionStands(asked)` 回答「這個請求送出時的那段登入狀態，現在還是這個頁面認定的那一段嗎」。以下都要成立：

1. `asked` 不是 `null`：送出時這個頁面認定有人登入。
2. `asked` 等於現在記著的值：中間沒有登出、沒有得知已結束、沒有重新登入。
3. 使用者沒有對這一段按過登出。

這三條同時管兩件事：能不能記下原因、要不要重新問。

## 原因放在哪裡、放多久

放在 `session-end.ts` 的一個模組變數裡，只有錯誤碼（`ACCOUNT_SESSION_EXPIRED` 或 `ACCOUNT_SESSION_INVALID`），沒有帳號、裝置、時間或追蹤編號。不進網址、router state、瀏覽器儲存空間、cookie 或紀錄；重新整理就沒有了。它不跨分頁（Q3）。

| 什麼時候                               | 做什麼                                                              | 在哪裡做                                                               |
| :------------------------------------- | :------------------------------------------------------------------ | :--------------------------------------------------------------------- |
| 延續回「時間到了」或「無效」           | 送出延續時的那一段還成立（`sessionStands`）就記下；已經記著的不覆蓋 | `refreshSession`，在交出錯誤之前。共用這次延續的請求都還沒拿到錯誤     |
| 延續回其他錯誤（沒帶憑證、衝突、斷線） | 不記                                                                | `noteSessionEnd`                                                       |
| 查登入狀態，只聽到「需要登入」         | 用記著的原因選句子，**先不忘掉**                                    | `fetchSessionState` 把 `sessionEndCode()` 交給 `noticeForSessionError` |
| 查登入狀態，自己就聽到原因             | 用自己聽到的，和現在一樣                                            | `noticeForSessionError`                                                |
| 查登入狀態，平台沒有回應               | 仍是「平台暫時沒有回應」那一句，和現在一樣                          | `noticeForSessionError`                                                |
| 登入頁顯示了那一句                     | 忘掉；登入頁每次開啟都忘，不論這次有沒有句子                        | `clearSessionNotice`                                                   |
| 查登入狀態得知有人登入                 | 忘掉。同一個帳號重新登入、換成別的帳號、在別的分頁登入都經過這裡    | `fetchSessionState`                                                    |
| 自己登出，或後端已清掉 cookie 的登出   | 忘掉，登入頁沒有句子                                                | `markSignedOut`                                                        |

**為什麼在登入頁顯示時才忘，而不是第一次查到就忘**：有些頁面拿到 `401` 之後自己也會再問一次登入狀態。那一次可能在登入頁出現之前回來；第一次查到就忘的話，第二次的答案會把句子蓋掉。改成顯示時忘，使用者看到的仍是「說一次，之後就沒有了」（Q2）。

**按下登出時**先呼叫 `leaveSession()`，把記著的那個值標成「正要離開」。登出的回應回來之前，別的請求可能因為這次登出而聽到「無效」；標了之後不會記成原因，也不會重新問。值是一段登入狀態專屬的，重新登入會換掉，不必另外復原。

## 收到 `401` 之後

`apiFetch` 在失敗的那一支多一步。條件是錯誤碼為 `AUTH_REQUIRED`、`ACCOUNT_SESSION_EXPIRED`、`ACCOUNT_SESSION_INVALID` 三者之一的 `401`。登入失敗的 `ACCOUNT_INVALID_CREDENTIALS` 與 `ACCOUNT_GOOGLE_REJECTED` 也是 `401`，但不在內。

```ts
let asked: string | null = null;
const start = () => {
  asked = knownSession(); // taken as the request goes out
  return startFetch<T>(config, options);
};

// in the failure branch, after onFailed
if (refusesSignIn(error) && !sessionReplaced()) {
  if (await mayHandOver(asked)) throw error;
  throw failureFromRejection("caller", request); // another account
}
return checked(() => {
  throw error;
});
```

`mayHandOver(asked)`：`sessionStands(asked)` 不成立就直接回 `true`、不問；成立就等 `stillSameAccount()`。只有確定換成別的帳號才回 `false`，呼叫端照現有規則拿到 `aborted`。其他情形都把**原本的錯誤**交出去，這樣頁面現有的 `401` 處理不必改。

| 重新問的結果     | 發生什麼                                                                                                                                 |
| :--------------- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| 已經結束         | 查詢快取先變成未登入，守門在同一次繪製換到登入頁，原頁面卸載；之後請求才失敗，沒有畫面會畫它。寫入的處理拿到 `401`，照現有規則什麼都不說 |
| 登入狀態還在     | 原本的 `401` 交給頁面，顯示現有的失敗畫面與「重試」（03-03-S49）                                                                         |
| 別的帳號         | `aborted`，由現有的換帳號處理接手                                                                                                        |
| 問的那一次被取消 | 當作不知道：交出原本的 `401`，不把人帶走                                                                                                 |

**同時很多個請求**：`stillSameAccount()` 只送一個問題，等的人共用。較晚才失敗的請求發現記著的值已經是 `null`，不再問。

**不會一直重複**：查登入狀態的請求帶 `skipSessionWatch`，不走這一步。問到已結束之後記著的值是 `null`。登入狀態還在時，一個失敗的請求最多引起一次詢問，而失敗的讀取不會自動重試。

**不會多問，也不會蓋掉真正的失敗**：延續成功的請求沒有失敗，走不到這裡。`403`、`404`、`5xx`、逾時、斷線、延續衝突用完的 `409` 都不符合條件，畫面不變。

**寫入**：同一段程式，沒有分別。寫入不會因此多送一次。要先等問完才失敗，按鈕的「送出中」會多停一下。

## 關鍵情境

都沒有後端的新行為，所以圖畫到前端把人帶到哪裡為止，不畫 Router 以內。

### Scenario: 英文介面的登入已過期顯示英文那句

01-05-S27（中文與閒置過久同一條路，S06、S07）。**頁面的讀取先知道原因**，例如在任務列表搜尋。

```mermaid
sequenceDiagram
  participant P as 任務列表
  participant F as apiFetch
  participant E as session-end
  participant Q as 登入狀態查詢
  participant B as 平台
  P->>F: 讀取（記下送出時的登入狀態）
  F->>B: GET /api/v1/tasks
  B-->>F: 401 AUTH_REQUIRED
  F->>B: POST /api/v1/session-refreshes
  B-->>F: 401 ACCOUNT_SESSION_EXPIRED，清掉 cookie
  F->>E: noteSessionEnd（還是同一段才記）
  F->>Q: stillSameAccount（同時失敗的請求共用這一次）
  Q->>B: GET /api/v1/current-session
  B-->>Q: 401 AUTH_REQUIRED
  Q->>B: POST /api/v1/session-refreshes
  B-->>Q: 401 AUTH_REQUIRED（沒帶憑證）
  Q->>E: sessionEndCode
  E-->>Q: ACCOUNT_SESSION_EXPIRED
  Q->>Q: 未登入，句子是 sessionExpired；清快取與焦點要求
  Note over P,Q: 守門換到登入頁，任務列表卸載
  F-->>P: 原本的 401（已經沒有畫面在等）
  Q->>E: 登入頁顯示後 forgetSessionEnd
```

### Scenario: 達到絕對上限就要重新登入

01-05-S06。**查登入狀態先知道原因**，例如換頁時外殼先問。

```mermaid
sequenceDiagram
  participant P as 頁面的讀取
  participant F as apiFetch
  participant E as session-end
  participant Q as 登入狀態查詢
  participant B as 平台
  par 同時送出
    Q->>B: GET /api/v1/current-session
    B-->>Q: 401 AUTH_REQUIRED
  and
    P->>F: 讀取
    F->>B: GET 頁面的資料
    B-->>F: 401 AUTH_REQUIRED
  end
  Note over F,Q: 兩邊共用同一次延續
  Q->>B: POST /api/v1/session-refreshes
  B-->>Q: 401 ACCOUNT_SESSION_EXPIRED，清掉 cookie
  Q->>E: noteSessionEnd
  Q->>Q: 未登入，句子直接取自這次的錯誤
  alt 讀取失敗時，頁面已經得知未登入
    F-->>P: 原本的 401，不再問
  else 讀取失敗時還不知道
    F->>Q: stillSameAccount，重新問一次
    Q->>B: GET /api/v1/current-session
    B-->>Q: 401 AUTH_REQUIRED
    Q->>E: sessionEndCode
    E-->>Q: ACCOUNT_SESSION_EXPIRED
    F-->>P: 原本的 401
  end
  Note over P,Q: 兩種順序都是登入頁，句子相同
```

### Scenario: 英文介面的驗證失敗顯示英文那句

01-05-S28。登入狀態被撤銷後，在任務詳情點「設定」。流程與第一張圖相同，差別只有：同時失敗的是整頁讀取、設定與選項三個讀取，共用一次延續、共用一次詢問；延續回 `ACCOUNT_SESSION_INVALID`，句子是 `sessionInvalid`。

### Scenario: 載入失敗顯示重試

03-03-S49。登入狀態還在，讀取失敗。

```mermaid
sequenceDiagram
  participant P as 任務詳情的分頁
  participant F as apiFetch
  participant Q as 登入狀態查詢
  participant B as 平台
  P->>F: 讀取
  F->>B: GET 分頁的資料
  alt 403、404、5xx、逾時、斷線
    B-->>F: 失敗
    F-->>P: 原本的錯誤，沒有問登入狀態
  else 延續之後仍是 401
    B-->>F: 401 AUTH_REQUIRED
    F->>Q: stillSameAccount
    Q->>B: GET /api/v1/current-session
    B-->>Q: 200，同一個帳號
    F-->>P: 原本的 401
  end
  Note over P: 現有的失敗說明與「重試」
```

### 上一段登入狀態的回應太晚才到

規格沒有同名的一列；由 planner 在 `frontend-api-client` 的 delta 命名。

```mermaid
sequenceDiagram
  participant P as 舊頁面的讀取
  participant F as apiFetch
  participant W as session-watch
  participant E as session-end
  participant B as 平台
  P->>F: 讀取，送出時是登入狀態甲
  F->>B: GET 資料，還沒回
  Note over W,E: 甲結束，登入頁說明一次。使用者重新登入，現在是乙，原因已忘掉
  B-->>F: 甲的失敗，現在才到
  F->>E: noteSessionEnd（甲）
  E->>W: sessionStands（甲）
  W-->>E: 否，現在是乙
  Note over E: 不記
  F->>W: mayHandOver（甲）
  W-->>F: 不問，直接交出
  F-->>P: 原本的錯誤；舊頁面早已卸載
  Note over P,B: 乙不受影響，留在原來的頁面
```

重新登入之前（登入頁上）才到的也一樣：記著的值是 `null`，不記、不問，登入頁的句子不會再出現或改變。

## 還沒用到的焦點要求

`removeQueriesOtherThanSession` 結束登入狀態時，一併呼叫現成的 `clearListFocus()`（Q5）。登出、查到已結束、換帳號都經過這一處；換帳號原本就會清，多清一次沒有影響。查到同一個帳號時不經過這裡，焦點要求照舊（07-02-S88）。`lib/list-focus.ts` 不改。

## `guarded-read.ts` 與 `read-failure.ts`

兩個檔案都**留著、不改**。#778 正在改用到它們的 `workspace-reads.ts` 與 `workspace-screen.ts`，本單不要求那邊配合。

- `guarded-read.ts` 做兩件事。「登入狀態結束後，回來的答案不寫進快取」仍然需要。「收到 `401` 就再問一次」從此是多的：`apiFetch` 交出 `401` 之前已經問過，它再問一次得到相同的答案，無害。
- `read-failure.ts` 分辨拒絕與失敗，和這次無關。

合併後、#778 也合併後可以拿掉（不在本單）：`guarded-read.ts` 再問一次的那一段（改成失敗時只看 `session.aborted`）；儀表板、任務列表、`read-together.ts` 的 `recheckSession`、個人設定、系統管理各自「`401` 就再問」的部分，它們為 `403` 重查的部分要留。

#778 之後的儲存與送出經過 `apiFetch` 就有同樣的處理，不必自己寫。

## 每一頁要改什麼

**改的檔案**（全部在 `api/` 與 `features/auth/`；`frontend/src/lib/`、`frontend/src/app/` 的程式與 #778 的目錄都沒有）：

| 檔案                                          | 改什麼                                                                                                   |
| :-------------------------------------------- | :------------------------------------------------------------------------------------------------------- |
| `frontend/src/api/session-end.ts`             | 新增：記下、讀出、忘掉原因                                                                               |
| `frontend/src/api/session-watch.ts`           | 加 `knownSession`、`leaveSession`、`sessionStands`、`mayHandOver`                                        |
| `frontend/src/api/session-refresh.ts`         | `refreshSession` 失敗時先記下原因再交出錯誤                                                              |
| `frontend/src/api/mutator.ts`                 | `apiFetch` 失敗的那一支多一步（見上）                                                                    |
| `frontend/src/features/auth/notice.ts`        | `noticeForSessionError` 多收一個原因，只在錯誤碼是 `AUTH_REQUIRED` 時使用                                |
| `frontend/src/features/auth/session-query.ts` | 查登入狀態時用原因、得知有人登入時忘掉；`clearSessionNotice` 與 `markSignedOut` 忘掉；清快取時清焦點要求 |
| `frontend/src/features/auth/use-sign-out.ts`  | 送出登出前呼叫 `leaveSession()`                                                                          |

**各頁**：程式都不改，只加測試。

| 頁面或面板                               | 因為上面的改動而變成                         | 測試                                                  |
| :--------------------------------------- | :------------------------------------------- | :---------------------------------------------------- |
| 任務詳情：整頁、概覽、設定、成員         | 帶去登入頁、有說明                           | `session-ended.test.tsx` 每一塊一則；設定另有旅程     |
| 任務詳情：設定的儲存、概覽的操作         | 登入頁有說明                                 | `session-ended.test.tsx` 儲存一則；其餘由現有測試守著 |
| 新增任務：選項                           | 帶去登入頁，不再畫成無權限；`403` 仍是無權限 | `session-ended.test.tsx`                              |
| 新增任務：建立                           | 登入頁有說明，沒有失敗提示                   | `session-ended.test.tsx`                              |
| 側欄的任務角色摘要                       | 帶去登入頁                                   | `session-ended.test.tsx`                              |
| 儀表板、任務列表、個人設定、系統管理各頁 | 登入頁有說明                                 | `session-ended.test.tsx` 每頁一則；任務列表另有旅程   |
| 標記清單、標記工作區                     | 登入頁有說明                                 | 標記清單一則；工作區由現有測試守著，不動它的檔案      |
| 登入頁                                   | 不變                                         | 現有 `router.test.tsx`、`login-view.test.tsx`         |
| Google 回程、驗證連結等不經守門的頁面    | 不變；使用者之後到登入頁時才看得到說明       | 現有測試                                              |

## 測試

每一則先在沒有改動時看到失敗，標「守著」的除外（它們守住不該變的行為，改動前後都通過）。

**單元測試**

| 檔案                                               | 證明什麼                                                                                                                                                                                                                                                      |
| :------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `frontend/src/api/session-end.test.ts`（新）       | 兩種原因都記得住；第一個留著；其他錯誤不記；未登入、已換一段、正在登出時不記；忘掉之後沒有                                                                                                                                                                    |
| `frontend/src/api/session-watch.test.ts`           | 延續後仍是 `401`：讀取與寫入各問一次；三個同時失敗只問一次；上一段的失敗不問；得知結束後不再問；登入狀態還在時交出原本的 `401`；換帳號時是 `aborted`；問的那次被取消時交出原本的 `401`。守著：`403`、`404`、`503`、斷線、`ACCOUNT_INVALID_CREDENTIALS` 都不問 |
| `frontend/src/api/session-refresh.test.ts`         | 共用同一次延續的請求拿到錯誤時，原因已經記下                                                                                                                                                                                                                  |
| `frontend/src/features/auth/notice.test.ts`        | 只聽到 `AUTH_REQUIRED` 時用原因選句子。守著：沒有原因時沒有句子；平台沒有回應時不用原因                                                                                                                                                                       |
| `frontend/src/features/auth/session-query.test.ts` | 句子來自記著的原因；登入頁顯示前再查一次，句子還在；顯示後再查，沒有句子；重新登入、換帳號、登出後忘掉；結束時焦點要求清掉。守著：同一個帳號時焦點要求還在                                                                                                    |
| `frontend/src/features/auth/use-sign-out.test.tsx` | 登出的回應回來之前，別的請求聽到「無效」，登入頁仍沒有句子                                                                                                                                                                                                    |

**畫面測試**：新檔 `frontend/src/app/session-ended.test.tsx`，經過真正的路由、守門與外殼，MSW 只扮演平台。上表每一塊一則：先正常載入，接著那一塊的下一次請求與登入狀態都被拒絕、延續只有第一次說得出原因；預期在登入頁、有對的那一句、過程中沒有出現失敗畫面或「重試」。另有四則：登入狀態還在時任務詳情留在失敗畫面（守著）；原因不在網址、`history.state`、`localStorage`、`sessionStorage`；上一段的失敗在重新登入之後才到，人留在原頁；在登入頁重新登入再登出，沒有句子。

測試要先讓 `document.cookie` 讀得到 `__Host-ls_csrf`（`account-change.test.tsx` 已有做法），否則頁面認不出有登入，新的那一步不會跑，測試也就證明不了什麼。每則之後以 `forgetSessionEnd()` 與 `rememberSession(null)` 復原。

**旅程**：新檔 `e2e/account/session-ended.spec.ts`，登入狀態在真正的後端結束，沒有假的回應。`e2e/shared/accounts.ts` 加 `revokeSessions(email)`，用 `account_db.py` 現成的 `set --revoke-sessions`；過期用現成的 `ageSessions`。

| 測試標籤                 | 步驟                                             | 預期                                                                                    |
| :----------------------- | :----------------------------------------------- | :-------------------------------------------------------------------------------------- |
| `[01-05-S06][01-05-S27]` | 英文介面，任務列表已載入；登入狀態滿 90 天；搜尋 | 登入頁，`Session expired, please sign in again`；網址沒有 query                         |
| `[01-05-S07]`            | 中文介面，任務列表已載入；閒置 8 天；搜尋        | 登入頁，「登入已過期，請重新登入」；重新整理後沒有                                      |
| `[01-05-S28]`            | 英文介面，任務詳情已載入；撤銷登入狀態；點設定   | 登入頁，`Authentication failed, please sign in`；沒有出現過「重試」；重新登入後照常使用 |

**台帳**（`scenario-ledger.json`）：

| 驗收列         | 誰帶                                                           | 台帳                                                             |
| :------------- | :------------------------------------------------------------- | :--------------------------------------------------------------- |
| 01-05-S06      | 後端整合測試、e2e（原有的與這次的）                            | 已登記 `e2e`，不變                                               |
| 01-05-S07      | 後端整合測試，這次加 e2e                                       | **新增一筆，owner 為 `e2e`**：被帶回登入頁只有瀏覽器的旅程看得到 |
| 01-05-S24      | 現有的 `session-guard.spec.ts`；這次不改重試的規則，不另加標籤 | 不需要                                                           |
| 01-05-S27、S28 | 只有 e2e（原有的與這次的）                                     | 不需要                                                           |

新的單元與畫面測試不帶驗收編號，避免同一列多出沒有登記的擁有者。

## 規格 delta 要動的地方

給 planner。`openspec/specs/` 只動這兩份：

- `login-session`「被動登出時顯示對應的一句」：補上「剛因延續而得知原因的登入狀態，之後的查詢只聽到 `AUTH_REQUIRED` 時仍顯示那一句，顯示一次」；「沒有登入狀態時不顯示」維持。
- `frontend-api-client`：新增一條「延續後仍是 `401` 就重新問登入狀態」，含共用一次、上一段的失敗不算、登入狀態還在時交出原本的錯誤、讀取與寫入相同。

`auth-guard` 與路由相關的規格不變。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`（路由與元件沒有變，所以由本文記錄，不在 `ui-design.md`）

| 節             | 異動 | 摘要                                                                             |
| :------------- | :--- | :------------------------------------------------------------------------------- |
| 目錄           | 修改 | `api/` 那一行加上 `session-watch.ts` 與 `session-end.ts`                         |
| 單一 HTTP 邊界 | 新增 | 延續後仍是 `401` 時怎麼重新問、什麼時候不問                                      |
| 登入狀態與守門 | 修改 | 原因放在哪裡、什麼時候忘掉；`sessionQueryOptions` 清掉焦點要求；登入頁句子的選法 |
| 決策紀錄       | 新增 | 一列                                                                             |

`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 沒有異動。

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無共用元件異動（`backend/app/core/` 不動）。前端呼叫 `apiFetch` 的人不需要改任何寫法：延續後仍是 `401` 時會晚一點才失敗，拿到的錯誤與現在相同。

## 權限檢查點

沒有改變。能不能通行仍由後端每次判定；前端這一步只是再問一次後端，不自己推斷登入狀態。

- 原因只有兩個固定的錯誤碼，選出的是規格 01-05 的兩句，不帶帳號或裝置資訊（01-05-S30）。
- 登入狀態結束時沿用現有的清除：查詢快取、寫入的內容與頁籤都清掉，之後才到的答案不寫回去。測試集答案的隔離不受影響，本單沒有新的讀取，也沒有把任何回應內容多留一份。
