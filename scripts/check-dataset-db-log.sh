#!/usr/bin/env bash
# check-dataset-db-log.sh - prove that the log of the production tier's own
# PostgreSQL carries no protected dataset content when a write fails (dataset-import
# spec dataset-protected-content "寫入失敗時資料庫紀錄沒有內容" and container-runtime
# "資料庫以精簡的紀錄設定啟動"; system-design §其他會留下痕跡的地方).
#
# Usage:
#   scripts/check-dataset-db-log.sh [docker compose options...]
#
# The options choose the running stack and default to `-f docker-compose.prod.yml`;
# the variables that file requires have to be in the environment or in .env.
#
# Inside the backend container, with the application's own driver and bound
# parameters, it writes two made-up protected rows that PostgreSQL must refuse: one
# breaks a CHECK constraint, one is not valid JSON. `psql -c` would not do: a value
# written into the SQL text is always printed on the log's STATEMENT line, whatever
# the settings. The rows they hang on are in the same transaction, which is rolled
# back, so nothing stays in the database. Then every one of these must hold:
#   - both writes were refused for the expected reason;
#   - the db log shows both new errors, so a silent log cannot pass;
#   - the db log contains neither marker;
#   - log_error_verbosity is terse and log_parameter_max_length is 0.
# Every failure is reported, one line each.
#
# Exit codes: 0 all hold; 1 at least one does not; 2 the check could not be made
# (docker compose failed, or the probe did not run).
#
# The log reaches `docker compose logs` a moment after the write, so the new errors
# are awaited for CHECK_DB_LOG_WAIT_SECONDS (default 10); only the tests set it.
#
# Portability: runs on bash 3.2 (macOS) and bash 5 (CI).
set -u

CHECK_MARKER="CANARY-DB-1"
JSON_MARKER="CANARY-DB-2"
CHECK_ERROR='violates check constraint "ck_dataset_item_private_declared_split_allowed"'
JSON_ERROR='invalid input syntax for type json'
WAIT_SECONDS="${CHECK_DB_LOG_WAIT_SECONDS:-10}"

