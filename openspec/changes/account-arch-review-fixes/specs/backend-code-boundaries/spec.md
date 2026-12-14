# Spec Delta

## MODIFIED Requirements

### Requirement: 已鎖帳號只由入口在前提成立後簽發

寫入帳號資料的唯一憑據是已鎖帳號。系統 SHALL 只在入口鎖到列、重讀、宣告的前提全部成立之後簽發已鎖帳號；帳號列鎖本身只交回帳號資料，不交出已鎖帳號。寫入方法收到入口在這一筆交易簽發的已鎖帳號以外的任何東西時，MUST 在送出任何語句之前以程式錯誤（`500`）結束。簽發憑據 MUST 只能登記一次。帳號 service MUST 自己建入口、不收外來入口，且 MUST NOT 可繼承、入口綁定後不可換；入口與列鎖 MUST NOT 可繼承；列鎖 MUST 只接受共用層宣告為它交出的那一種 session，也就是確切的資料庫 session 型別。

來源：issue #1017 維護者決議 12（執行時保證，見 issue 決議留言）及其後續（Codex 第三輪審查：同 session 假鎖；第四輪審查：service 的入口接縫；第五輪審查：service 子類別換掉入口）；system-design §service 自己建入口，不收外來的入口；system-design §已鎖帳號只由入口簽發（決議 12）、§測試只能讓真的列鎖暫停，不能換掉它；backend-agent-rules B1、B16；ADR-003 D3、D7；issue #1049 工作項 1（clarification Q1）。

#### Scenario: 自己建構的已鎖帳號在送出任何語句前被拒

- **WHEN** 測試在入口以外直接建構一個已鎖帳號（不帶憑據、或帶一個自己產生的物件當憑據）
- **THEN** 建構本身以偽造的程式錯誤失敗，沒有產生任何已鎖帳號，資料庫沒有收到任何語句

#### Scenario: 列鎖交回的值、帳號識別碼與子類別實例都寫不進去

- **WHEN** 在兩種資料庫上，分別把帳號列鎖交回的帳號資料、帳號識別碼、已鎖帳號型別的子類別實例交給一個帳號擁有資料的寫入方法
- **THEN** 三次都以偽造的程式錯誤結束；記錄到的語句中，沒有任何一句是這次寫入送出的，資料庫沒有任何改變

#### Scenario: 簽發憑據只能登記一次

- **WHEN** 入口載入之後，再登記一次簽發憑據
- **THEN** 第二次登記以程式錯誤失敗，入口原本的憑據不變，入口照常簽發

#### Scenario: 入口不接受外來的列鎖，暫停點換不掉列鎖的語句

- **WHEN** 建構入口時傳入一個外來的列鎖（不論綁在哪個 session、以什麼名稱或別名呼叫入口）
- **THEN** 建構就以型別錯誤失敗，沒有鎖到任何列
- **AND** 以測試用的暫停點在三個固定位置（鎖管理員集合之前、鎖目標之前、目標已鎖而尚未重讀）各插入一個動作時，記錄到的語句仍包含對目標帳號列的鎖定與鎖定之後的重讀；暫停點的回傳值被忽略，入口簽發的已鎖帳號帶的是重讀出來的帳號資料

#### Scenario: 暫停時結束交易就不簽發

- **WHEN** 在兩種資料庫上，暫停點在「目標已鎖而尚未重讀」時 commit 或 rollback 這一筆交易
- **THEN** 入口以「暫停期間鎖被放掉」的程式錯誤結束，沒有簽發任何已鎖帳號，之後也沒有任何寫入

#### Scenario: 帳號 service 不留入口的接縫

- **WHEN** 對 18 個帳號 service 的建構子傳入一個入口（不論是真的入口、入口的包裝物件，或以別名傳入）
- **THEN** 建構以型別錯誤失敗；不傳時 service 自己建立綁在同一個 session 的真入口，`enter` 檢查的前提就是 service 原始碼裡寫在 `enter` 那一行的前提

#### Scenario: 帳號 service 不能被繼承

- **WHEN** 對 18 個帳號 service 之一定義子類別（例如先呼叫父類別的建構再換入口的子類別）
- **THEN** 定義子類別時就以型別錯誤（`account_service_is_final`）失敗，沒有建出任何 service

