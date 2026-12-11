# Spec Delta

## ADDED Requirements

### Requirement: 改帳號的寫入只經帳號寫入入口

改一個既有帳號、或改這個帳號擁有的資料（登入狀態與 refresh token、一次性連結、待驗證的 Email 變更、通知設定、頭像回收候選）時，系統 SHALL 在同一筆交易裡先鎖住這個帳號、在鎖內重讀，確認帳號存在且仍符合這個動作宣告的前提，之後才寫入；前提不成立時 MUST 什麼都不寫，使用者看到的結果維持各路徑原本的錯誤與訊息，回應 MUST NOT 帶入口內部的失敗原因值。新建帳號、自己登出、保留與清除、建立 Seeder 管理員不經入口。

來源：issue #1017 §修改目的、§預期調整；維護者決議 1–6、10（見 clarification Q1–Q6、Q10）；規格 01-05 §每一次操作都用最新的身分判定、§帳號被改動時登入狀態失效、§卡控機制「帳號已停用 → 拒絕任何操作」；規格 06-01 §卡控機制、Q20；backend-agent-rules B4、B12、B16（新）；ADR-003 D3、D7。

#### Scenario: 改帳號的寫入先鎖住帳號並在鎖內重查

- **WHEN** 記錄每一條經入口的路徑（登入、延續登入狀態、改個人資料與頭像、存通知設定、改密碼、送出新 Email、重新寄送與寄不出時的還原、點換 Email 連結、連結與更換 Google 帳號、申請重設與用連結設定密碼、使用者管理的編輯、停用、啟用、刪除與重發、每日頭像回收與孤兒掃描）在 SQLite 與 PostgreSQL 上送出的語句
- **THEN** 每條路徑在交易裡第一個寫到帳號資料表的語句，都是對目標帳號那一列的鎖定；例外只有兩種：降級與停用、啟用在它之前先鎖住所有啟用中的系統管理員，申請重設密碼在它之前可以先寫以 Email 為鍵的申請紀錄

#### Scenario: 入口重查到前提不成立時不寫入

- **WHEN** 分別讓帳號在鎖之前被刪除列、被匿名化、被停用、憑證版本加一、密碼被改、Google 連結被改、Email 被改，再讓宣告了對應前提的動作經過入口
- **THEN** 入口依序回報「不存在」「已刪除」「已停用」「憑證已變」（版本、密碼、Google 連結三種都算）「Email 已變」，交易 rollback，帳號與它擁有的資料都沒有改變

#### Scenario: 已刪除又憑證已變的帳號回報已刪除

- **WHEN** 一個帳號已被匿名化，且憑證版本與讀到的不同，宣告「可登入」加「憑證未變」的動作經過入口
- **THEN** 入口回報「已刪除」，不是「憑證已變」

#### Scenario: 重查失敗時各路徑回原本的錯誤

- **WHEN** 入口在下列路徑重查失敗：密碼登入、改密碼、使用者管理編輯一個已刪除的帳號、使用者管理編輯一個不存在的帳號
- **THEN** 分別回覆 `401 ACCOUNT_INVALID_CREDENTIALS`、`409 ACCOUNT_UPDATE_CONFLICT`、`409 ACCOUNT_USER_DELETED`、`404 NOT_FOUND`，錯誤外層的 `data` 為 `null`；`message` 是該路徑原本訊息目錄裡的句子（例如 `ACCOUNT_USER_DELETED` 照舊是 "Account deleted"），不含帳號識別碼，也不帶入口內部的失敗原因值（`missing`、`deleted`、`inactive`、`credentials_changed`、`email_changed`，也就是不以這些值當作訊息、訊息鍵或額外欄位）

#### Scenario: 登入時帳號的憑證剛被改過

- **WHEN** `POST /api/v1/sessions` 比對密碼通過之後、建立登入狀態之前，另一筆交易改掉這個帳號的密碼並 commit
- **THEN** 回覆 `401`，`code` 為 `"ACCOUNT_INVALID_CREDENTIALS"`，沒有建立登入狀態，回應沒有設定登入 cookie

