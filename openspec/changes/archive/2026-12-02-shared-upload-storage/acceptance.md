## 驗收

本機技術驗收通過。上傳儲存與部署證據對應實作提交 `279183d5`，整合後的文件驗證與獨立審查對應 `7eb521df`。本單涵蓋十條技術情境，來源規格提供用途、授權與交易邊界。

### Scenario 結果

下表的上傳測試位於 `backend/tests/{unit,integration}/test_upload_storage.py`。下列測試名稱可用 pytest 的 `-k` 重跑。兩份完整資料庫測試的 JUnit 各有 53 個上傳案例通過。

| Scenario                             | 需求依據                                               | 可重現的證據                                                                                                                                                                                                                                                      | 結果 |
| :----------------------------------- | :----------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 伺服器驗證上傳檔案並逐檔拒絕         | 01-04 S12、S13、03-02 S10、S12 與 §標記說明            | `test_each_invalid_file_is_refused_without_losing_a_valid_file`。不合法檔名、格式與大小各得到對應錯誤，成功檔的原始資訊與定稿位元組正確。儲存入口由串流及後端用途政策取得判斷依據                                                                                 | 通過 |
| 大檔依實際位元組上限有界處理         | 03-02 §上傳資料集、S12                                 | `test_large_inputs_are_read_in_bounded_chunks_and_stop_at_the_limit`、`test_content_validator_cannot_request_unbounded_input`。測試上限為 `200 * 1024 * 1024` bytes，每次讀取最多 64 KiB，超限判斷只多讀一個 byte。驗證器以有界唯讀串流檢查實際保存內容           | 通過 |
| 合格同名或同內容檔案各自可識別       | 03-02 §上傳資料集、05-03 §匯入來源檔                   | `test_concurrent_batches_and_identical_names_get_independent_references` 驗證十批與 20 個不同參照，逐筆讀回原內容及原檔名。首個情境的測試另核對回傳的媒體類型及大小                                                                                               | 通過 |
| 檔案只能在同一個授權範圍內讀取       | PRD §權限矩陣、05-03 §匯入前的預覽只屬於匯入前、S3／S5 | `test_each_invalid_file_is_refused_without_losing_a_valid_file`、`test_symbolic_links_are_refused_at_every_lookup_level`、`test_a_direct_link_in_one_scope_cannot_expose_another_batch`。暫放、跨範圍、查無與不安全連結皆回查無，原範圍可取回已保留的內容         | 通過 |
| 範圍和物件參照沒有可替代的路徑拼法   | 05-03 §匯入前的預覽只屬於匯入前、S3                    | `test_scope_accepts_only_unambiguous_path_segments`、`test_scope_and_reference_aliases_never_read_or_write`。大小寫、尾端符號、平台保留名及分隔符等別名被拒絕，正典參照維持可讀                                                                                   | 通過 |
| 標記員可到達的入口不提供共用儲存內容 | Hard Rule 6、05-03 §答案隔離、S5／S6                   | `pnpm api:sync` 後比對三份 API 產物、應用程式組裝及公開入口設定。兩份 Compose 展開後只有 `backend` 掛載私有目錄，原公開埠和入口不變。上傳測試使用合成資料，失敗測試確認錯誤不帶輸入或實體路徑                                                                     | 通過 |
| 業務操作失敗時回復當次寫入的檔案     | 03-02 S206、#758 驗收條件                              | `test_compensation_only_removes_the_rejected_batch_and_can_repeat`。回復並重跑只移除新批的兩筆；先前成功批及新的重試批可正常讀取                                                                                                                                  | 通過 |
| 等待確認業務提交結果時保留本批       | 03-02 S206、#758 驗收條件                              | `test_a_published_batch_remains_while_commit_is_unknown_and_after_success` 證明等待期間檔案仍在，保留後的回復不會刪除它。前一情境驗證確認未提交後才執行的回復路徑                                                                                                 | 通過 |
| 儲存故障能識別並可針對本批重試回復   | #758 驗收條件                                          | `test_failed_source_and_validator_are_reported_without_private_diagnostics`、`test_publish_refuses_changes_and_preserves_the_existing_batch`、`test_rollback_failure_can_be_retried_without_deleting_a_different_batch`。型別化錯誤及故障解除後的安全回復均有斷言 | 通過 |
| 容器重建後保留已提交的檔案           | ADR-008 D1、05-03 §兩種部署方式要有同樣的保護          | 兩份 Compose 使用各自唯一的測試專案。從容器內 API `Settings` 解析 `/app/uploads`，以 UID 10001 寫入後移除原容器。重建用同一專案 volume 取回同一參照的 29 bytes                                                                                                    | 通過 |

### 規格頁驗收標準覆蓋

#758 是共用基礎建設，產品規格驗收由原分工的使用功能交付。這份報告逐項驗收共用儲存契約。UI 與公開 HTTP 介面的既有行為由 PR 的前端、端對端及 Compose 品質閘門確認。

### 判定矩陣