#### Scenario: service 的入口與入口的列鎖綁定後不能再換

- **WHEN** 一個帳號 service 建好之後再指派它的入口，或一個入口建好之後再指派它的列鎖
- **THEN** 以屬性錯誤失敗（service 為 `account_gate_already_bound`），原本的入口與列鎖不變，沒有送出任何語句

#### Scenario: 會建入口的 service 都在名單上且不可繼承

- **WHEN** 掃描帳號 service 目錄，找出每個在建構時指派入口的類別
- **THEN** 找到的類別集合恰等於 18 個 service 的名單；每一個定義子類別都失敗、建好後再指派入口都失敗；名單與找到的不一致時測試失敗

#### Scenario: 入口與列鎖不能被繼承或換掉方法

- **WHEN** 分別定義入口、同步入口、帳號列鎖、同步帳號列鎖的子類別，或在它們的實例上指派 `enter`、`acquire` 等屬性
- **THEN** 定義子類別時以型別錯誤失敗；在實例上指派屬性以屬性錯誤失敗；兩種情況都沒有鎖到任何列

#### Scenario: 列鎖拒絕不是確切資料庫 session 型別的 session

- **WHEN** 以一個包住真 session 的代理物件，或資料庫 session 型別的子類別實例，建立帳號列鎖或經它建立入口
- **THEN** 建立列鎖時就以「session 不可信」的程式錯誤（`account_lock_untrusted_session`）失敗，沒有送出任何語句、沒有簽發任何已鎖帳號
- **AND** 以 API 請求取得的 async session，以及每日工作的 worker session（共用層宣告的 worker session 型別，確切是資料庫 session 型別本身，不是工廠產生的子類別）建立時照常運作，每日頭像回收與孤兒掃描照常完成
- **AND** 帳號列鎖判斷 session 可不可信，依據的是共用層對外提供的判準（見 `worker-database`「共用層宣告它交出的 session 型別，並提供唯一的判準」）；帳號模組不另寫自己的型別比對

#### Scenario: 前提不成立時入口沒有簽發任何已鎖帳號

- **WHEN** 宣告「可登入」的動作經入口時，帳號已停用
- **THEN** 入口只回報「已停用」，呼叫端沒有拿到任何已鎖帳號，這筆交易裡沒有可用來寫入的憑據

### Requirement: 繞過帳號寫入入口時檢查失敗

後端檢查 SHALL 在下列任一情況失敗，且每則違規訊息 MUST 以 `enter the account write gate first: AccountWriteGate.enter (app/modules/account/service/account_gate.py)` 結尾：入口以外匯入或指名帳號列鎖；repository 寫入方法沒收已鎖帳號或沒確認它仍在同一筆交易；上層直接改帳號資料；寫入方法收到的不是入口交回的帳號；入口以外建構已鎖帳號；取用簽發憑據或繞過已鎖帳號的建構與唯讀限制；在 `app/` 傳替換協作者的關鍵字參數、另寫撤銷登入狀態的方法，或事後改入口、列鎖。豁免以完整路徑判斷，其餘寫入方法的例外 SHALL 列清單並各帶理由。入口檢查 SHALL 在後端架構 lint 執行。

來源：issue #1017 §預期調整、§附註；維護者決議 6、11、12（clarification Q6、Q11；issue #1017 決議 12）；backend-agent-rules B12、B16；agent-rules R8；testing-agent-rules T1、T3、T6；issue #1049 工作項 2、3（clarification Q2、Q3、Q8）。

#### Scenario: 入口以外的程式匯入帳號列鎖時檢查失敗

- **WHEN** 樣本樹中分別讓帳號模組的某個 service（入口本身除外）、另一個 repository 檔、帳號 repository 套件的 `__init__` 匯入帳號列鎖，各執行一次後端分層檢查
- **THEN** 三次檢查都以非 0 結束，並指出「Only the account write gate locks account rows」被違反
- **AND** 只有入口匯入帳號列鎖、其他 service 經入口間接到達時，檢查以結束碼 0 結束

#### Scenario: 帳號模組的現況通過入口檢查

