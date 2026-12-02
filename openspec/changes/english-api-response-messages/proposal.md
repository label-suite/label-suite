# Proposal

## Why

開源整合者應能在現有 API 的成功回應讀到一致的英文訊息，並在未指定語言時直接用英文錯誤排查問題。選用繁中介面的使用者仍應收到繁中錯誤。

## What Changes

- 19 個現有 JSON 成功操作與後續沿用共用外層的操作，固定回傳 `message: "Success"` 與 `Content-Language: en`。4 個既有 `204` 成功操作仍回空 body。
- 一般錯誤繼續依 `Accept-Language` 協商，未帶或空白時使用英文，選中 `*` 時從未被拒絕的支援語言優先選英文。協商失敗時的 `406 NOT_ACCEPTABLE` 保持繁中，`422` 的逐欄位說明保持英文。
- 回應標頭標示外層訊息的實際語言。HTTP 狀態、錯誤碼、欄位型別、角色與遮蔽沿用現有契約。
- **BREAKING**：直接判斷中文成功訊息，或在未指定語言時仰賴繁中一般錯誤字面值的 API 整合，需要改用 HTTP 狀態、`success` 與 `code`。
- 以同一份 OpenAPI 輸出更新後端契約與文件站的 JSON 副本，並驗證前端成功與錯誤範例。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `response-localization` 定義固定英文的 JSON 成功訊息、一般錯誤的英文預設，以及與外層訊息一致的 `Content-Language`。
- `api-envelope` 明列 JSON 成功外層的英文訊息，並說明 `204` 一律沒有 body。
- `frontend-api-client` 將成功回應的契約範例改為英文，保留既有成功資料與錯誤轉換行為。

## Impact

- `backend/app/core/` 的共用 envelope、語言協商及 OpenAPI 說明，以及後端回歸測試。
- `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 與受契約範例影響的前端測試。帳號與健康檢查沿用同一規則，前端繼續依介面語言送出請求並顯示錯誤。
- API sub-agent、skills 與 A8 的常駐指引用 [#911](https://github.com/label-suite/label-suite/issues/911) 同步。架構說明與視覺範例由 [#912](https://github.com/label-suite/label-suite/issues/912) 同步。

## 需求依據

| 來源                                                          | 章節                             |
| :------------------------------------------------------------ | :------------------------------- |
| [#910](https://github.com/label-suite/label-suite/issues/910) | 修改目的與驗收條件               |
| 規格 01-01                                                    | 業務流程「切換語言」             |
| 規格 01-04                                                    | 使用角色與業務流程「改個人資料」 |
| ADR-003、API agent rules                                      | D5、D6、D11 與 A6、A8            |
| `api-contract.md`                                             | 端點總覽、共用請求、共用回應     |

待決問題無。
