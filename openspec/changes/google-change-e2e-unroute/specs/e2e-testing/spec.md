## ADDED Requirements

### Requirement: 呼叫 route.fetch() 的攔截器在測試結束前收乾淨

e2e 套件中凡是在路由回呼內呼叫 `route.fetch()` 的 spec 檔，SHALL 在該檔層級的 `test.afterEach` 內以 `page.unrouteAll({ behavior: "wait" })` 解除該頁面的所有攔截器並等進行中的回呼完整結束。收尾 SHALL 發生在即使斷言失敗也會執行的位置（測試鉤子），MUST NOT 只寫在測試本體的結尾；MUST NOT 使用 `ignoreErrors`，也 MUST NOT 以固定時間的等待代替。本條適用於目前 `e2e/` 下所有 spec 檔。

來源：testing-agent-rules T5、T8；issue #972。

#### Scenario: 每個呼叫 route.fetch() 的 spec 都有檔案層級收尾

- **WHEN** 掃描 `e2e/` 下所有 `*.spec.ts`，找出在路由回呼內呼叫 `route.fetch()` 的檔案（目前為 `account/google-change.spec.ts` 與 `account/profile-avatar.spec.ts`）
- **THEN** 每個檔案都有檔案層級的 `test.afterEach`，其內呼叫 `page.unrouteAll({ behavior: "wait" })`，且檔案內沒有 `ignoreErrors`

#### Scenario: 收尾在鉤子內，斷言失敗時仍會執行

- **WHEN** 檢查上述檔案中解除攔截器的位置
- **THEN** 呼叫位於 `test.afterEach` 內，而不是某個測試本體的結尾；因此測試因斷言失敗中止時該鉤子照樣執行，失敗訊息只含該斷言的失敗，不含 `route.fetch: Test ended`

#### Scenario: 測試結束時沒有進行中的攔截回呼

- **WHEN** 在本機對 `account/google-change.spec.ts` 與 `account/profile-avatar.spec.ts` 以 `--repeat-each=20 --retries=0` 執行
- **THEN** 0 個失敗，輸出沒有 `Test ended`
