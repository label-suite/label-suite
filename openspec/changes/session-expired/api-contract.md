# API Contract

本次無 API 變更。沒有新增、修改或移除端點、欄位、錯誤碼、角色或遮蔽；`backend/openapi.json` 與產生的前端程式都不變。

## 這次依賴的既有回答

前端的判定建立在下面這些現有行為上，寫在這裡讓實作與測試有同一個依據。完整的說明在 [error-codes.mdx](../../../docs/diagrams/architecture/error-codes.mdx)。

| 端點                                                       | 回答                           | 意思                                                      | 前端怎麼用                           |
| :--------------------------------------------------------- | :----------------------------- | :-------------------------------------------------------- | :----------------------------------- |
| 任何需要登入的端點                                         | `401 AUTH_REQUIRED`            | 現在沒有能用的登入狀態，不說原因                          | 先延續；仍不行就重新問登入狀態       |
| `POST /api/v1/session-refreshes`（`createSessionRefresh`） | `401 ACCOUNT_SESSION_EXPIRED`  | 90 天或 7 天到了；同一個回應清掉三個登入 cookie           | 記下原因：「登入已過期」那一句       |
| 同上                                                       | `401 ACCOUNT_SESSION_INVALID`  | 憑證不能再用，包含已被撤銷；同一個回應清掉三個登入 cookie | 記下原因：「驗證失敗」那一句         |
| 同上                                                       | `401 AUTH_REQUIRED`            | 請求沒有帶延續用的憑證                                    | 不記原因                             |
| 同上                                                       | `409 ACCOUNT_REFRESH_CONFLICT` | 別的分頁剛延續過；cookie 不動                             | 不算登入狀態結束，照現有的等候與重送 |
| `GET /api/v1/current-session`（`getCurrentSession`）       | `200`                          | 登入狀態還在，附上是誰                                    | 忘掉原因；原本的失敗照常顯示         |
| 同上                                                       | `401 AUTH_REQUIRED`            | 沒有能用的登入狀態                                        | 有記著的原因就用它選句子             |
| `DELETE /api/v1/current-session`（`deleteCurrentSession`） | `204`                          | 已登出，不論原本有沒有登入                                | 忘掉原因，登入頁沒有句子             |

- `__Host-ls_csrf` 的值在同一段登入狀態延續時不變，重新登入就換一個。前端以它分辨是不是同一段。
- 每一次延續只有第一個得到「過期」或「無效」的回應說得出原因；cookie 清掉之後，同一個瀏覽器只會得到 `AUTH_REQUIRED`。
- 畫面只看 `code`，不顯示這些回應的 `message`。
- 測試集答案隔離：無，沒有回應改變。

## 常駐文件異動

本次無常駐文件異動。