#### Scenario: 入口交回的帳號在交易結束後不能再用來寫入

- **WHEN** 一個動作經入口取得已鎖的帳號，交易 commit 或 rollback 之後，再以同一個已鎖帳號呼叫寫入
- **THEN** 寫入被拒並以程式錯誤結束，在送出任何語句之前就失敗，資料庫沒有任何改變；以另一個 session 取得的已鎖帳號寫入時結果相同

#### Scenario: 降級與停用先鎖管理員集合再鎖目標

- **WHEN** 系統管理員把另一位系統管理員降級為平台成員，或停用、啟用一個帳號
- **THEN** 交易先鎖住所有啟用中、未刪除的系統管理員，再鎖目標帳號；「至少留一位啟用中的系統管理員」的判定照舊回原本的錯誤

#### Scenario: 每日頭像回收經同步入口鎖住帳號

- **WHEN** 每日頭像回收處理一個到期候選，候選所屬的帳號已被匿名化
- **THEN** 回收照常鎖住那個帳號、處理候選並 commit；候選所屬的帳號列已不存在時，這個候選記為失敗，留到下次

#### Scenario: 不經入口的寫入照常

- **WHEN** 使用者自己登出這一台，或系統管理員新增帳號
- **THEN** 登出不鎖帳號列就結束這一段登入狀態並回覆原本的結果；新增帳號在建立之後才經入口寫入設定密碼連結，回應與現在相同

### Requirement: 已鎖帳號只由入口在前提成立後簽發

寫入帳號資料的唯一憑據是已鎖帳號。系統 SHALL 只在入口鎖到列、重讀、宣告的前提全部成立之後簽發已鎖帳號；帳號列鎖本身只交回帳號資料，不交出已鎖帳號。寫入方法收到入口在這一筆交易簽發的已鎖帳號以外的任何東西時，MUST 在送出任何語句之前以程式錯誤（`500`）結束。簽發憑據 MUST 只能登記一次。帳號 service MUST 自己建入口、不收外來入口，且 MUST NOT 可繼承、入口綁定後不可換；入口與列鎖 MUST NOT 可繼承；列鎖 MUST 只接受確切的資料庫 session 型別。

來源：issue #1017 維護者決議 12（執行時保證，見 issue 決議留言）及其後續（Codex 第三輪審查：同 session 假鎖；第四輪審查：service 的入口接縫；第五輪審查：service 子類別換掉入口）；system-design §service 自己建入口，不收外來的入口；system-design §已鎖帳號只由入口簽發（決議 12）、§測試只能讓真的列鎖暫停，不能換掉它；backend-agent-rules B16；ADR-003 D7。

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
- **THEN** 建立列鎖時就以「session 不可信」的程式錯誤失敗，沒有送出任何語句、沒有簽發任何已鎖帳號
- **AND** 以 API 請求取得的 async session，以及每日工作的 worker session（確切是資料庫 session 型別本身，不是工廠產生的子類別）建立時照常運作，每日頭像回收與孤兒掃描照常完成

#### Scenario: 前提不成立時入口沒有簽發任何已鎖帳號

- **WHEN** 宣告「可登入」的動作經入口時，帳號已停用
- **THEN** 入口只回報「已停用」，呼叫端沒有拿到任何已鎖帳號，這筆交易裡沒有可用來寫入的憑據

### Requirement: 繞過帳號寫入入口時檢查失敗

後端檢查 SHALL 在下列任一情況失敗，且每則違規訊息 MUST 以 `enter the account write gate first: AccountWriteGate.enter (app/modules/account/service/account_gate.py)` 結尾：入口以外匯入或指名帳號列鎖；repository 寫入方法沒收已鎖帳號或沒確認它仍在同一筆交易；上層直接改帳號資料；寫入方法收到的不是入口交回的帳號；入口以外建構已鎖帳號；取用簽發憑據或繞過已鎖帳號的建構與唯讀限制；在 `app/` 傳替換協作者的關鍵字參數，或事後改入口、列鎖。豁免以完整路徑判斷，其餘寫入方法的例外 SHALL 列清單並各帶理由。

