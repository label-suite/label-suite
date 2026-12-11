本次無 UI 變更

本次只把前端路由套件從 React Router v6 換成 v7，沿用 data mode（`createBrowserRouter` 加 `RouterProvider`）。沒有新頁面、新元件、新文案、新 token，也沒有動 `design/`。`docs/diagrams/architecture/frontend-routes.mdx` 沒有寫路由套件的版本（全文無 `v6`、`react-router-dom`，只在元件展示頁一節寫「React Router 的 `Link`」），所以沒有常駐文件異動。

以下是升級後必須與升級前完全一致的使用者可見路由行為，供 `frontend-developer` 自檢與 `acceptance-verifier` 在瀏覽器比對。每條的對照來源是 `frontend-routes.mdx` §路由與 §前端骨架，不是新規則。

## 畫面層回歸清單

| #   | 行為                 | 升級後必須維持                                                                                                                                                                                              | 在哪看                                        |
| :-- | :------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------- |
| R1  | 網址與路由表         | 全部既有路徑原樣可開；其他路徑以取代歷史紀錄的方式導向 `/`，再依登入狀態導向，不顯示找不到；`/dashboard/dashboard` 等落點不變                                                                               | `frontend-routes.mdx` §路由                   |
| R2  | 判定中               | 登入狀態未回之前只畫頁面底色（`PageBackdrop`），不掛外殼與頁面，沒有主標題與帳號資訊                                                                                                                        | 開 `/dashboard/dashboard`，網路節流           |
| R3  | 未登入守門           | 未登入開登入後頁面，取代歷史紀錄導向 `/account/login`，不帶 query；上一頁不回到原頁                                                                                                                         | 無 cookie 開 `/dashboard/dashboard`           |
| R4  | 已登入開公開頁       | 登入、註冊、忘記密碼、重設密碼頁（包在 `PublicOnlyRoute`）已登入時取代歷史紀錄導向落點；驗證連結落地頁與 Google 回調不經守門，已登入也照常處理                                                              | 已登入開 `/account/login`                     |
| R5  | `/` 與系統管理員守門 | `/` 依登入狀態取代導向落點或登入頁；非系統管理員開 `/admin/user-management`、`/admin/role-settings` 取代導向儀表板，不帶擋下說明，頁面不掛載、不送請求                                                      | 以平台成員開 `/admin/*`                       |
| R6  | 上一頁與歷史         | `replace` 的導向不新增歷史；一般站內換頁新增歷史；上一頁與下一頁行為不變                                                                                                                                    | 登入後依序換頁再按上一頁                      |
| R7  | 查詢參數即檢視狀態   | 任務列表、使用者管理的篩選、搜尋、頁碼寫在網址；一般變更 push、清理後的網址 replace；重新整理與貼上網址還原同一檢視                                                                                         | `/task-management/task-list?...`              |
| R8  | 工作頁籤還原         | 頁籤清單、作用中頁籤、各頁籤捲動位置存 `sessionStorage` 鍵 `labelsuite.workspaceTabs`；重新整理後還原；上一頁與下一頁（POP）與站內換頁（PUSH）與取代（REPLACE）的頁籤判定不變；每個 `location.key` 只判一次 | 開多個頁籤後重新整理、按上一頁                |
| R9  | 帶 state 的導向      | 含 `state` 的導向（擋下說明只出現一次、離開前的確認等）內容與時機不變                                                                                                                                       | 被側欄擋下後導回儀表板                        |
| R10 | 瀏覽器分頁標題       | 各頁進入時設定的 `document.title` 不變；換頁後標題隨頁更新，沒有閃回舊標題                                                                                                                                  | 逐頁看分頁標題                                |
| R11 | 焦點與捲動           | 換頁後焦點與捲動位置的行為與升級前相同（本專案沒有 `ScrollRestoration`，頁面自己用 `use-focus-on-mount` 取焦）；不得因 v7 預設 `startTransition` 出現一幀空白、焦點遺失或捲動跳動                           | 側欄換頁、頁籤切換，用鍵盤操作                |
| R12 | 開發頁面             | `/dev/health`、`/dev/gallery`、`/dev/tabs` 與其下夾具頁只在開發模式註冊，正式建置不含；`/dev/tabs` 夾具仍經登入守門、畫在外殼裡；開發頁 lazy 載入前仍為空白，不新增載入畫面                                 | `pnpm build` 後開 `/dev/gallery` 應走其他路徑 |
| R13 | 展示頁與測試包裝     | 元件展示頁的返回連結（`Link`）仍可用；測試經 `renderGallery()` 以 `MemoryRouter` 包住的作法不變                                                                                                             | `/dev/gallery` 的「無權限與找不到」一節       |

## 待決問題

無。系統設計列出的 T1（是否加 `no-restricted-imports` 禁 `react-router-dom`）、T2（`RouterProvider` 匯入來源）、T3（是否升 8）屬匯入與相依選擇，不改變任何畫面，不在這份處理。

## 給維護者的附註（不屬本檔範圍，未修改）

- `openspec/config.yaml` 的 `rules.ui-design` 框架一行寫「路由 React Router v6」，升級後會過時。
- `docs/development/architecture.mdx` 前端列與 `docs/development/adr/005-frontend-architecture.mdx` D1 也寫 v6；`system-analysis.md` 已列入。
