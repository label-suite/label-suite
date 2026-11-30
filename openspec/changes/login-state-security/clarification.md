# Clarification

## 檢查範圍

關卡模式：檢查 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`、`proposal.md` 五份。`specs/`、`design.md`、`tasks.md` 尚未產生，只能對它們檢查的項目標「後續產物」。

需求依據是規格 01-05（`docs/specs/01-account/05-login-state.mdx`）與 01-01（`docs/specs/01-account/01-login.mdx`），兩頁已依本單的裁定以 `spec-writing` 改寫（commit `f2de1a07`、`49d101b3`）。共用基礎建設 #857（每日排程）與 #862（worker 同步資料庫連線）都已合併，本 change 直接使用。

`sa` 的 10 題待決與 `sd` 的技術待決，到這個關卡為止都已有裁定：屬於需求的由維護者在對話中逐題回答（下方 Q1–Q11），屬於技術選擇的由維護者授權照建議採用（下方「依授權採用的技術決議」）。本關卡另向維護者問完 issue 本文 §Redis 規劃的查證 留下的兩題（Q2、Q3）。

## 檢查結論

| 面向             | 結論                                                                                                                                                                                                                                                                       | 問題數  |
| :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------ |
| 規格完整性       | 通過：01-05 本單範圍（S22、S39–S56 與補標的 S03、S04、S05、S10、S29、S30、S32、S33、S35）與 01-01-S46、S52、S53 都在 proposal 的範圍內；S42 的耗時顯示移交 #781（見下表）；規格書的待釐清已清空，已確認決議沿用不重議。spec delta 逐條對應屬後續產物                       | 1（P1） |
| API Contract     | 通過：只改 `createSession`，`429`／`ACCOUNT_LOGIN_LOCKED`／`account.login_locked`，不送 `Retry-After`；五種帳號狀態的回應除 `timestamp`、`traceId` 外完全相同；operationId 不變；四支每日工作沒有 HTTP 介面；前端以錯誤碼對到 `login.error.locked`                         | 0       |
| 邏輯一致性       | 通過：鎖定判斷在查帳號之前，與「正確密碼也擋」「不透露帳號存在」一致；計數鍵 30 天 TTL、第 10 次改 1800 秒，與 Q4、Q5 一致；S22 以程式為準，01-05 已改寫；權限不超出 PRD §權限矩陣（不新增角色或端點）；術語與 glossary 一致                                               | 1（P2） |
| 可行性           | 通過：Redis（ADR-004 D7）、每日排程（#857）、worker 同步 session（#862 的 `worker_session(self.app)`）都已存在；無資料表異動、無 migration；新相依無；未碰 `architecture.mdx` §待決 的兩列                                                                                 | 0       |
| 邊界情況         | 通過：同時送出多筆以 Lua 原子「檢查加計入」防止繞過；Redis 連不上放行並記 `WARNING`（Q1）；Redis 重啟歸零為接受的風險（Q2）；Lite 層清除批次等鎖逾 5 秒則該批失敗、隔天續做；超過 254 字的 Email 照樣計數；前端四種狀態與 loading 防重送沿用既有                           | 0       |
| 跨功能影響       | 通過：`app/modules/account/` 內新增鎖定 service 與清除 tasks，登記在 `TASK_MODULES`／`DAILY_JOBS`；`TokenKeys` 加一把用途金鑰；`repository.py` 改成套件但既有 import 不變；資料表字典只改保留文字與刪 §待決 第 1、4、5 列，ER 不變；CI `backend-postgres` 加 Redis service | 1（P3） |
| 可測試性         | 通過（Scenario 名稱沿用屬後續產物）：鎖定以 Redis integration 測試驗 Lua 腳本，CI 連不上 Redis 時測試失敗不跳過；清除以假時鐘驅動 13 個月邊界；S41 以測試替身注入引用；S44 以單次觸發驗收                                                                                  | 0       |
| 規格範圍         | 通過：不改 `00-prd.mdx`、`design/prototype/`；docs/specs 的改寫已在本關卡前以 `spec-writing` 完成；登入頁只換錯誤橫幅文字，Ready gate 已由維護者核可 artifact                                                                                                              | 0       |
| 任務設定驅動     | 通過：與標記任務類型無關（Hard Rule 5）                                                                                                                                                                                                                                    | 0       |
| 測試集答案不外露 | 通過：不新增標記員可到達的資料；`429` 不帶次數、時間、位址或鍵（Hard Rule 6 不適用）                                                                                                                                                                                       | 0       |

## 決議（Q）

以下都由維護者決定；日期都是 2026-11-30，來源是本 session 的對話與 #726 的檢查點留言。

### Q1. Redis 連不上時登入怎麼處理

- **來源**：issue #726 §Redis 規劃的查證 第 1 項；`system-analysis.md` 待決 #8
- **決議**：放行登入、這次不計數，記一行不含 Email 與位址的 `WARNING`
- **理由**：擋下會讓所有人都登不進來；鎖定是降低風險的機制，不該成為單點故障
- **已回修**：`system-design.md` §鎖定、`api-contract.md`
- **日期**：2026-11-30

### Q2. Redis 重啟或資料被清時失敗計數歸零

- **來源**：issue #726 §Redis 規劃的查證 第 2 項
- **決議**：接受這個風險，寫進文件，不另做持久化
- **理由**：攻擊者無法自行觸發 Redis 重啟，歸零最多讓人多試 10 次
- **已回修**：交給 tasks：`docs/development/architecture.mdx` §非同步任務 與 `backend-modules.mdx` §已知限制 寫明
- **日期**：2026-11-30

### Q3. 失敗計數放哪個 Redis DB

- **來源**：issue #726 §Redis 規劃的查證 第 3 項與「順手修正的文件錯誤」
- **決議**：放 `/2`；同一個 PR 把 `architecture.mdx` 「快取 DB 的淘汰策略是 `allkeys-lru`；共用實例不設 `maxmemory`」改成與 ADR-003 D8 一致：整個實例不淘汰，快取範圍只靠每個 key 的 TTL 管
- **理由**：沒設 `maxmemory` 就不會淘汰，計數不會被清；淘汰策略本來就無法只套用在單一 DB
- **已回修**：交給 tasks（`architecture.mdx`）；`system-design.md` 已用 `/2`
- **日期**：2026-11-30

### Q4. 鎖定的業務規則

- **來源**：`system-analysis.md` 待決 #3 (b)–(e)
- **決議**：擋住的 30 分鐘內正確密碼也擋；成功一次就歸零，30 分鐘後從 0 重算，失敗之間不設時間窗；Google 登入不受影響、不計數；帳號不存在、沒有本地密碼、已停用的失敗一律計數
- **已回修**：規格 01-05 §規格 › 登入與申請的嘗試次數 第 5 條、Q21、S48–S55
- **日期**：2026-11-30

### Q5. 未滿 10 次的計數 30 天沒再失敗就歸零

- **來源**：`system-design.md` 原技術待決 T3
- **決議**：加 30 天上限，作為「不設時間窗」的例外
- **已回修**：規格 01-05 Q23、S56；`system-design.md` Lua 腳本
- **日期**：2026-11-30

### Q6. 鎖定時畫面文案

- **決議**：中文「登入嘗試次數過多，請 30 分鐘後再試」、英文 `Too many sign-in attempts. Try again in 30 minutes.`，帳號有沒有註冊都同一句，沿用既有錯誤橫幅
- **已回修**：規格 01-01 第 15 條、Q17、S46、S52、S53；`ui-design.md`
- **日期**：2026-11-30（artifact 經維護者核可）

### Q7. 01-05-S22 以哪一邊為準

- **決議**：以程式為準（寬限期內兩個分頁都取得新的，第三個才拒）
- **已回修**：規格 01-05 第 1 條、S22、S23、§邊界情況、Q20
- **日期**：2026-11-30

### Q8. Issue 範圍的「裝置管理」

- **決議**：就是 S03 加 Q5「不提供裝置清單」，本單不做裝置清單
- **已回修**：見 P1（`system-analysis.md` 待決 #2 改為已決）
- **日期**：2026-11-30

### Q9. 「最多多留一天」與每日工作「做不完留到隔天」

- **決議**：規格加註「以清除正常跑完為前提」；S44 以單次觸發清掉當天到期的紀錄驗收
- **已回修**：規格 01-05 Q22、S44
- **日期**：2026-11-30

### Q10. 業務流程的缺漏

- **決議**：補 01-05「保留與清除」與 01-01「被擋住」分支，流程圖重新生成
- **已回修**：規格 01-05、01-01 §業務流程與兩個流程圖元件
- **日期**：2026-11-30

### Q11. worker 的同步資料庫連線

- **決議**：依 Size gate「Shared infrastructure first」拆成 #862，排在本單之前
- **已回修**：#862 已合併；`system-design.md` §依賴 已對齊 `worker_session(self.app)`
- **日期**：2026-11-30

### Q12. CI 的 Redis 測試放在哪個 job

- **來源**：實作 task 2.2 時發現的衝突：計畫要在 `backend-postgres` 加 Redis，但主規格 `ci-quality-gates`「後端測試不需要佇列服務」規定 `backend-sqlite`、`backend-postgres` 都不起 Redis，`scripts/tests/ci-workflow.test.mjs`「the backend test jobs start no Redis and no worker」也強制
- **決議**：另開一個 `backend-redis` job，只跑標了 `redis` 的測試、不允許 skipped；兩個既有後端 job 維持不起 Redis，並排除 `redis` 標記的測試。以 spec delta 對 `ci-quality-gates` 新增一條需求，不改原有那條
- **理由**：原規則保護的是「寄信與背景工作不靠佇列服務」，鎖定的原子計數需要真的 Redis 才驗得到，分開放兩者都成立
- **已回修**：交 `planner` 回修 design D6／D7、tasks 2.2 與新增 `specs/ci-quality-gates/spec.md`
- **日期**：2026-11-30

### 依授權採用的技術決議

維護者授權技術選擇照建議採用（2026-11-30），落點都在 `system-design.md`：

- 自然到期的登入狀態，結束時刻取 `min(revoked_at, started_at + 90 天, last_seen_at + 7 天)`（待決 #4）
- 「仍被引用」做成可注入的 `SessionReferenceChecker`，預設沒有引用；S41 以測試替身驗；S42 見下表（待決 #5）
- S03、S04、S05、S10、S29、S30、S32、S33、S35 在本單補 ID 標籤並確認 Then 全部驗到（待決 #6）
- 延續憑證、註冊申請、重設申請也登記成每日工作，共四支（待決 #7 後半）
- 常駐文件由各實作角色在自己的 task 內依實作校正；CI 的 Redis 測試放在獨立的 `backend-redis` job（見 Q12，取代原本「`backend-postgres` 加 Redis」的建議），連不上時失敗不跳過；T5、T6、T7、T9 照建議；T2 由 `api-contract.md` 定案（不送 `Retry-After`）

## 已修正（P）

| 編號 | 位置                                                  | 問題                                                                                                                                                                     | 修正                                                                           |
| :--- | :---------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------- |
| P1   | `system-analysis.md` §待決問題 #2、#3、#4–#7、#9、#10 | 表內狀態仍是「待決」或只寫建議，與本文件的決議不一致                                                                                                                     | 交 `sa` 把每列改成「已決」並指向本文件的 Q 或技術決議                          |
| P2   | `scenario-ledger.json` 的 `01-01-S46`                 | 現有一筆 `status: "moved"`、`issue: 726`，本單實作後它不再是移出                                                                                                         | 交給 tasks：實作 01-01-S46 的 task 刪掉這筆，並為 01-05-S42 新增一筆（見下表） |
| P3   | issue #726 本文 §Redis 規劃的查證 的四個 checkbox     | 已由 Q1–Q3 決定，但未勾                                                                                                                                                  | 主 session 在合併前勾掉；`architecture.mdx` 的修正交給 tasks                   |
| P4   | 本文件 §移出本次的驗收標準（原寫 `#779`）             | 接手 issue 指錯：#779 只負責提交時寫入耗時，「查看耗時」屬規格 04-02 §操作紀錄，由 #781 負責（design-reviewer 指出，主 session 核對 #779、#781 本文與規格 04-02 後修正） | 改為 `#781`；tasks、design 與 ledger 跟著改                                    |