if [ $# -eq 0 ]; then set -- -f docker-compose.prod.yml; fi
COMPOSE=(docker compose "$@")

FAILED=0
fail() {
  echo "::error::prod: $1"
  FAILED=1
}

cannot_check() {
  echo "the database log could not be checked: $1" >&2
  exit 2
}

db_log() { "${COMPOSE[@]}" logs --no-color db; }

# count <text> <fixed string>: how many lines of the text contain the string.
count() { printf '%s\n' "$1" | grep -cF -- "$2"; }

# Writes the two rows and prints one name=value line per fact. It never prints a
# database message, which would quote the markers.
probe() {
  "${COMPOSE[@]}" exec -T backend python - "$CHECK_MARKER" "$JSON_MARKER" <<'PY'
import asyncio
import json
import sys
from uuid import uuid4

from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.config import DatabaseSettings
from app.core.db import create_engine
from app.modules.account.models import User
from app.modules.dataset.models import Dataset, DatasetImportBatch, DatasetItem, DatasetVersion

INSERT = text(
    "INSERT INTO dataset_item_private (dataset_item_id, declared_split, hidden_answer, created_at)"
    " VALUES (:item, :split, CAST(:answer AS json), :now)"
)


async def add_item(session):
    """Add an unsealed dataset with one public item, and return the item's identifier."""
    now = utc_now()
    user = User(
        id=uuid4(),
        email=f"db-log-{uuid4().hex}@example.test",
        name="Database Log Check",
        hashed_password=None,
        role="user",
        is_active=False,
    )
    session.add(user)
    await session.flush()
    dataset = Dataset(id=uuid4(), created_by_user_id=user.id)
    session.add(dataset)
    await session.flush()
    version = DatasetVersion(
        id=uuid4(),
        dataset_id=dataset.id,
        version_no=1,
        state="draft",
        digest_salt="0" * 64,
        imported_by_user_id=user.id,
    )
    session.add(version)
    await session.flush()
    batch = DatasetImportBatch(
        id=uuid4(),
        dataset_version_id=version.id,
        source_ordinal=1,
        source_name="made-up.json",
        source_byte_size=1,
        source_digest="0" * 64,
        source_digest_salt="0" * 64,
        source_ref="made-up",
        record_path="$",
        preprocessing_version="1",
        item_count=1,
        classification_manifest={},
        content_digests={},
        review_outcome="no_sensitive_content",
        review_basis="Made-up content.",
        reviewed_by_user_id=user.id,
        reviewed_at=now,
        missing_answer_count=0,
        missing_answer_rows=[],
    )
    session.add(batch)
    await session.flush()
    item = DatasetItem(
        id=uuid4(), dataset_import_batch_id=batch.id, source_row_no=1, public_payload={}
    )
    session.add(item)
    await session.flush()
    return item.id


async def refused_with(session, values):
    """Return the SQLSTATE PostgreSQL refuses the row with, or ``accepted``."""
    try:
        async with session.begin_nested():
            await session.execute(INSERT, values)
    except DBAPIError as exc:
        return getattr(exc.orig, "sqlstate", None) or "unknown"
    return "accepted"


async def main(check_marker, json_marker):
    engine = create_engine(DatabaseSettings())
    try:
        async with AsyncSession(engine) as session:
            for name in ("log_error_verbosity", "log_parameter_max_length"):
                value = await session.scalar(text("SELECT current_setting(:name)"), {"name": name})
                print(f"{name}={value}")
            row = {"item": await add_item(session), "now": utc_now()}
            answer = json.dumps({"answer": check_marker})
            print("check=" + await refused_with(session, {**row, "split": check_marker, "answer": answer}))
            # Broken after the marker: PostgreSQL quotes the value only up to the first bad token.
            broken = answer.replace(check_marker, json_marker)[:-1] + ", broken}"
            print("json=" + await refused_with(session, {**row, "split": "test", "answer": broken}))
            await session.rollback()
    finally:
        await engine.dispose()


asyncio.run(main(*sys.argv[1:]))
PY
}

# expect <name> <value> <what is wrong otherwise>
expect() {
  local actual
  actual=$(printf '%s\n' "$FACTS" | tr -d '\r' | sed -n "s/^$1=//p")
  if [ "$actual" != "$2" ]; then fail "$3 (expected $2, got ${actual:-nothing})"; fi
}

BEFORE=$(db_log) || cannot_check "docker compose logs db failed"
FACTS=$(probe) || cannot_check "the probe did not finish in the backend container"

check_before=$(count "$BEFORE" "$CHECK_ERROR")
json_before=$(count "$BEFORE" "$JSON_ERROR")
waited=0
while :; do
  LOG=$(db_log) || cannot_check "docker compose logs db failed"
  check_new=$(($(count "$LOG" "$CHECK_ERROR") - check_before))
  json_new=$(($(count "$LOG" "$JSON_ERROR") - json_before))
  if [ "$check_new" -gt 0 ] && [ "$json_new" -gt 0 ]; then break; fi
  if [ "$waited" -ge "$WAIT_SECONDS" ]; then break; fi
  sleep 1
  waited=$((waited + 1))
done

expect check 23514 "the row that breaks a constraint was not refused as one"
expect json 22P02 "the row that is not valid JSON was not refused as one"
if [ "$check_new" -le 0 ]; then
  fail "the db log has no error line for the broken constraint, so its content proves nothing"
fi
if [ "$json_new" -le 0 ]; then
  fail "the db log has no error line for the invalid JSON, so its content proves nothing"
fi
for marker in "$CHECK_MARKER" "$JSON_MARKER"; do
  lines=$(count "$LOG" "$marker")
  if [ "$lines" -gt 0 ]; then
    fail "the db log contains the protected value $marker on $lines line(s)"
  fi
done
expect log_error_verbosity terse "db must run with log_error_verbosity=terse"
expect log_parameter_max_length 0 "db must run with log_parameter_max_length=0"

if [ "$FAILED" -ne 0 ]; then exit 1; fi
echo "The db log has both write errors and no protected content; both log settings hold."