來源：issue #1017 §預期調整、§附註；維護者決議 6、11、12（clarification Q6、Q11；issue #1017 決議 12）；backend-agent-rules B12、B16（新）；agent-rules R8；testing-agent-rules T6。

#### Scenario: 入口以外的程式匯入帳號列鎖時檢查失敗

- **WHEN** 樣本樹中分別讓帳號模組的某個 service（入口本身除外）、另一個 repository 檔、帳號 repository 套件的 `__init__` 匯入帳號列鎖，各執行一次後端分層檢查
- **THEN** 三次檢查都以非 0 結束，並指出「Only the account write gate locks account rows」被違反
- **AND** 只有入口匯入帳號列鎖、其他 service 經入口間接到達時，檢查以結束碼 0 結束

#### Scenario: 帳號模組的現況通過入口檢查

- **WHEN** 對本 change 合併時的 `app/modules/account/` 執行入口檢查與後端分層檢查
- **THEN** 入口檢查回報零筆違規，分層檢查以結束碼 0 結束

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

- **WHEN** `app/` 裡的樣本分別寫成：以 `gate=`、`lock=`、`pause=`、`hasher=`（限流 service 以外）或寫入用 repository 的參數名呼叫任何東西（含以別名呼叫）；在帳號 service 的建構呼叫中用 `**` 展開；在 18 個 service 與兩個入口自己類別本體的建構子以外指派 `._gate` 或 `._lock`（含子類別的建構子、同名但不同路徑的類別）；以 `setattr` 或 `object.__setattr__` 帶字面的 `"_gate"`、`"_lock"`；對入口、同步入口、帳號列鎖、同步帳號列鎖的類別指派屬性或 `setattr`
- **THEN** 每個樣本各回報至少一筆違規，規則是「替換協作者與事後改入口」，訊息含 `AccountWriteGate.enter`；真實的 `app/` 零違規；除了下一條的子類別檢查，`tests/` 不在這條規則的範圍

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

## MODIFIED Requirements

### Requirement: 檢查豁免必須帶理由與來源，過期即失敗

契約若以 `ignore_imports` 放行某條 import，設定檔 MUST 把 `ignore_imports` 寫成多行陣列、每條放行各佔一行，且每一條放行 MUST 在緊接其上的註解寫明理由與來源（issue 編號或規則編號）；單行陣列含任一條放行，或任一條缺理由與來源，後端測試 MUST 失敗並指出該條。任何契約 MUST NOT 設定關閉「放行項已不存在」警示的選項，設定時後端測試 MUST 失敗；因此放行項在其所指的 import 不再存在時，分層檢查 MUST 以非 0 結束。目前恰有兩條豁免：「Modules do not import each other」契約一條、「Only the account write gate locks account rows」契約一條，沒有白名單。

來源：issue #563 工作項 4；Epic #560；backend-agent-rules B12（新）；clarification Q6、N6；system-design §Q6；role-settings clarification Q12（#729）；issue #1017（account-write-gate system-design §CI 檢查 的 import 契約）。

#### Scenario: 放行項沒有註解時測試失敗

- **WHEN** 樣本設定檔的某條 `ignore_imports` 緊接其上沒有註解，執行豁免註解測試
- **THEN** 測試失敗，訊息點名該契約與該條放行

#### Scenario: 單行陣列的放行項使測試失敗

- **WHEN** 樣本設定檔的某條契約把 `ignore_imports` 寫成單行陣列且含至少一條放行，執行豁免註解測試
- **THEN** 測試失敗，訊息點名該契約，並說明要改成每條一行的多行陣列

#### Scenario: 註解沒有來源時測試失敗

- **WHEN** 樣本設定檔的某條放行有註解，但註解沒有 issue 編號或規則編號，執行豁免註解測試
- **THEN** 測試失敗，訊息點名該條放行