## 移出本次的驗收標準

| 規格頁 | Scenario 名稱                                | 接手 issue |
| :----- | :------------------------------------------- | :--------- |
| 01-05  | 清掉個資後耗時照樣算得出來（`01-05-S42`）    | `#781`     |
| 01-05  | 01-05-S31（管理員用大小寫不同的 Email 邀請） | `#728`     |
| 01-05  | 01-05-S38（帳號被停用而失效）                | `#728`     |
| 01-05  | 01-05-S11                                    | `#728`     |
| 01-05  | 01-05-S18                                    | `#728`     |
| 01-05  | 01-05-S13                                    | `#727`     |
| 01-05  | 01-05-S14                                    | `#727`     |
| 01-05  | 01-05-S15                                    | `#727`     |
| 01-05  | 01-05-S19                                    | `#727`     |
| 01-05  | 01-05-S21                                    | `#727`     |

本單驗到「清掉登入來源資訊後，開始與登出時間仍保留」；「查看用它算出的耗時」要等 04-02 的耗時顯示存在才能驗。耗時寫在規格 04-02 §操作紀錄裡的每一筆事件 › 耗時，那一節屬 #781（04-02（五）查看操作紀錄）；#779 只負責提交時寫入耗時，本文寫明「呈現由 04-02（五）驗」。`scenario-ledger.json` 為 `01-05-S42` 寫一筆 `status: "partial"`、`issue: 781`，note 寫明本單驗了時間欄位保留、耗時顯示由 #781 驗；`ops` 在 #781 本文加入「從 #726 移交的驗收」清單。