| 授權與操作狀態                         | 預期及驗證結果                                               |
| :------------------------------------- | :----------------------------------------------------------- |
| 已授權資源、受控範圍、檔案合規         | 可逐筆接受，定稿並確認提交後保留，原範圍取得相同內容         |
| 任一檔案驗證不合規                     | 當筆被拒絕，同批已接受的合法檔案仍能定稿                     |
| 未定稿、範圍不同、已不存在或位置不安全 | 回傳同一查無結果，檔案不可讀                                 |
| 交易確定未提交、結果待確認、確定已提交 | 分別回復本批、暫時保留本批、保留本批。重試回復不改動其他批次 |
| Lite 或正式層使用原具名 volume 重建    | 兩層各讀回原位元組，各自 volume 名稱及容器識別吻合實測       |

### Hard Rule 必驗項

| 規則               | 驗證                                                                                                             |
| :----------------- | :--------------------------------------------------------------------------------------------------------------- |
| 5 任務設定驅動     | 測試傳入不同容量／內容檢查政策，驗證收件和儲存依呼叫端政策運作。共用邊界維持單一介面                             |
| 6 測試集答案不外露 | 比對應用程式與公開契約，確認共用儲存只有後端內部呼叫及專用掛載。跨範圍、暫放和失敗診斷測試使用合成資料並驗證隔離 |

### DoD

本機環境為 macOS、Python 3.12.12、pytest 9.2.0、Node 26、pnpm 10.18.3，容器權限在 Linux 後端映像實測。

