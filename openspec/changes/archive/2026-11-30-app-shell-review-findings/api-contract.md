# API Contract

本次無 API 變更。

本 change 沒有新增或修改任何端點，請求欄位、回應欄位、錯誤碼、角色放行與欄位遮蔽也都沒有變（見 `system-design.md`）。前端那組改的是 `lib/` 內部的常數、型別與 hook，後端那組只把 `account`、`admin` 兩個 `models.py` 的模組常數改成從 `app.core` 匯入或推導。那些常數只用來組 CHECK 約束的條件文字，不會出現在任何 Pydantic schema 或 router 裡。

## 端點總覽

| Method | Path | operationId | 模組（tag） | 角色 | 異動           |
| :----- | :--- | :---------- | :---------- | :--- | :------------- |
| （無） |      |             |             |      | 無新增、無修改 |

## 常駐文件異動

本次無常駐文件異動

## `openapi.json` 不需重新產生

- `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json` 都不必改，`pnpm api:sync` 跑完也不會有差異，Orval 產物（`frontend/src/api/generated/`）同樣不變。
- 已實測：在 scratchpad 的後端複本套上 `system-design.md` 的常數推導，再用 `python -m app.scripts.export_openapi --output <scratch>` 匯出，結果與目前的 `backend/openapi.json` 用 `cmp` 比對位元組相同。
- 理由：系統角色清單、角色層清單、兩組固定格的鍵只出現在 `models.py` 的 `CheckConstraint`；回應裡的系統角色列舉（`SessionUserDataRole`）來自 schema 的 `SystemRole` 型別，本次沒有動它。

## 測試集答案隔離

標記員能到達的端點本次都沒有異動，也沒有新增任何回傳資料的途徑。後端那組改動不經過任何回應，前端那組只是收斂型別與常數，不碰作答內容或標準答案。
