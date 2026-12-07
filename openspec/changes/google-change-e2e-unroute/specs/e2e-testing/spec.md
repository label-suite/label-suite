## ADDED Requirements

### Requirement: 呼叫 route.fetch() 的攔截器在測試結束前收乾淨

e2e spec 中凡是在回呼內呼叫 `route.fetch()` 的路由攔截器，其所屬 spec 檔 SHALL 在每個測試結束前解除該頁面的所有攔截器，並等進行中的回呼完整結束；MUST NOT 以忽略回呼錯誤的方式解除，也 MUST NOT 以固定時間的等待代替。

來源：testing-agent-rules T5、T8；issue #972。

#### Scenario: 測試結束時沒有進行中的攔截回呼

- **WHEN** `e2e/account/google-change.spec.ts` 中使用 `linkedProfile` 的測試完成最後一個斷言，頁面仍有一個進行中的 `current-profile` GET 由攔截器回呼處理
- **THEN** 測試結束前該回呼已完整結束，輸出沒有 `route.fetch: Test ended`

#### Scenario: 斷言失敗時仍會收尾

- **WHEN** 上述測試在中途因斷言失敗而中止，且頁面仍有進行中的 `current-profile` GET
- **THEN** 解除攔截器的動作仍會執行並等回呼結束，失敗訊息只含該斷言的失敗，不含 `route.fetch: Test ended`

#### Scenario: 重複執行無失敗

- **WHEN** 在本機對 `account/google-change.spec.ts` 以 `--repeat-each=20 --retries=0` 執行
- **THEN** 0 個失敗，輸出沒有 `Test ended`
