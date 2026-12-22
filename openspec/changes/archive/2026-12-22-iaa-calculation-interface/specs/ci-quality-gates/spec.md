# Spec Delta

## MODIFIED Requirements

### Requirement: 容器編排驗證的步驟與失敗條件

容器編排驗證 SHALL 依序：確認容器編排工具的版本不低於專案寫明的最低版本，低於時 MUST 失敗並說明；驗證兩份編排檔的語法；確認缺少允許來源或正式層缺資料庫密碼時編排工具拒絕解析（這兩項沒有被拒絕時 MUST 失敗）；比對兩份編排檔的結構（含 `redis`、`worker` 與 `scheduler` 三個服務，見主規格 `container-runtime` 與 `runtime-config`）；以 Lite 與正式層依序起服務、經公開入口取得健康檢查回應、確認 worker 回應 ping、確認 `scheduler` 寫出啟用紀錄、以觸發指令觸發示範用每日工作並在 60 秒內於 worker 的 log 看到它成功，再比對安全標頭（正式層另做瀏覽器檢查），停止後端後比對 502 或 504 回應的安全標頭。任一服務在 300 秒內沒有變成健康、健康檢查回應的 `data.status`、`data.database` 不是 `ok`、worker 沒有回應 ping、`scheduler` 沒有啟用紀錄，或示範用每日工作沒有在 60 秒內成功時 MUST 失敗。

來源：clarification Q1、Q9；ADR-008 D1、D11；#506 §驗收條件 1；system-design D7、D13；issue #568 §驗收條件 2、3；nginx-security-headers clarification Q4；issue #756 §驗收條件 1；email-celery-worker clarification P1、技術預設「CI `compose`」；Issue #857 §驗收條件 第 2、3 條；daily-scheduler clarification T7；iaa-calculation-interface clarification Q1、P1。

#### Scenario: 缺必要設定卻沒有被拒絕時 CI 失敗

- **WHEN** PR 把 Lite 編排檔的允許來源改成帶預設值，使 `.env` 缺少該設定時編排工具仍能解析
- **THEN** CI 的容器編排驗證失敗，輸出指出「缺少允許來源時應拒絕」的檢查沒有成立

#### Scenario: 服務逾時未健康時 CI 失敗

- **WHEN** PR 讓後端在 300 秒內都無法通過容器健康檢查
- **THEN** CI 的容器編排驗證失敗，輸出指出未健康的服務

#### Scenario: 編排工具版本過舊時 CI 失敗

- **WHEN** 執行容器編排驗證的環境中，編排工具的版本低於專案寫明的最低版本
- **THEN** 容器編排驗證在起任何服務之前失敗，輸出含實際版本與要求的最低版本

#### Scenario: 動到公開入口時 CI 驗證兩層的安全標頭

- **WHEN** PR 只修改 `frontend/nginx.conf`，且它的安全標頭符合主規格 `security-headers`
- **THEN** CI 執行容器編排驗證；Lite 與正式層各比對一次安全標頭、各在停止後端後比對一次 502 或 504 回應，正式層另做一次瀏覽器檢查，全部通過時驗證成功

#### Scenario: 編排檔少了 worker 或 worker 發布埠時 CI 失敗

- **WHEN** PR 刪掉任一份編排檔的 `worker` 服務，或為 `redis`、`worker` 加上 `ports`
- **THEN** CI 的容器編排驗證在起任何服務之前失敗，輸出指出是哪一層、哪一項結構不符

#### Scenario: 容器帶 eager 時 CI 失敗

- **WHEN** PR 讓任一份編排檔的 `backend`、`worker` 或 `scheduler` 帶 `CELERY_TASK_ALWAYS_EAGER`
- **THEN** CI 的容器編排驗證失敗，輸出指出容器不得帶這個設定

#### Scenario: IAA 替身的設定傳錯時 CI 失敗

- **WHEN** PR 讓 Lite 層編排檔的 `backend` 或 `worker` 不帶 `IAA_STAND_IN_ENABLED`、讓它的預設值不是 `false`、讓 Lite 層的其他服務帶它，或讓正式層編排檔的任何服務帶它
- **THEN** CI 的容器編排驗證在起任何服務之前失敗，輸出指出是哪一層不符

#### Scenario: worker 停機寬限不足時 CI 失敗

- **WHEN** PR 把任一份編排檔的 `worker.stop_grace_period` 改成 300 秒以下，或讓 `worker` 的映像與 `backend` 不同
- **THEN** CI 的容器編排驗證失敗，輸出指出不符的那一項

#### Scenario: worker 沒有回應 ping 時 CI 失敗

- **WHEN** 任一層起好後，`docker compose exec worker celery -A app.worker inspect ping` 以非 0 結束
- **THEN** CI 的容器編排驗證失敗

#### Scenario: scheduler 的結構不符時 CI 失敗

- **WHEN** PR 刪掉任一份編排檔的 `scheduler`、讓它的映像與 `backend` 不同、為它加上 `ports` 或 `deploy.replicas`、拿掉它的 `restart: unless-stopped`、讓它帶 `DATABASE_URL`、`RESEND_API_KEY`、`MAIL_FROM` 或 `AUTH_SECRET`、讓其他服務帶 `DAILY_JOBS_UTC_TIME`、讓其他服務的 `command` 含 `beat`、`-B` 或 `--beat`，或改掉它的排程狀態 volume
- **THEN** CI 的容器編排驗證在起任何服務之前失敗，輸出指出是哪一層、哪一項結構不符

#### Scenario: scheduler 沒有啟用紀錄時 CI 失敗

- **WHEN** 任一層起好後，`docker compose logs scheduler` 不含 `scheduler=enabled`
- **THEN** CI 的容器編排驗證失敗

#### Scenario: 示範用每日工作沒有被執行時 CI 失敗

- **WHEN** 任一層起好後執行 `docker compose run --rm --no-deps backend python -m app.scripts.run_daily_jobs --job daily_heartbeat`，指令以非 0 結束，或 60 秒內 `docker compose logs worker` 沒有出現 `dailyJob=daily_heartbeat outcome=succeeded`
- **THEN** CI 的容器編排驗證失敗，輸出指出是哪一層