- **WHEN** 對本 change 合併時的 `app/modules/account/` 執行入口檢查與後端分層檢查
- **THEN** 入口檢查回報零筆違規，分層檢查以結束碼 0 結束
- **AND** 入口檢查與它的樣本測試是在後端架構 lint 那一步執行的（見 `ci-quality-gates`「後端架構 lint 在 CI 以獨立步驟執行一次」），兩個資料庫的測試輪都不收集它們

#### Scenario: 刪除後個資寫回的修正前程式使檢查失敗

- **WHEN** 對 #942 修正前的個人資料 service 原始檔執行入口檢查
- **THEN** 回報至少一筆「service 直接改帳號資料」的違規，指出 `user.name, user.contact_info = name, contact_info` 與 `user.avatar_url = reference` 所在的行，訊息含 `AccountWriteGate.enter`

#### Scenario: 登入沒鎖帳號的修正前程式使檢查失敗

- **WHEN** 對 #942 修正前的登入 service 原始檔執行入口檢查
- **THEN** 回報至少一筆「寫入方法收到的不是入口交回的帳號」的違規，指出以讀取得到的帳號建立登入狀態那一行，訊息含 `AccountWriteGate.enter`

#### Scenario: 送出新 Email 沒重驗憑證的修正前程式使檢查失敗

- **WHEN** 對 #868 修正前的送出新 Email service 原始檔執行入口檢查
- **THEN** 回報至少一筆「寫入方法收到的不是入口交回的帳號」的違規，指出寫入待驗證變更那一行，訊息含 `AccountWriteGate.enter`

#### Scenario: 用連結時沒先鎖帳號的修正前程式使檢查失敗

- **WHEN** 對 #868 修正前的換 Email 驗證 service 原始檔執行入口檢查
- **THEN** 回報至少一筆「寫入方法收到的不是入口交回的帳號」的違規，指出以帳號識別碼取用連結那一行，訊息含 `AccountWriteGate.enter`

#### Scenario: 每一種繞過寫法都被抓到

- **WHEN** 樣本分別寫成：把帳號識別碼另取別名再傳進寫入方法、以 `setattr` 改帳號欄位、service 直接對帳號資料表下更新語句、把資料庫的刪除語句改名匯入後再呼叫、新增一個寫入帳號資料卻沒收已鎖帳號的 repository 方法、收了已鎖帳號卻沒確認它仍在同一筆交易的 repository 方法、以一次加入多列的寫法寫入帳號資料、在入口以外自己建構已鎖帳號、在入口以外指名帳號列鎖、讀取入口的簽發憑據或任何物件的憑據欄位、在入口以外登記簽發憑據、繞過建構子產生已鎖帳號、繞過唯讀限制改已鎖帳號的欄位，執行入口檢查
- **THEN** 每個樣本各回報至少一筆違規，訊息都含 `AccountWriteGate.enter`；五條規則（repository 寫入方法、上層直接改資料、寫入方法收到的帳號、已鎖帳號的建構處、列鎖與簽發憑據的取用）每一條至少被一個樣本觸發

#### Scenario: 傳替換協作者的參數或事後改入口時檢查失敗

