# UI Design

## 頁面與路由

| 路由               | 頁面                                             | 對應的規格                                                               | 需要的角色                                                                          |
| :----------------- | :----------------------------------------------- | :----------------------------------------------------------------------- | :---------------------------------------------------------------------------------- |
| `/account/profile` | 個人設定 `ProfilePage`，帳號模組 Logic Flow `P6` | 01-04 的「頁面的內容」、「通知設定」、S03、S50，以及 #886 核可的局部重試 | 已登入的平台成員、系統管理員、Seeder 管理員均可操作自己的設定，無任務成員身分要求。 |

進入沿用側欄「個人設定」、已開啟的工作頁籤及既有返回流程。未登入直接開啟時由守門導向登入頁 `P1`。通知重試及其回應均留在 `P6`，沿用原本的網址和頁籤；離開與返回依照 `docs/specs/01-account/index.mdx` 的 Logic Flow。

01-04 對應 `design/prototype/pages/account/profile.html` 的 `account/profile#state-default`。原型有首次整頁骨架與通知成功畫面。通知讀取 `503` 後的區塊內錯誤、重試骨架及同頁草稿保留，以維護者核可的差異圖 `issue-886-notification-retry.png` 搭配既有規格 `openspec/changes/archive/2026-12-01-profile-settings/ui-design.md` 的「畫面狀態」為依據。差異圖的左右兩欄示範兩個先後狀態，實際頁面維持原有的垂直區塊配置。圖中 `LINE：demo-contact` 是驗收用的輸入示例。參見 [#886 核可紀錄](https://github.com/label-suite/label-suite/issues/886#issuecomment-7332488647)。

## 常駐文件異動

本次無常駐文件異動

## 元件樹

```text
個人設定頁                          設計系統頁級對照 pages/account-profile.md；沿用 frontend/src/pages/account-profile/profile-page.tsx
└─ 個人設定各區塊                    設計系統無獨立規格；沿用 frontend/src/features/account-profile/profile-sections.tsx
   ├─ 個人資料、外觀偏好與密碼設定   依現有頁面配置保留各區塊及其表單
   │  └─ 聯絡方式欄位               input.md；沿用 frontend/src/components/ui/input.tsx
   ├─ 通知設定                      設計系統無獨立規格；沿用 frontend/src/features/account-profile/notification-section.tsx
   │  └─ 區塊卡片                   card.md；沿用 frontend/src/features/account-profile/profile-section-card.tsx 與 frontend/src/components/ui/card.tsx
   │     ├─ 讀取失敗說明            input.md 的欄位錯誤文字樣式；沿用 frontend/src/features/account-profile/field-message.tsx
   │     ├─ 重試按鈕                button.md；沿用 frontend/src/components/ui/button.tsx
   │     ├─ 六列載入佔位            skeleton.md；沿用 frontend/src/components/ui/skeleton.tsx
   │     └─ 既有通知矩陣            toggle-switch.md 的開關；沿用 frontend/src/features/account-profile/notification-matrix.tsx 與 frontend/src/components/ui/switch.tsx
   └─ 連結 Google                   依既有部署能力決定是否顯示
```

元件規格位於 `design/system/components/`，頁級對照位於 `design/system/pages/`。

## 資料來源

| 區塊                               | operationId                                                          | 快取鍵／失效時機                                                                                             |
| :--------------------------------- | :------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| 通知設定                           | `getNotificationPreferences`，`GET /api/v1/notification-preferences` | `getGetNotificationPreferencesQueryKey()`。點「重試」呼叫現有 `useGetNotificationPreferences` 的 `refetch`。 |
| 個人資料、密碼等使用帳號資料的區塊 | `getCurrentProfile`，`GET /api/v1/current-profile`                   | `getGetCurrentProfileQueryKey()`。通知重試期間沿用已讀取的個人資料。                                         |
| 連結 Google 的部署能力             | `getAuthOptions`，`GET /api/v1/auth-options`                         | `getGetAuthOptionsQueryKey()`。通知重試期間沿用已讀取的部署能力。                                            |
| 外觀偏好                           | 本機已有的外觀偏好                                                   | 沿用既有本機狀態。                                                                                           |

請求沿用現有契約，無查詢參數。伺服器資料由 TanStack Query 管理，未送出的值由各表單持有。重試只更新通知查詢，既有表單驗證、送出、防重複提交與儲存成功後的快取行為照舊。資料契約由本 change 的 `api-contract.md` 對齊。

## 畫面狀態

| 狀態                       | 呈現                                                                                                                                                         |
| :------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 首次進頁 `loading`         | 按 01-04-S03 以既有整頁骨架表示首次載入。                                                                                                                    |
| 已可編輯，通知讀取回 `503` | 通知卡片保留標題與說明，卡片內顯示既有錯誤句及「重試」。此時卡片底下只提供重試操作。個人資料、外觀偏好、密碼以及依部署顯示的 Google 區塊仍可依各自狀態操作。 |
| 點「重試」，請求尚未回應   | 只更換通知卡片的內容，以單欄六列佔位呈現載入，保留標題與說明。此時卡片內只顯示骨架，其他區塊持續掛載，已有輸入及表單狀態保留。                               |
| 重試回 `200`               | 原卡片就地顯示六個事件、每個事件兩個通知開關及既有儲存操作，值取自回應。其他區塊的草稿保留。                                                                 |
| 重試再次回 `503`           | 原卡片顯示同一錯誤句及可操作的「重試」，供使用者再次嘗試。其他區塊的草稿保留。                                                                               |
| `empty`                    | 通知偏好依既有契約回傳六筆事件，從未設定時沿用後端回傳的預設值。聯絡方式本來可留空，重試保留使用者已輸入的值。                                               |
| 無權限（`403`）及未登入    | 權限錯誤處理沿用既有守門與錯誤呈現。未登入導向登入頁。                                                                                                       |
| 欄位被遮蔽                 | 個人資料沿用後端回傳的遮蔽 Email 及既有無障礙名稱，通知資料本身無遮蔽欄位。                                                                                  |

### 文案

沿用 `frontend/src/lib/i18n/locales/{zh-TW,en}/profile.json`。

| 鍵                  | 繁體中文                       | 英文                                                    |
| :------------------ | :----------------------------- | :------------------------------------------------------ |
| `notif.title`       | 通知設定                       | Notification settings                                   |
| `notif.desc`        | 為每個事件選擇接收通知的方式   | Choose how you want to be notified for each event       |
| `error.unavailable` | 平台暫時沒有回應，請稍後再試。 | The platform is not responding. Please try again later. |
| `retry`             | 重試                           | Retry                                                   |

### 無障礙

- 通知卡片的 `section` 透過 `aria-labelledby` 對應既有 `h2`。錯誤訊息沿用 `role="alert"`，沿用可見的重試按鈕名稱與焦點樣式。原生按鈕可用 Tab 找到，再用 Enter 或 Space 送出同一個重試操作。
- 重試的骨架容器設 `aria-busy="true"`，六列裝飾佔位由 `aria-hidden="true"` 排除於無障礙樹之外。各狀態就地更新，其他表單持續掛載，畫面更新時維持其他表單的作用中控制項。
- 文字、卡片及按鈕沿用共用元件的主題對比與對應語意 token。通知成功後，沿用事件名稱與通知方式組成的開關標籤。

## 版面與控制項對照

桌面從 768 px 起使用既有卡片內距及通知矩陣排列。手機在 767 px 含以下沿用個人設定單欄，§畫面狀態中的錯誤句可在卡片內自然換行。

| 區塊     | 視窗寬度  | 原型視圖                                     | 畫面狀態                            | 可驗證的預期                                                                                                                                                                                      | 已核可例外                                     |
| :------- | :-------- | :------------------------------------------- | :---------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------- |
| 通知設定 | 桌面 1470 | `account/profile#state-default` 與核可差異圖 | `503` → 重試中 → `200` 或再次 `503` | ① 錯誤句與按鈕在通知卡片內靠左，按鈕位於錯誤句之下。② 按下後，標題和說明仍可見，卡片內容是單欄六列骨架，開關和重試按鈕暫時隱藏。③ `200` 在同一卡片復原六列開關；再次 `503` 復原同一錯誤句與按鈕。 | 503 與局部骨架依核可差異圖及 #886 核可紀錄。   |
| 通知設定 | 手機 390  | `account/profile#state-default` 與核可差異圖 | `503` → 重試中 → `200` 或再次 `503` | ① 錯誤句與按鈕依序置於標題下並留在卡片邊界內。② 重試中卡片保持單欄，六列骨架填滿卡片內容寬度，開關和重試按鈕暫時隱藏。③ `200` 在同一卡片復原六列開關；再次 `503` 復原同一錯誤句與按鈕。           | 503 與局部骨架依核可差異圖及 #886 核可紀錄。   |
| 個人資料 | 桌面 1470 | `account/profile#state-default` 與核可差異圖 | 通知初次 `503`、重試中及回應後      | ① 個人資料卡片位於通知卡片上方，輸入欄維持原本的操作狀態，整頁骨架不出現。② 聯絡方式預先輸入的值在請求期間及兩種回應後皆保留。                                                                    | 重試期間草稿保留依核可差異圖及 #886 核可紀錄。 |
| 個人資料 | 手機 390  | `account/profile#state-default` 與核可差異圖 | 通知初次 `503`、重試中及回應後      | ① 個人資料卡片維持單欄排列，捲到聯絡方式後仍可操作輸入欄，整頁骨架不出現。② 聯絡方式預先輸入的值在請求期間及兩種回應後皆保留。                                                                    | 重試期間草稿保留依核可差異圖及 #886 核可紀錄。 |

## 元件與 design token

| 用途                       | 沿用的語意 token 或變體                                                                             |
| :------------------------- | :-------------------------------------------------------------------------------------------------- |
| 區塊卡片的層級、間距及內距 | 共用 `Card`，`--radius-lg`、`--space-lg`；水平內距為手機 `--space-md`、桌面 `--space-xl`。          |
| 通知標題、說明、錯誤句     | 標題 `--text-h3`，說明 `--text-caption`，錯誤句沿用 `FieldMessage` 的 `--text-label` 與錯誤文字色。 |
| 錯誤句與重試按鈕、骨架列距 | 沿用 `--space-sm`；重試按鈕沿用 `Button` 的 `outline`／`sm` 變體，佔位沿用 `Skeleton`。             |
