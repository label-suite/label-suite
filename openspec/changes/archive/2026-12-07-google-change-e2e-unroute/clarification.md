# Clarification

## 檢查範圍

關卡模式：system-analysis、system-design、ui-design、api-contract、proposal。specs、design、tasks 尚未產生，相關檢查項標「後續產物」。

`sa` 的 6 條待決問題都是技術題，已由主 session 依常設授權決定（2026-12-07，見 system-analysis）。本關卡沒有 Q。

## 檢查結論

| 面向             | 結論                                                                                                           | 問題數 |
| :--------------- | :------------------------------------------------------------------------------------------------------------- | :----- |
| 規格完整性       | 通過：只修 e2e 測試的攔截收尾，不改產品行為；受影響的 01-04 Scenario 測試照常驗證                              | 0      |
| API Contract     | 通過：無 API 變更                                                                                              | 0      |
| 邏輯一致性       | 通過：五份產物對修法（檔案層級 `afterEach` 的 `unrouteAll({ behavior: "wait" })`）一致                         | 0      |
| 可行性           | 通過：`unrouteAll({ behavior: "wait" })` 已是 e2e 既有慣例                                                     | 0      |
| 邊界情況         | 通過：`afterEach` 在斷言失敗時也會執行；不使用 `ignoreErrors`，避免吞掉真正的錯誤                              | 0      |
| 跨功能影響       | 通過：改 `e2e/account/google-change.spec.ts`、`e2e/account/profile-avatar.spec.ts` 與 `e2e/static/` 的靜態檢查 | 0      |
| 可測試性         | 通過：`--repeat-each=20 --retries=0` 本機驗證，再看 CI                                                         | 0      |
| 規格範圍         | 通過：不改 `docs/specs/`、PRD、prototype                                                                       | 0      |
| 任務設定驅動     | 通過：不涉任務類型                                                                                             | 0      |
| 測試集答案不外露 | 通過：只涉測試碼                                                                                               | 0      |

## 決議（Q）

無。

主 session 技術決定（常設授權，2026-12-07）：

- **T1** `e2e-testing` 新增一條要求：呼叫 `route.fetch()` 的攔截器在測試結束前收乾淨。
- **T2** 就地修 `google-change.spec.ts`，不抽共用工具。
- **T3** 用 `page.unrouteAll({ behavior: "wait" })`，不用 `ignoreErrors`。
- **T4** `profile-avatar.spec.ts` 同型攔截器一併修（同一個檔案層級 `afterEach`），並新增靜態檢查 `findUncleanedFetchInterceptors` 擋未收尾的攔截器；規劃審閱後改判，避免新要求一合併就有已知違反的檔案，也不另開 issue。
- **T5** 穩定性驗證：本機 `--repeat-each=20 --retries=0`，再看 CI。
- **T6** 只改 e2e，Ready gate 的畫面比對不適用。

## 已修正（P）

無。

## 移出本次的驗收標準

無。

## 交給後續產出

- specs：MODIFIED 或 ADDED `e2e-testing`，標題逐字對照主規格；Scenario 至少涵蓋「測試結束時沒有進行中的攔截回呼」與「斷言失敗時仍會收尾」。
- tasks：前端 e2e 一組（[@frontend-developer]）；先在修改前以同一指令跑一次作對照（能重現就記錄）；修改後 `--repeat-each=20 --retries=0` 0 失敗、輸出無 `Test ended`；`pnpm --filter e2e test:static` 與 e2e 型別檢查通過；worktree 先 `pnpm install`；e2e 用空閒埠（5173／8000 被主 repo 佔用），不碰 5432／6379；不列本機 `notecraftapp build`。