- **WHEN** `app/` 裡的樣本分別寫成：以 `gate=`、`lock=`、`pause=`、`hasher=`（限流 service 以外）或寫入用 repository 的參數名呼叫任何東西（含以別名呼叫）；在帳號 service 的建構呼叫中用 `**` 展開；在 18 個 service 與兩個入口自己類別本體的建構子以外指派 `._gate` 或 `._lock`（含子類別的建構子、同名但不同路徑的類別）；以 `setattr` 或 `object.__setattr__` 帶字面的 `"_gate"`、`"_lock"`；對入口、同步入口、帳號列鎖、同步帳號列鎖的類別指派屬性或 `setattr`；在 `app/` 的任何類別範圍繫結 `revoke_all` 或 `revoke_others`（在類別範圍執行的繫結：`def` 與 `class`、一般／帶型別標註／擴增／解構賦值、`for`、`with … as` 與 `except … as` 的目標、匯入、型別別名、`match` 的捕捉（含 `as`、`*rest`、`**rest`）、類別範圍內任何運算式裡的海象運算子（含巢狀 `def` 的裝飾器、預設值、型別標註，以及巢狀類別的裝飾器、基底與關鍵字參數），寫在類別本體的 `if`、`for`、`while`、`with`、`try`、`match` 區塊裡也算；函式、lambda 與巢狀類別的本體是另一個範圍，不讀；生成式的迭代目標留在生成式自己的範圍，但生成式裡的海象運算子依 PEP 572 繫結到外層範圍，照樣計入）；在類別本體以外以屬性賦值或 `del` 設定、刪除這兩個名字的屬性（例如 `Quiet.revoke_all = f`），或以 `setattr`、`delattr`、`object.__setattr__`、`type.__setattr__` 帶字面的 `"revoke_all"`、`"revoke_others"`；類別本體的豁免只有帳號登入狀態 service 那支原始檔（`app/modules/account/service/session.py`）模組頂層的類別：登入狀態 service，以及自己的基底直接列出 `typing.Protocol` 的介面類別；`Protocol` 與 `typing` 只從模組範圍的繫結解析，而且該名字在模組範圍的每一個繫結都必須是從 `typing` 匯入（含同名但不同路徑的登入狀態 service、那支檔裡巢狀在其他類別內的同名類別、只在函式內匯入或在模組範圍另被重新繫結的 `Protocol` 名稱或別名（含模組範圍生成式裡的海象運算子，例如以 `from typing import Protocol as Base` 匯入後再寫 `[(Base := object) for _ in (0,)]`）、明示繼承撤銷介面或「開始登入狀態加撤銷」介面並實作 `revoke_all` 的類別、放在那支檔以外而基底列出 `typing.Protocol` 的類別，都不豁免；從類別本體以外設定或刪除這兩個名字沒有豁免）
- **THEN** 每個樣本各回報至少一筆違規，規則是「替換協作者與事後改入口」，訊息含 `AccountWriteGate.enter`；真實的 `app/` 零違規；除了下一條的子類別檢查，`tests/` 不在這條規則的範圍

#### Scenario: 撤銷介面與登入狀態 service 本身定義撤銷方法不算違規

- **WHEN** 樣本分別為：`app/modules/account/service/session.py` 模組頂層的登入狀態 service 在自己的類別本體定義 `revoke_all` 與 `revoke_others`，以及同一個類別本體以賦值繫結 `revoke_all`；同一檔模組頂層一個自己的基底直接列出 `typing.Protocol` 的介面類別定義這兩個方法；`tests/` 裡的測試替身定義這兩個方法；`app/` 裡的類別只定義 `start`；`app/` 裡的類別在方法內的 lambda 裡以海象運算子繫結 `revoke_all`、在方法內的生成式以 `revoke_all` 為迭代目標（兩者都不在類別範圍執行），執行入口檢查
- **THEN** 這些樣本都回報零筆「替換協作者與事後改入口」的違規

#### Scenario: 繼承帳號 service 的類別在 app 與 tests 都被回報

- **WHEN** `app/` 或 `tests/` 裡的樣本定義一個繼承 18 個帳號 service 之一的類別（含以別名繼承）
- **THEN** 回報一筆「替換協作者與事後改入口」的違規；真實的 `app/` 與 `tests/` 零違規

#### Scenario: 同名但不是資料庫寫入的呼叫不算違規

- **WHEN** 樣本分別以快取客戶端刪除一個鍵、以上傳儲存刪除一個物件，執行入口檢查
- **THEN** 兩個樣本都回報零筆違規

#### Scenario: 列鎖與簽發憑據的豁免以完整路徑判斷

- **WHEN** 樣本分別為：與入口同檔名但放在另一個路徑的檔指名帳號列鎖並登記簽發憑據；入口檔本身讀取某個物件的憑據欄位
- **THEN** 兩個樣本都回報違規；入口檔與帳號列鎖檔只在「指名列鎖」（輔助項）與（只有入口檔）「登記與指名簽發憑據」兩項豁免，其餘規則照常檢查

#### Scenario: 例外清單的每一項都有理由

