## 驗收結果

通過。獨立審查未發現阻斷問題。以下保留實作階段取得的驗證證據。

| 項目              | 證據                                                                                                                                             |
| :---------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- |
| 共用 API 語言規則 | A8 記載 JSON 成功訊息及標頭固定英文、一般錯誤預設英文、明確語言與萬用字元協商、繁中 `406`、英文逐欄位錯誤與無內容的 `204`。D11 連回 A8。         |
| 代理人與技能      | 六份角色文件及兩份 clarify skill 的八個連結均指向 A8。兩份 skill 新增的 API Contract 檢查項逐字一致。OpenSpec API 契約規則同樣引用 A8。          |
| 文件站            | `pnpm exec notecraftapp build docs --rebuild` 建置 85 頁。檢查 A8 與 D11 的 HTML 錨點，並確認成功訊息、語言權重順序與 `406` 的標頭值有正確呈現。 |
| 專案檢查          | OpenSpec 嚴格驗證及三項任務均完成。`node scripts/check-specs.mjs docs --base HEAD`、專案鎖定的 Prettier 與 `git diff --check` 通過。             |

本次驗收涵蓋指引同步。API 行為由 #910 驗收。

## 人工驗收步驟

1. 使用專案鎖定的 Node 與 pnpm 執行 `pnpm exec notecraftapp build docs --rebuild`。
2. 檢視建置後的 API 規則 A8 與 ADR-003 D11。核對英文成功訊息、一般錯誤語言協商及 `406` 的繁中例外。
3. 核對兩份 `clarify` skill 的 API Contract 檢查項，並確認角色與 OpenSpec 契約規則都引用 A8。