#### Scenario: 註解同時有理由與來源時通過

- **WHEN** 樣本設定檔的某條放行，其上註解寫了理由並含 `#563` 或 `B12`，執行豁免註解測試
- **THEN** 測試通過

#### Scenario: 契約關閉過期警示時測試失敗

- **WHEN** 樣本設定檔的某條契約設定了關閉「放行項已不存在」警示的選項（不論值為 `warn` 或 `none`），執行豁免註解測試
- **THEN** 測試失敗，訊息點名該契約

#### Scenario: 過期的放行項使分層檢查失敗

- **WHEN** 樣本樹的某條契約放行一條實際不存在的 import，執行後端分層檢查
- **THEN** 檢查以非 0 結束，並指出該放行項沒有對應的 import

#### Scenario: 既有設定沒有任何豁免

- **WHEN** 在本 change 合併時的 `backend/pyproject.toml` 執行豁免註解測試，檢查「Modules do not import each other」與「Only the account write gate locks account rows」以外的每一條契約
- **THEN** 測試通過，這些契約都沒有 `ignore_imports`

#### Scenario: 既有設定只有一條豁免

- **WHEN** 在本 change 合併時的 `backend/pyproject.toml` 執行豁免註解測試
- **THEN** 測試通過；有 `ignore_imports` 的契約恰為兩條，每條各只有一條豁免：「Modules do not import each other」恰為一條 `app.modules.admin.service.operation_log -> app.modules.account.service`，其上註解含 `#729` 與 `D12`；「Only the account write gate locks account rows」恰為一條 `app.modules.account.service.account_gate -> app.modules.account.repository.account_lock`，其上註解含 `#1017`

### Requirement: 契約集合以數量與名稱比對，並由常駐違規樣本證明有效

後端測試 SHALL 以契約數量與契約名稱集合比對 `backend/pyproject.toml` 的 import 契約，而不是寫死的數字；增、刪或改名任一契約而沒有同步更新預期名稱集合時，測試 MUST 失敗。本 change 之後契約集合為十四條，名稱見下方「契約名稱集合」Scenario。除既有四條外的每一條契約 SHALL 有常駐的違規樣本，在暫存的樣本樹證明違規時分層檢查以非 0 結束，使契約被改寬時下一次 CI 就失敗。

來源：issue #563 工作項 5；Epic #560；issue #929；testing-agent-rules T6、T9；backend-agent-rules B1、B4、B12；clarification Q9；`AGENTS.md` Hard Rule 6；email-celery-worker clarification 技術預設「import 契約」；daily-scheduler clarification T5；issue #1017（account-write-gate system-design §CI 檢查）。

#### Scenario: 契約名稱集合

- **WHEN** 讀取 `backend/pyproject.toml` 的 import 契約名稱
- **THEN** 名稱集合恰為既有四條、「Mail only through its entry」「Outbound HTTP only through its entry」「OIDC only through its entry」「Modules do not import each other」「Only the assembly point imports routers」、「Routers do not import the mail entry」「Mail entry does not import modules」、「Scheduler entry does not import modules」、「Only core imports database drivers」，以及「Only the account write gate locks account rows」

#### Scenario: 乾淨的樣本樹通過全部契約

- **WHEN** 乾淨的樣本樹執行後端分層檢查
- **THEN** 檢查以結束碼 0 結束，輸出的契約通過數等於設定檔的契約數，且沒有被破壞的契約

#### Scenario: 刪一條契約同時加一條時測試失敗

- **WHEN** 設定檔刪除一條契約並新增另一條，使契約總數不變，執行契約名稱測試
- **THEN** 測試失敗，訊息點名缺少與多出的契約名稱

#### Scenario: 每條新契約都有會失敗的樣本

- **WHEN** 對最初既有四條以外的十條契約各自在樣本樹加入一個違規 import，執行後端分層檢查
- **THEN** 每一個樣本的檢查都以非 0 結束，並點名對應的契約