S31、S38 從來不在本單範圍（`system-analysis.md` §範圍「不在本單」已列給 #728），但 #728 本文沒有列出它們；為了不讓它們無人負責，照移出處理：`scenario-ledger.json` 各寫一筆 `status: "moved"`、`issue: 728`，`ops` 在 #728 本文加入「從 #726 移交的驗收」清單。（主 session 2026-11-30 依維護者授權照建議處理）

S11、S13、S14、S15、S18、S19、S21 同理：觸發點在 01-04（#727：改密碼、換 Email、連結 Google、改動中途失敗）或 06-01（#728：停用帳號、管理員改 Email），從來不在本單範圍，但兩張單本文都沒有列出；比照 S31、S38 寫 `moved` 並由 `ops` 在 #727、#728 本文加入移交清單（主 session 2026-12-01 依維護者授權照建議處理，驗收者指出）。

## 交給後續產出

- **specs**：新 capability `login-lockout`、`account-retention`；修改 `account-login`（鎖定時的橫幅與 `429`）。每條 requirement 的來源寫規格 01-05／01-01 的章節與 Scenario 名稱；Scenario 名稱沿用規格頁驗收標準的名稱。S22 只補測試標籤、不改 `login-session` 的 Requirement 文字。
- **design**：照 `system-design.md`；寫明 Q2 的接受風險、Q3 的 `/2` 與 TTL、Lite 層等鎖逾時的批次失敗；`SessionReferenceChecker` 的預設行為與 04 接上時的責任。
- **tasks**：
  - `[@backend-developer]` 鎖定 service、Lua 腳本與 Redis integration 測試、`LoginLockedError` 與 `createSession` 的 `429`、四支每日清除工作（用 `worker_session(self.app)`）、`repository/` 套件化、補標 9 條加 S22、`openapi.json` 重新匯出；各自依實作校正 `backend-modules.mdx`、`error-codes.mdx`、資料表字典的保留文字與 §待決 第 1、4、5 列。
  - `[@frontend-developer]` `noticeForSignInError` 對 `ACCOUNT_LOGIN_LOCKED`、`login.error.locked` 中英文案、Orval 產物；依實作校正 `frontend-routes.mdx`。
  - CI：`backend-postgres` job 加 Redis service 與 `TEST_REDIS_URL`。
  - `[@technical-writer]` `docs/development/architecture.mdx` §非同步任務 的 Q2、Q3 修正（`architecture.mdx` 不是常駐文件）。
  - `scenario-ledger.json`：刪 `01-01-S46` 那筆、加 `01-05-S42` 的 `partial`（P2）。