| 範圍                 | 指令、提交與結果                                                                                                                                                                                                                                                                                                                                                                      |
| :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SQLite 完整輪        | 在 `backend/` 以 `uv run pytest -x -m "not redis"` 設定獨立 `--basetemp` 及 `--junitxml`，針對 `279183d5` 的實作完整重跑。退出 0，2598 passed、7 個 PostgreSQL 專屬 skip、12 個 Redis 測試由選擇器排除。7 個 skip 涵蓋兩個鎖定行為、四個正式層健康案例及一個資料庫註解案例。兩種資料庫的 coverage 輪使用 `uv run pytest -m "not redis" --cov=app --cov-branch`，SQLite 首輪結果見觀察 |
| PostgreSQL 16 完整輪 | 以獨立資料庫的 `TEST_DATABASE_URL` 執行同一指令，`279183d5`，退出 0，2605 passed、0 skip、12 個 Redis 測試由選擇器排除                                                                                                                                                                                                                                                                |
| Redis 7 輪           | 以獨立 Redis 的 DB 2 設 `TEST_REDIS_URL`，執行 `uv run pytest -m redis --cov=app --cov-branch`，`279183d5`，退出 0，12 passed、0 skip、2605 個非 Redis 案例由選擇器排除                                                                                                                                                                                                               |
| 後端靜態檢查         | `uv run ruff check .`、`uv run ruff format --check .`、`uv run mypy --strict app`、`uv run lint-imports`，實作退出 0，12 個 import 契約都符合。大小限制與 API `Settings` 驗證包含在完整測試輪                                                                                                                                                                                         |
| 私有 volume          | `279183d5` 對應後端映像構建及兩層持久性探針退出 0。Lite 容器 `e07faa8b` → `3d29625c` 留用 `label-suite-758-lite-069efd94_label-suite-uploads`。正式層 `afe5c4d4` → `c525f66f` 留用 `label-suite-758-prod-069efd94_label-suite-uploads`。兩層根目錄均為 `0700`、檔案 `0600`                                                                                                            |
| API 契約             | `pnpm api:sync` 在 `279183d5` 退出 0。後端 OpenAPI、NoteCraft API 副本、Orval 產物及應用程式組裝與規劃基準 `1609ba15` 一致                                                                                                                                                                                                                                                            |
| 掃描                 | Semgrep 1.186.0 的 `semgrep --test .semgrep/`、專案規則和測試邊界掃描退出 0。掃描涵蓋新增儲存模組及整合測試                                                                                                                                                                                                                                                                           |
| 文件與規格           | `7eb521df` 的 `pnpm exec notecraftapp build docs --rebuild` 建置 85 頁；`pnpm test:scripts` 837/837；`node scripts/check-specs.mjs docs --base 660fb865`、`node scripts/check-citations.mjs --strict`、格式及 `git diff --check` 均通過。引用檢查 0 錯誤、0 WARN。文件的重建與保留方式吻合兩層證據，roadmap 已記錄核定依賴                                                            |
| OpenSpec 與合併閘門  | `pnpm exec openspec validate shared-upload-storage --strict` 通過，實作 5/5。獨立審查通過 `7eb521df`。最終 Compose 完整啟動、前端、E2E 和其他必要工作以 [PR #909 的 CI](https://github.com/label-suite/label-suite/pull/909/checks) 作為合併證據                                                                                                                                      |

### 人工驗收步驟

1. 依[本機開發的測試步驟](https://github.com/label-suite/label-suite/blob/7eb521df0334f32a3b383de730ad2d38ea16a59f/docs/development/workflow/local-development.mdx#跑測試)準備鎖定的 Python 與測試資料庫。在 `backend/` 執行 `uv run pytest tests/unit/test_upload_storage.py tests/integration/test_upload_storage.py tests/unit/test_config.py tests/unit/test_size_limits.py`。重跑完整驗收時依上表選擇 SQLite、PostgreSQL 與 Redis 三輪。
2. 在專案根目錄執行 `pnpm api:sync`，再以 `git diff --exit-code 1609ba15 -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated/ backend/app/main.py` 核對 API 邊界。依需求重跑 `pnpm check:specs` 和文件站建置，確認本機開發頁的 volume 及路線圖 §排序依據第 7、8 條。
3. 在暫存目錄存下列 `probe.py`。由兩份 Compose 各啟一次獨立測試專案，使用測試專用後端映像和同一 volume 完成一次寫入與一次重建讀取。探針直接走容器內後端程式，操作者使用本機 Docker 即可。

```python
import os
import stat
import sys
from io import BytesIO
from pathlib import Path

from app.core.config import Settings, load_settings
from app.core.upload_storage import UploadPolicy, UploadScope, UploadStorage

root = load_settings(Settings).upload_storage_root
assert root == Path("/app/uploads")
assert root.stat().st_uid == os.geteuid() == 10001
assert stat.S_IMODE(root.stat().st_mode) == 0o700
scope = UploadScope("verification", "synthetic-check")
storage = UploadStorage(root)
payload = b'{"storage":"synthetic-check"}'
if sys.argv[1] == "write":
    assert not list(root.iterdir())
    batch = storage.begin(scope)
    policy = UploadPolicy(
        len(payload),
        {".json": "application/json"},
        lambda stream, kind: kind == "application/json" and stream.read(64) == payload,
    )
    key = batch.stage(BytesIO(payload), "synthetic-check.json", policy).object_key
    batch.publish()
    batch.retain()
else:
    key = sys.argv[2]
with storage.open(scope, key) as handle:
    assert handle.read() == payload
    assert stat.S_IMODE(os.fstat(handle.fileno()).st_mode) == 0o600
print(key)
```

4. 從根目錄建置 `docker build -t "$probe_image" backend`，給 `probe_image` 一個專屬測試標籤。建立暫存 Compose 覆寫檔 `override`，內容為 `services: {backend: {image: "<probe_image 的值>"}}`。將 `probe` 設為上面的 `probe.py` 路徑，在 Bash 中執行下列範例。每一層使用新的專案名稱和臨時測試設定。

```bash
(
  set -euo pipefail
  export CORS_ALLOWED_ORIGINS=http://localhost:8080
  export AUTH_SECRET="$(openssl rand -hex 32)"
  export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
  for tier in lite prod; do
    file=docker-compose.yml
    if [[ "$tier" == prod ]]; then file=docker-compose.prod.yml; fi
    project="label-suite-758-${tier}-$(openssl rand -hex 4)"
    old="${project}-old"
    new="${project}-new"
    compose=(docker compose --env-file /dev/null -p "$project" -f "$file" -f "$override")
    test -z "$(docker ps -aq --filter "label=com.docker.compose.project=$project")"
    test -z "$(docker volume ls -q --filter "label=com.docker.compose.project=$project")"
    test -z "$(docker network ls -q --filter "label=com.docker.compose.project=$project")"
    "${compose[@]}" config --format json | jq -e '
      .services.backend.environment.UPLOAD_STORAGE_ROOT == "/app/uploads" and
      ([.services | to_entries[] | select(any(.value.volumes[]?;
        .source == "label-suite-uploads" or .target == "/app/uploads")) | .key] == ["backend"])
    '
    key=$("${compose[@]}" run --no-deps --no-TTY --interactive=false --name "$old" \
      backend python -c "$(cat "$probe")" write)
    mount='{{range .Mounts}}{{if eq .Destination "/app/uploads"}}{{.Name}}{{end}}{{end}}'
    old_id=$(docker inspect -f '{{.Id}}' "$old")
    volume=$(docker inspect -f "$mount" "$old")
    test "$volume" = "${project}_label-suite-uploads"
    docker rm "$old"
    read_key=$("${compose[@]}" run --no-deps --no-TTY --interactive=false --name "$new" \
      backend python -c "$(cat "$probe")" read "$key")
    test "$old_id" != "$(docker inspect -f '{{.Id}}' "$new")"
    test "$volume" = "$(docker inspect -f "$mount" "$new")"
    test "$key" = "$read_key"
    printf '%s verified %s\n' "$tier" "$volume"
    docker rm "$new"
    "${compose[@]}" down --volumes
  done
)
```

5. 預期兩層各印一行 `verified`，volume 名稱互異。探針驗證內容及私有權限後才回傳參照。完成後移除所建的測試映像標籤，刪除暫存探針與覆寫檔。若手動中途停止，用當次唯一專案名稱和對應編排清理該專案資源。

### 觀察

SQLite 首輪執行 `uv run pytest -m "not redis" --cov=app --cov-branch`，退出 1。唯一失敗是既有 Seeder CLI 子程序的 60 秒逾時，該輪為 2597 passed、1 failed、7 skipped。Seeder 案例單獨重跑通過，之後採用上表的成功重跑指令，使用同一測試選擇器與獨立暫存目錄。53 個上傳案例在兩輪皆通過。
