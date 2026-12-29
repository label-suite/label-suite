# System Design

要做的決定有兩個：

1. **登入狀態結束這件事，在前端的哪一處判定**。答案是 HTTP 出口（`frontend/src/api/`）：它本來就負責延續登入狀態，也是所有讀取與寫入必經的地方。
2. **瀏覽器要拿得出過期的憑證，平台才說得出原因**。後端把延續要用的 cookie 與資料庫裡的延續憑證，比登入狀態多留 30 天；已過期的登入狀態，不論問幾次都答「過期」。登入狀態的期限不變。

端點、錯誤碼與資料表都不變。裁定見 `clarification.md`，下文以 Q1～Q12 稱呼。

## 分層與類別

後端沒有新的類別，改兩個保留時間與一處判斷，見[§後端：過期的憑證多留 30 天](#後端過期的憑證多留-30-天)。下圖畫的是前端的模組（檔案），粗分兩層：`api/` 不認識登入功能，登入功能用 `api/`。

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
    +watchSessionWith(question, redrawn)
    +isLeaving(asked) boolean
    +isUnanswered() boolean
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
    +watchSession(client)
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

「重新問登入狀態、同時很多個請求只問一次」已經有現成的：`session-watch.ts` 的 `stillSameAccount()`。`AppRoot` 啟動時以 `watchSession` 登記了怎麼問，現在只在發現別的分頁換了登入時使用。這次讓「延續之後仍是 `401`」也走同一個問題，所以不必改 `frontend/src/app/`，也不必另做一套合併。登記時多交一個函式 `redrawn`，見[§等守門換過畫面](#等守門換過畫面)。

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

| 什麼時候                                               | 做什麼                                                                                         | 在哪裡做                                                               |
| :----------------------------------------------------- | :--------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------- |
| 延續回「時間到了」或「無效」                           | 送出延續時的那一段還成立（`sessionStands`）就記下；已經記著的不覆蓋                            | `refreshSession`，在交出錯誤之前。共用這次延續的請求都還沒拿到錯誤     |
| 延續回其他錯誤（沒帶憑證、衝突、斷線）                 | 不記                                                                                           | `noteSessionEnd`                                                       |
| 查登入狀態，聽到「需要登入」、延續衝突，或平台沒有回應 | 記著原因就用它選句子，**先不忘掉**；沒有原因時見[§重新問時平台沒有回應](#重新問時平台沒有回應) | `fetchSessionState` 把 `sessionEndCode()` 交給 `noticeForSessionError` |
| 查登入狀態，自己就聽到原因                             | 用自己聽到的，和現在一樣                                                                       | `noticeForSessionError`                                                |
| 登入頁顯示了那一句                                     | 忘掉；登入頁每次開啟都忘，不論這次有沒有句子                                                   | `clearSessionNotice`                                                   |
| 查登入狀態得知有人登入                                 | 忘掉。同一個帳號重新登入、換成別的帳號、在別的分頁登入都經過這裡                               | `fetchSessionState`                                                    |
| 自己登出，或後端已清掉 cookie 的登出                   | 標成「正要離開」並忘掉，登入頁沒有句子                                                         | `markSignedOut`                                                        |

**為什麼在登入頁顯示時才忘，而不是第一次查到就忘**：有些頁面拿到 `401` 之後自己也會再問一次登入狀態。那一次可能在登入頁出現之前回來；第一次查到就忘的話，第二次的答案會把句子蓋掉。改成顯示時忘，使用者看到的仍是「說一次，之後就沒有了」（Q2）。

**按下登出時**先呼叫 `leaveSession()`，把記著的那個值標成「正要離開」；`markSignedOut` 也會標。標了之後：

- 延續不記原因，失敗的請求不重新問。
- 查登入狀態的那一次，即使自己聽到「過期」或「無效」，也不選句子。它以**開始查時**的值判斷（`isLeaving(asked)`），所以登出完成之後才回來的答案也一樣。

值是一段登入狀態專屬的，重新登入會換掉，不必另外復原。

## 收到 `401` 之後

`apiFetch` 在失敗的那一支多一步。符合條件的失敗（`endsSignIn(error)`）有兩種：

- `401`，錯誤碼是 `AUTH_REQUIRED`、`ACCOUNT_SESSION_EXPIRED` 或 `ACCOUNT_SESSION_INVALID`。登入失敗的 `ACCOUNT_INVALID_CREDENTIALS`、`ACCOUNT_GOOGLE_REJECTED` 不在內。
- `409 ACCOUNT_REFRESH_CONFLICT`：重試之後延續仍然衝突（01-05-S24）。它不代表登入狀態結束，只是值得問一次。

```ts
let asked: string | null = null;
const start = () => {
  asked = knownSession(); // taken as the request goes out
  return startFetch<T>(config, options);
};

// in the failure branch, after onFailed
const failure = asked === null ? error : (stoppedBy ?? error);
if (endsSignIn(failure) && !sessionReplaced()) {
  if (await mayHandOver(asked)) throw failure;
  throw failureFromRejection("caller", request); // another account
}
return checked(() => {
  throw failure;
});
```

**重送之前 cookie 不見或換掉的寫入**：照舊不重送。`stoppedBy` 是 `startFetch` 記下的、讓這次寫入需要重送的那個 `401`；有了它，寫入走一樣的路：cookie 不見就重新問，換掉就走現有的 `checked`。不是別的帳號時，頁面拿到 `401` 而不是 `aborted`，不會無聲消失。呼叫端自己取消的不記 `stoppedBy`，仍是 `aborted`。

`mayHandOver(asked)` 依序做：

1. `asked` 是 `null`：直接回 `true`。
2. `sessionStands(asked)` 成立：等 `stillSameAccount()`。確定換成別的帳號（回 `false`，而且記著的值已經是另一個）就回 `false`。
3. 記著的值是 `null`，也就是已經得知結束，不論是誰問的：等守門換過畫面。
4. 回 `true`，呼叫端拿到原本的錯誤。

**等待有上限**：第 2、3 步合起來最多等 `ASK_LIMIT_MS`（15 秒，與請求的預設逾時相同），從 `mayHandOver` 開始算。時間到了就當作不知道，回 `true`。沒有上限的話，斷線時登入狀態的查詢會暫停，請求就一直不會結束；連得上時，那個問題自己也可能延續再重送。問題本身不取消：之後有了答案，守門照答案處理；期間失敗的其他請求共用它，各自最多再等 15 秒。上限只管重新問的這一步，送出前發現換了登入狀態的 `checked` 不變。

| 重新問的結果                           | 發生什麼                                                       |
| :------------------------------------- | :------------------------------------------------------------- |
| 已經結束                               | 守門換到登入頁、原頁面卸載之後，請求才失敗                     |
| 登入狀態還在                           | 原本的失敗交給頁面，顯示失敗畫面與「重試」（03-03-S49）        |
| 別的帳號                               | `aborted`，由現有的換帳號處理接手                              |
| 平台沒有回應、那次被取消，或等滿 15 秒 | 不知道：登入狀態、頁籤與沒送出的內容都不動，原本的失敗交給頁面 |

### 等守門換過畫面

查詢快取以 `notifyManager` 在下一個計時器才通知畫面，單純 `await` 查詢的結果會比畫面早。所以 `watchSession` 登記的 `redrawn` 做兩件事：登入狀態的查詢還在途中就等它寫進快取；接著等 `notifyManager.schedule` 排的一個回呼。它排在這次通知之後，回呼執行時守門已經把頁面換掉。已經有答案時不送請求。

`api/` 只呼叫登記的函式，不認識 React 或 TanStack Query。

### 重新問時平台沒有回應

`5xx`、逾時、斷線或不是外層的回應都算沒有回應。`sessionQueryOptions` 的 `queryFn` 依序判斷：

1. 正要離開：未登入，沒有句子。
2. 自己聽到原因，或已經記著原因：未登入，用那一句。
3. 沒有回應，是因為失敗而重新問的（`isUnanswered()`），而且快取裡原本是已登入、瀏覽器裡也還是同一段登入狀態（`!sessionReplaced()`）：**交回原本的答案**，不清任何東西，記著的值也不動。
4. 其他情形照現況。第一次開啟平台與換頁時的檢查沒有回應，仍是未登入加「平台暫時沒有回應」（07-01-S69、S75）。

`isUnanswered()` 是 `session-watch.ts` 的一個標記：`mayHandOver` 要問之前標上，`rememberSession` 在每次得到答案時清掉。第 3 步不呼叫 `rememberSession`，所以標記留到得到答案為止；這段時間裡頁面自己再問的那一次、換頁時的檢查也相同。瀏覽器換了登入狀態而問不到是誰時不適用，請求不能以新的身分送出。

**被取消的那一次**會交回快取裡舊的「已登入」，不能當成證明。`watchSession` 的問題因此多一個條件：帳號相同**而且** `!sessionReplaced()` 才回 `true`；得到答案時記著的值才會更新，所以沒問完就不會成立。

### 次數與範圍

- **同時很多個請求**：`stillSameAccount()` 只送一個問題，等的人共用。得知結束之後才失敗的請求不再問，只等畫面。
- **不會一直重複**：查登入狀態的請求帶 `skipSessionWatch`，不走這一步。登入狀態還在或不知道時，一個失敗的請求最多引起一次詢問，而失敗的讀取不會自動重試。
- **不蓋掉真正的失敗**：`403`、`404`、`5xx`、逾時、斷線都不符合條件，畫面不變。
- **寫入**與讀取是同一段程式，不會因此多送一次；「送出中」會停到問完為止。

## 後端：過期的憑證多留 30 天

```mermaid
classDiagram
  class SessionCookies {
    <<修改 app/core/cookies.py>>
    +set_session(response, access_value, refresh_value, csrf_value, expires_at, now) None
    +clear(response) None
  }
  class RetentionPolicy {
    <<修改 account/service/retention.py>>
    +token_grace_after_natural_end timedelta
  }
  class SessionService {
    <<沿用 account/service/session.py>>
    +refresh(raw_refresh, now) IssuedSession
    +logout(raw_refresh, now) None
  }
  RetentionPolicy ..> SessionCookies : ENDED_SESSION_GRACE
```

`app/core/cookies.py` 加一個常數 `ENDED_SESSION_GRACE = timedelta(days=30)`，兩處共用；`app/modules/account/service/session.py` 改一處判斷（見下）。

| 東西                                                           | 留多久                                                                                             |
| :------------------------------------------------------------- | :------------------------------------------------------------------------------------------------- |
| `__Host-ls_at`、`__Host-ls_csrf`                               | 不變：到登入狀態結束                                                                               |
| `__Host-ls_rt`                                                 | 登入狀態結束後再 30 天；`Max-Age` 是 `expires_at + 30 天 − now`                                    |
| 資料庫的延續憑證（`token_grace_after_natural_end`）            | 自然到期後 30 天才由每日工作清掉。少了這一半，憑證查不到，平台會回「無效」而不是「過期」           |
| 期限到之前就撤銷的登入狀態的延續憑證                           | 不變：每日清掉，之後延續回「無效」。因期限而結束的，不論 `revoked_at` 寫了沒有，都照上一列留 30 天 |
| 登入狀態的 90 天與 7 天、`expires_at`、access token 的 15 分鐘 | 不變                                                                                               |

**過期的登入狀態不論問幾次都答「過期」**：第一次發現過期的延續會撤銷它（寫下 `revoked_at`）再回「過期」。兩個分頁同時發現，或第一次的回應遺失時，第二次會先看到「已撤銷」。`SessionService.refresh` 因此依序判斷；第 1～3 種在查到憑證時與鎖住帳號後重讀時都判斷，第 4、5 種只在重讀之後：

1. 帳號停用或已刪除（`may_sign_in` 不成立）：`SessionInvalidError`。
2. 有 `revoked_at`，而且撤銷的那一刻已經超過期限（`is_expired(started_at, last_seen_at, revoked_at)`）：`SessionExpiredError`。
3. 有 `revoked_at`，撤銷時還沒過期（登出、改密碼、疑似被盜用等）：`SessionInvalidError`。
4. 沒有 `revoked_at`，登入狀態已超過期限：照現況撤銷它，再丟 `SessionExpiredError`。
5. 登入狀態還有效，而這張憑證沒用過、已超過自己的 `expires_at`：`SessionExpiredError`。不撤銷登入狀態，它可能還靠另一張憑證使用中。已用過的憑證不看這一條，照現況判斷重用與寬限。

第 2、5 種什麼都不寫，也不讓任何人登入；router 照樣清掉三個 cookie。

**多留的憑證不能做什麼**：`SessionService.refresh` 先看 `started_at` 與 `last_seen_at`，過期就拒絕。另外兩個 cookie 已經沒了，其他端點都回 `401 AUTH_REQUIRED`。`CsrfMiddleware` 沒有 access cookie 時本來就放行到認證那一步，延續與登出本來就不查 CSRF，所以 `core/csrf.py` 不改。前端以記憶體裡的值辨認登入狀態，CSRF cookie 到期不影響。

| 之後發生什麼             | 留著的 `__Host-ls_rt`                                       |
| :----------------------- | :---------------------------------------------------------- |
| 延續被拒絕（過期、無效） | 現有的 `clear` 把三個一起清掉，之後的請求只聽到「需要登入」 |
| 登出                     | 同樣三個一起清；登入狀態已過期時不記成登出（01-05-S04）     |
| 同一個帳號或別的帳號登入 | 三個名稱相同，全部被新的值蓋掉                              |
| 以驗證連結註冊新帳號     | 舊憑證已過期，`end_on_this_device` 什麼都不做；三個被蓋掉   |
| 超過 30 天               | 瀏覽器自己丟掉，平台只回「需要登入」，登入頁沒有句子        |

原因不另外記在後端；延續憑證仍只存雜湊。

## 關鍵情境

後端的判斷寫在上一節，所以圖畫到前端把人帶到哪裡為止，不畫 Router 以內。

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
  F->>Q: redrawn（等守門換過畫面）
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
    F->>Q: redrawn，不再問
    F-->>P: 原本的 401
  else 讀取失敗時還不知道
    F->>Q: stillSameAccount，重新問一次
    Q->>B: GET /api/v1/current-session
    B-->>Q: 401 AUTH_REQUIRED
    Q->>E: sessionEndCode
    E-->>Q: ACCOUNT_SESSION_EXPIRED
    F->>Q: redrawn
    F-->>P: 原本的 401
  end
  Note over P,Q: 兩種順序都是登入頁，句子相同
```

### Scenario: 兩個分頁同時發現逾時，兩邊都說已過期

```mermaid
sequenceDiagram
  participant A as 分頁甲
  participant C as 分頁乙
  participant R as Router
  participant S as SessionService
  participant DB
  par 帶著同一張延續憑證
    A->>R: POST /api/v1/session-refreshes
  and
    C->>R: POST /api/v1/session-refreshes
  end
  R->>S: refresh（甲）
  S->>DB: 鎖住帳號、重讀登入狀態
  S->>S: 超過期限
  S->>DB: UPDATE revoked_at，COMMIT
  R-->>A: 401 ACCOUNT_SESSION_EXPIRED，清掉三個 cookie
  R->>S: refresh（乙，查到時或鎖住後重讀時）
  S->>DB: 讀登入狀態，已有 revoked_at
  S->>S: 撤銷時已超過期限
  R-->>C: 401 ACCOUNT_SESSION_EXPIRED，清掉三個 cookie，什麼都不寫
```

兩個分頁的登入頁都說「登入已過期」。乙的請求若在 cookie 清掉之後才送出，就沒有憑證可帶，沒有句子（Q3）。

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
  else 延續之後仍是 401，或延續衝突用完的 409
    B-->>F: 401 AUTH_REQUIRED
    F->>Q: stillSameAccount
    Q->>B: GET /api/v1/current-session
    alt 還在
      B-->>Q: 200，同一個帳號
    else 平台沒有回應
      B-->>Q: 5xx、逾時或斷線，登入狀態不動
    end
    F-->>P: 原本的失敗
  end
  Note over P: 現有的失敗說明與「重試」
```

### Scenario: 重試仍失敗就帶回登入頁

01-05-S24。讀取遇到的延續兩次都是 `409`，走上一張圖的第二支：由重新問的答案決定，查登入狀態也通不過就到登入頁。衝突本身不是原因，沒有記著原因時登入頁沒有句子。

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
  Note over P,B: 前端仍認定乙是登入中，不因甲的失敗換頁
```

這裡說的只有前端的判斷；回應裡的 `Set-Cookie` 由瀏覽器套用，不經過這一步。重新登入之前（登入頁上）才到的也一樣：記著的值是 `null`，不記、不問，登入頁的句子不會再出現或改變。

## 還沒用到的焦點要求

`removeQueriesOtherThanSession` 結束登入狀態時，一併呼叫現成的 `clearListFocus()`（Q5）。登出、查到已結束、換帳號都經過這一處；換帳號原本就會清，多清一次沒有影響。查到同一個帳號時不經過這裡，焦點要求照舊（07-02-S88）。`lib/list-focus.ts` 不改。

## `guarded-read.ts` 與 `read-failure.ts`

兩個檔案都**留著、不改**。#778 正在改用到它們的 `workspace-reads.ts` 與 `workspace-screen.ts`，本單不要求那邊配合。

- `guarded-read.ts` 做兩件事。「登入狀態結束後，回來的答案不寫進快取」仍然需要。「收到 `401` 就再問一次」從此是多的：`apiFetch` 交出 `401` 之前已經問過，它再問一次得到相同的答案，無害。
- `read-failure.ts` 分辨拒絕與失敗，和這次無關。

合併後、#778 也合併後可以拿掉（不在本單）：`guarded-read.ts` 再問一次的那一段（改成失敗時只看 `session.aborted`）；儀表板、任務列表、`read-together.ts` 的 `recheckSession`、個人設定、系統管理各自「`401` 就再問」的部分，它們為 `403` 重查的部分要留。

#778 之後的儲存與送出經過 `apiFetch` 就有同樣的處理，不必自己寫。

## 每一頁要改什麼

**改的檔案**（主要在 `api/` 與 `features/auth/`；另有各頁的讀取與後端三個檔案；`frontend/src/lib/`、`frontend/src/app/` 的程式與 #778 的目錄都沒有）：

| 檔案                                                                                                                                                                                | 改什麼                                                                                                                                                       |
| :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frontend/src/api/session-end.ts`                                                                                                                                                   | 新增：記下、讀出、忘掉原因                                                                                                                                   |
| `frontend/src/api/session-watch.ts`                                                                                                                                                 | 加 `knownSession`、`leaveSession`、`isLeaving`、`sessionStands`、`mayHandOver`（等待上限 `ASK_LIMIT_MS`）、`isUnanswered`；`watchSessionWith` 多收 `redrawn` |
| `frontend/src/api/session-refresh.ts`                                                                                                                                               | `refreshSession` 失敗時先記下原因再交出錯誤                                                                                                                  |
| `frontend/src/api/mutator.ts`                                                                                                                                                       | `apiFetch` 失敗的那一支多一步；停止重送時記下 `stoppedBy`（見上）                                                                                            |
| `frontend/src/features/auth/notice.ts`                                                                                                                                              | `noticeForSessionError` 多收一個記著的原因，優先於 `AUTH_REQUIRED`、延續衝突與沒有回應                                                                       |
| `frontend/src/features/auth/session-query.ts`                                                                                                                                       | 查登入狀態的判斷順序（見上）；得知有人登入時、`clearSessionNotice` 與 `markSignedOut` 忘掉原因；清快取時清焦點要求；`watchSession` 的問題與 `redrawn`        |
| `frontend/src/features/auth/use-sign-out.ts`                                                                                                                                        | 送出登出前呼叫 `leaveSession()`                                                                                                                              |
| `frontend/src/features/task-management/task-new/use-task-creation-options.ts`                                                                                                       | 只有 `403 PERMISSION_DENIED` 是無權限；`401` 是讀取失敗                                                                                                      |
| `frontend/src/features/admin/` 的 `user-management/use-user-list.ts`、`audit-log/audit-log-sheet.tsx`、`role-settings/use-role-matrix.ts`、`role-settings/role-audit-log-sheet.tsx` | 同上：讀取的 `401` 顯示失敗與「重試」，不當成失去存取                                                                                                        |
| `frontend/src/features/task-management/task-detail/members/use-member-list.ts` 的 `lostAccess`（`use-member-search.ts` 也用它）                                                     | 同上；`404` 不變                                                                                                                                             |
| `frontend/src/features/task-management/task-detail/overview/use-task-overview.ts`                                                                                                   | 同上；`404` 不變                                                                                                                                             |
| `frontend/src/features/task-management/task-list/` 的 `use-task-list.ts`（`refused` 與重查時的讀取）、`task-list-area.ts` 的 `failed`                                               | 同上                                                                                                                                                         |
| `frontend/src/features/account-profile/` 的 `use-profile-data.ts`（`refused` 與重查時的讀取）、`profile-data-state.ts`                                                              | 同上                                                                                                                                                         |
| `backend/app/core/cookies.py`                                                                                                                                                       | 常數與 `__Host-ls_rt` 的保留時間                                                                                                                             |
| `backend/app/modules/account/service/session.py`                                                                                                                                    | 已過期才撤銷的登入狀態回「過期」（見上）                                                                                                                     |
| `backend/app/modules/account/service/retention.py`                                                                                                                                  | `token_grace_after_natural_end` 取同一個常數                                                                                                                 |

**各頁**：`401` 交到頁面時已經問過，只剩「還在」或「不知道」，所以每一個讀取都把它當成讀取失敗，顯示現有的失敗畫面與「重試」。只改讀取，寫入仍用 `isAccessLoss`：登入狀態結束時它讓寫入不跳出失敗通知。其餘的讀取本來就是這樣，只加測試。

成員與概覽另有一個理由：這兩個分頁把失去存取交給頁面的 `retryAll`，它會重讀整個任務。只有分頁自己的讀取收到 `401` 時，重讀又得到 `401`，會一直重複；改成讀取失敗之後就停在「重試」。

| 頁面或面板                               | 因為上面的改動而變成                   | 測試                                                                    |
| :--------------------------------------- | :------------------------------------- | :---------------------------------------------------------------------- |
| 任務詳情：整頁、概覽、設定、成員         | 帶去登入頁、有說明                     | `session-ended.test.tsx` 每一塊一則；設定另有旅程；停用成員一則（見下） |
| 任務詳情：設定的儲存、概覽的操作         | 登入頁有說明                           | `session-ended.test.tsx` 儲存一則；其餘由現有測試守著                   |
| 新增任務：選項                           | 帶去登入頁；`403` 仍是無權限           | `session-ended.test.tsx`                                                |
| 新增任務：建立                           | 登入頁有說明，沒有失敗提示             | `session-ended.test.tsx`                                                |
| 側欄的任務角色摘要                       | 帶去登入頁                             | `session-ended.test.tsx`                                                |
| 儀表板、任務列表、個人設定、系統管理各頁 | 登入頁有說明                           | `session-ended.test.tsx` 每頁一則；任務列表另有旅程；登入狀態還在的見下 |
| 標記清單、標記工作區                     | 登入頁有說明                           | 標記清單一則；工作區由現有測試守著，不動它的檔案                        |
| 登入頁                                   | 不變                                   | 現有 `router.test.tsx`、`login-view.test.tsx`                           |
| Google 回程、驗證連結等不經守門的頁面    | 不變；使用者之後到登入頁時才看得到說明 | 現有測試                                                                |

## 測試

每一則先在沒有改動時看到失敗，標「守著」的除外（它們守住不該變的行為，改動前後都通過）。

**單元測試**

| 檔案                                               | 證明什麼                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| :------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frontend/src/api/session-end.test.ts`（新）       | 兩種原因都記得住；第一個留著；其他錯誤不記；未登入、已換一段、正在登出時不記；忘掉之後沒有                                                                                                                                                                                                                                                                                                                                                                                 |
| `frontend/src/api/session-watch.test.ts`           | 延續後仍是 `401`、延續衝突用完的 `409`：讀取與寫入各問一次；三個同時失敗只問一次；上一段的失敗不問；得知結束後不再問；還在、沒有回應、被取消、等滿 15 秒時交出原本的失敗；換帳號時是 `aborted`；結束時等 `redrawn` 之後才失敗；寫入重送前 cookie 不見也問，交出 `401`。守著：`403`、`404`、`503`、斷線、`ACCOUNT_INVALID_CREDENTIALS` 都不問                                                                                                                               |
| `frontend/src/api/session-refresh.test.ts`         | 共用同一次延續的請求拿到錯誤時，原因已經記下                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `frontend/src/features/auth/notice.test.ts`        | 記著原因時，`AUTH_REQUIRED`、延續衝突與沒有回應都用它選句子。守著：沒有原因時照現況                                                                                                                                                                                                                                                                                                                                                                                        |
| `frontend/src/features/auth/session-query.test.ts` | 句子來自記著的原因；因失敗而重新問、沒有回應時，登入狀態與其他快取都不動，瀏覽器換了登入狀態時除外；得到答案之前換頁的檢查也相同，得到答案之後就照現況；斷線（`onlineManager.setOnline(false)`）時，請求在上限內失敗；問題被取消而瀏覽器已換登入狀態時回 `false`；登入頁顯示前再查一次，句子還在；顯示後再查，沒有句子；重新登入、換帳號、登出後忘掉；結束時焦點要求清掉。守著：同一個帳號時焦點要求還在；第一次開啟平台、或沒有請求失敗過的換頁檢查，沒有回應時仍是未登入 |
| `frontend/src/features/auth/use-sign-out.test.tsx` | 登出的回應回來之前，別的請求或查登入狀態的那一次聽到「無效」，登入頁仍沒有句子；登出完成後才回來也一樣                                                                                                                                                                                                                                                                                                                                                                     |

**後端測試**

| 檔案                                                                    | 證明什麼                                                                                                                                                                                                                                                                                                                                                                     |
| :---------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/tests/unit/test_cookies.py`                                    | access 與 CSRF 的 `Max-Age` 到 `expires_at`；refresh 多 30 天；清除仍是三個都 `Max-Age=0`                                                                                                                                                                                                                                                                                    |
| `backend/tests/unit/account/test_retention_policy.py`                   | 延續憑證多留的時間與 cookie 相同                                                                                                                                                                                                                                                                                                                                             |
| `backend/tests/integration/account/test_session_refresh.py`             | `Browser` 照收到的 `Max-Age` 前進時間：8 天後只剩 refresh cookie，一般請求回 `AUTH_REQUIRED`，延續回 `ACCOUNT_SESSION_EXPIRED` 並清掉三個；滿 90 天相同；38 天後一個都不剩，回 `AUTH_REQUIRED`；過期後登出不記成登出；別的帳號登入後三個都是新的值；兩個 `Browser` 帶同一組 cookie，過期後先後延續都回「過期」，第二次沒有寫入。守著：登出、重用、停用的登入狀態仍回「無效」 |
| `backend/tests/integration/account/test_account_retention_temporary.py` | 自然到期 29 天的延續憑證還在，延續回「過期」；31 天的已清掉                                                                                                                                                                                                                                                                                                                  |

`backend/tests/support/browser.py` 的 `Browser` 為此記下每個 cookie 的 `Max-Age`，加一個前進時間的方法。

**畫面測試**：新檔 `frontend/src/app/session-ended.test.tsx`，經過真正的路由、守門與外殼，MSW 只扮演平台。上表每一塊一則：先正常載入，接著那一塊的下一次請求與登入狀態都被拒絕、延續只有第一次說得出原因；預期在登入頁、有對的那一句、過程中沒有出現失敗畫面或「重試」。另有這幾則：

- 停用一位成員時登入狀態結束。這個寫入沒有自己再問登入狀態，最能看出交出失敗的時機：在守門換畫面之前，成員分頁不得重讀、變成失敗或跳出通知。
- 重新問登入狀態時 `503`：人留在原頁，有失敗與「重試」，頁籤還在；新增任務與使用者管理的讀取各一則。
- 兩次延續都 `409` 的讀取：登入狀態也查不通就到登入頁，查得通就留在失敗畫面。
- 登入狀態還在、讀取收到 `401`：任務詳情的成員與概覽、任務列表、個人設定各一則，都顯示失敗與「重試」；成員與概覽另外數請求，按「重試」之前不再增加。
- 登入狀態還在時任務詳情的整頁讀取留在失敗畫面（守著）；原因不在網址、`history.state`、`localStorage`、`sessionStorage`；上一段的失敗在重新登入之後才到，人留在原頁；在登入頁重新登入再登出，沒有句子。

測試要先讓 `document.cookie` 讀得到 `__Host-ls_csrf`（`account-change.test.tsx` 已有做法），否則頁面認不出有登入，新的那一步不會跑，測試也就證明不了什麼。每則之後以 `forgetSessionEnd()` 與 `rememberSession(null)` 復原。

**旅程**：新檔 `e2e/account/session-ended.spec.ts`，登入狀態在真正的後端結束，沒有假的回應。`e2e/shared/accounts.ts` 加 `revokeSessions(email)`，用 `account_db.py` 現成的 `set --revoke-sessions`；過期用現成的 `ageSessions`，並加 `outliveSignIn(context)` 讓瀏覽器的 cookie 也走過同一段時間：以 `context.cookies()` 讀出，每個都把到期時間往前移「access cookie 剩下的時間加 1 分鐘」，全部清掉後把還沒到期的放回。放回的是讀出來的那一個物件（`domain`、`path`、`secure` 都照原樣），只換 `expires`；改用 `url` 加回會被瀏覽器拒絕。哪個 cookie 還在，由後端給的時間決定，測試不寫死名稱。

| 測試標籤                 | 步驟                                                                   | 預期                                                                                    |
| :----------------------- | :--------------------------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| `[01-05-S06][01-05-S27]` | 英文介面，任務列表已載入；登入狀態滿 90 天，瀏覽器走過同一段時間；搜尋 | 登入頁，`Session expired, please sign in again`；網址沒有 query                         |
| `[01-05-S07]`            | 中文介面；閒置超過 7 天，瀏覽器走過同一段時間；重新開啟平台            | 登入頁，「登入已過期，請重新登入」；重新整理後沒有                                      |
| `[01-05-S28]`            | 英文介面，任務詳情已載入；撤銷登入狀態；點設定                         | 登入頁，`Authentication failed, please sign in`；沒有出現過「重試」；重新登入後照常使用 |

**台帳**（`scenario-ledger.json`）：

| 驗收列         | 誰帶                                                                     | 台帳                                                             |
| :------------- | :----------------------------------------------------------------------- | :--------------------------------------------------------------- |
| 01-05-S06      | 後端整合測試、e2e（原有的與這次的）                                      | 已登記 `e2e`，不變                                               |
| 01-05-S07      | 後端整合測試，這次加 e2e                                                 | **新增一筆，owner 為 `e2e`**：被帶回登入頁只有瀏覽器的旅程看得到 |
| 01-05-S24      | 現有的 `session-guard.spec.ts`；讀取遇到的那一條由不帶標籤的畫面測試守著 | 不需要                                                           |
| 01-05-S27、S28 | 只有 e2e（原有的與這次的）                                               | 不需要                                                           |

新的單元與畫面測試不帶驗收編號，避免同一列多出沒有登記的擁有者。

## 規格 delta 要動的地方

給 planner。`openspec/specs/` 動這四份：

- `login-session`「被動登出時顯示對應的一句」：補上「剛因延續而得知原因的登入狀態，之後的查詢只聽到 `AUTH_REQUIRED` 時仍顯示那一句，顯示一次」；沒有登入狀態、也沒有記著原因時不顯示；正在登出的那一段不顯示。
- `login-session` 的 cookie：「登入憑證只放在 cookie」補上 `__Host-ls_rt` 比另外兩個多留 30 天；加 Scenario「兩個分頁同時發現逾時，兩邊都說已過期」；「延長不會越過絕對上限」的 Scenario 現在寫 `__Host-ls_rt` 的到期時間不晚於 90 天，改成說**延續憑證本身**。
- `account-retention`「已結束登入狀態的延續憑證每天清除」：自然到期後 1 天改成 30 天，Scenario 的時間與名稱跟著改。
- `task-creation`：「已開著的新增任務頁籤失權時在頁籤內顯示無權限」只留 `403`。
- `frontend-api-client`：新增一條「延續後仍不通就重新問登入狀態」，含 `409` 用完也問、共用一次、上一段的失敗不算、還在或沒有回應時交出原本的失敗、寫入重送前 cookie 不見也問、讀取與寫入相同。

`auth-guard`「守門查詢失敗時當成未登入」的情境都是第一次開啟平台，不變；路由相關的規格也不變。

## 常駐文件異動

- `docs/diagrams/architecture/frontend-routes.mdx`（路由與元件沒有變，所以由本文記錄，不在 `ui-design.md`）
- `docs/diagrams/architecture/backend-modules.mdx`
- `docs/diagrams/architecture/error-codes.mdx`
- `docs/diagrams/architecture/data-table-dictionary.mdx`
- `docs/development/architecture.mdx`

| 節                                                                        | 異動 | 摘要                                                                             |
| :------------------------------------------------------------------------ | :--- | :------------------------------------------------------------------------------- |
| 目錄                                                                      | 修改 | `api/` 那一行加上 `session-watch.ts` 與 `session-end.ts`                         |
| 單一 HTTP 邊界                                                            | 新增 | 延續後仍不通時怎麼重新問、沒有回應時怎麼辦、什麼時候不問                         |
| 登入狀態與守門                                                            | 修改 | 原因放在哪裡、什麼時候忘掉；`sessionQueryOptions` 清掉焦點要求；登入頁句子的選法 |
| 決策紀錄                                                                  | 新增 | 五份各一列                                                                       |
| `backend-modules.mdx` 的 `cookies.py` 與 `retention.py`                   | 修改 | refresh cookie 與延續憑證多留 30 天；延續的判定順序                              |
| 字典的 `account_refresh_token`                                            | 修改 | 「保留」那一列的 1 天改成 30 天                                                  |
| `error-codes.mdx` 的 `ACCOUNT_SESSION_EXPIRED`、`ACCOUNT_SESSION_INVALID` | 修改 | 因過期而撤銷的登入狀態回哪一個                                                   |
| `architecture.mdx` §認證與授權                                            | 修改 | token 的效期與 cookie 的保留時間分開寫                                           |

`endpoint-authorization.mdx` 沒有異動。

## 資料模型異動

沒有表、欄位、索引或 migration 的異動，ER 不變。只有 `account_refresh_token` 的保留時間從自然到期後 1 天改成 30 天，已寫進字典；SQLite 與 PostgreSQL 相同。

## 給使用者的介面說明

**`SessionCookies.set_session`**（`backend/app/core/cookies.py`）：

- **呼叫方式**：同步，不做 I/O；簽章不變，現有的呼叫者（登入、延續、Google 登入、註冊驗證共用的 `_deliver`）都不必改。
- **例外**：`expires_at` 或 `now` 沒有時區時丟 `ValueError`，是伺服器的程式錯誤，不是使用者可修正的拒絕；沒有呼叫端傳入的 callback。
- **`expires_at` 的意思不變**：登入狀態的到期時間。呼叫端**不要**自己加 30 天。
- **生命週期**：全是 static method，不留狀態；清除由 router 呼叫 `clear`，三個 cookie 一起清。沒有重試。
- **`ENDED_SESSION_GRACE`** 的下一個使用者是 `RetentionPolicy`；要改保留時間只改這一處。

**`apiFetch`**：呼叫的人不需要改任何寫法。延續後仍不通時會晚一點才失敗，拿到的錯誤與現在相同；唯一不同的是寫入在重送前 cookie 不見或換掉時，得到 `401` 而不是 `aborted`。

## 權限檢查點

沒有改變。能不能通行仍由後端每次判定；前端這一步只是再問一次後端，不自己推斷登入狀態。

- 原因只有兩個固定的錯誤碼，選出的是規格 01-05 的兩句，不帶帳號或裝置資訊（01-05-S30）。
- 登入狀態結束時沿用現有的清除：查詢快取、寫入的內容與頁籤都清掉，之後才到的答案不寫回去。測試集答案的隔離不受影響，本單沒有新的讀取，也沒有把任何回應內容多留一份。