- **WHEN** 讀取入口檢查的例外清單
- **THEN** 每一項都寫明理由；清單只含新建帳號、自己登出與註冊時結束舊帳號那一段、以 Email 為鍵的申請紀錄、保留與清除、孤兒掃描的游標與週期、帳號列鎖本身

## ADDED Requirements

### Requirement: 帳號寫入範圍只有一份來源

入口檢查判定「上層不得直接改的帳號欄位」與寫入順序檢查判定「鎖住帳號之前不得寫的表」，SHALL 取自同一份帳號寫入範圍的來源：前者是帳號擁有的七個資料模型的欄位，後者是這七個模型的表再加上刪除申請與稽核事件兩張表。兩邊 MUST NOT 各自另抄一份表名或欄名；兩邊的範圍 MUST 與本次之前相同，不擴大也不收窄。

來源：agent-rules R4；backend-agent-rules B16；testing-agent-rules T6；issue #1049 工作項 2（clarification Q4、Q5）。

#### Scenario: 兩個檢查的範圍與本次之前相同

- **WHEN** 讀取入口檢查使用的帳號欄位集合，與寫入順序檢查使用的表名集合
- **THEN** 欄位集合等於七個帳號擁有資料模型（帳號、登入狀態、refresh token、一次性連結、待驗證的 Email 變更、通知設定、頭像回收候選）全部欄位的聯集
- **AND** 表名集合恰好是這七個模型的表名，加上刪除申請與稽核事件兩張表，共九張

#### Scenario: 兩個檢查取用同一份來源

- **WHEN** 讀取入口檢查與寫入順序檢查使用的集合，以及由帳號寫入範圍的來源推導出的欄位集合與表名集合
- **THEN** 入口檢查的欄位集合就是來源推導出的欄位集合，寫入順序檢查的表名集合就是來源推導出的表名集合
- **AND** 兩個檢查的原始碼裡都沒有逐一寫出的帳號表名清單

### Requirement: 撤銷登入狀態的協作者以介面宣告，測試替身明示實作

只用到撤銷登入狀態的帳號 service SHALL 以「撤銷登入狀態」的介面宣告它的協作者；Google 登入 SHALL 以「開始登入狀態加撤銷」的介面宣告。正式組裝 MUST 仍交出真的登入狀態 service。讓撤銷失敗的測試替身 SHALL 明示宣告它實作的介面，逐一寫出每個方法，MUST NOT 以動態轉送、不檢查的型別或強制轉型冒充登入狀態 service；介面與替身不一致時型別檢查 MUST 失敗。

來源：testing-agent-rules T4、T6；backend-agent-rules B16；issue #1017 維護者決議 12；issue #1049 工作項 3（clarification Q6、Q7、Q8）。

#### Scenario: 替身與介面不一致時型別檢查失敗

- **WHEN** 樣本讓撤銷介面的 `revoke_all` 多一個必填參數，而測試替身的同名方法沒有跟著改，執行後端型別檢查
- **THEN** 型別檢查失敗，錯誤指向測試替身所在的測試支援檔

#### Scenario: 測試不以強制轉型或動態轉送冒充登入狀態 service

- **WHEN** 讀取讓撤銷失敗的測試替身，以及把它交給帳號 service 的整合測試
- **THEN** 替身明示宣告它實作「開始登入狀態加撤銷」的介面，`start`、`revoke_all`、`revoke_others` 三個方法各自寫出，沒有 `__getattr__` 與 `Any`；這些整合測試沒有把替身強制轉型成登入狀態 service

#### Scenario: 正式組裝仍交出真的登入狀態 service

- **WHEN** 經正式的依賴組裝建立改密碼、連結密碼、換 Email 驗證、連結 Google、更換 Google 帳號、使用者管理與 Google 登入七個 service
- **THEN** 每一個 service 拿到的登入狀態協作者，型別確切是帳號的登入狀態 service 本身

#### Scenario: 改動中途失敗就全部回到原狀

- **WHEN** 在兩種資料庫上，以測試替身讓改密碼的 `revoke_others`、換 Email 驗證與連結密碼的 `revoke_all` 各失敗一次
- **THEN** 每一次交易都 rollback：密碼、連結、Email 變更與登入狀態都與動作之前相同，回覆與本次之前相同
