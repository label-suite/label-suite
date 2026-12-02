## Why

代理人目前以同一套語言協商處理成功與錯誤訊息。共用指引需要與維護者在 #910 確認的 API 契約一致，讓新端點沿用同一套回應規則。

## What Changes

- 在 API 規則 A8 記錄回應語言契約，對照 ADR-003 D11 的前後端分工。
- 讓 API 契約撰寫、實作、審查及驗收角色引用 A8，並在兩份 clarify skill 核對契約與範例。
- 依據為 #911 的工作清單與 #910 的 API 語言裁定。產品行為及其 OpenSpec 規格由 #910 交付。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

無。此 change 更新工作流程文件。

## Impact

影響 `docs/development/` 的 API 規則與 ADR、`.claude/agents/` 的 API 角色、兩份 clarify skill 與 OpenSpec 契約撰寫規則。
