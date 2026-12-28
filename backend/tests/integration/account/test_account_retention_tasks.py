"""Integration tests for the five daily purge tasks (login-state-security 3.4, email-change 7.1).

Spec ``account-retention`` "每天清除一次，正常跑完時最多多留一天" and "清除工作登記為每日工作
且不經 API": each task runs through ``Task.apply(..., throw=True)`` on a Celery app built by
``create_celery_app`` over the migrated test database, on both tiers, exactly as the
worker runs it (``CELERY_TASK_ALWAYS_EAGER`` cannot be combined with ``DATABASE_URL``).
The tasks use the default policy and clock; the source of session references is registered the
way ``app.worker`` registers the real one.
"""

import json
import logging
import secrets
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery, create_celery_app, database_of
from app.core.clock import months_before
from app.core.config import WorkerSettings
from app.core.upload_storage import UploadNotFoundError, UploadScope, UploadStorage
from app.modules.account import tasks as account_tasks
from app.modules.account.models import (
    AccountAvatarReclaimCandidate,
    AccountRefreshToken,
    AccountSession,
    User,
)
from app.modules.account.service.avatar import AVATAR_POLICY, AvatarReference, avatar_scope
from tests.conftest import make_test_database_settings
from tests.factories.accounts import add_user
from tests.support.avatars import png
from tests.support.email_change import add_pending

pytestmark = pytest.mark.integration

ADDRESS = "203.0.113.9"
SOURCE = json.dumps({"address": ADDRESS, "userAgent": "Probe/1.0"})
TASKS = (
    account_tasks.PURGE_LOGIN_SESSIONS,
    account_tasks.PURGE_REFRESH_TOKENS,
    account_tasks.PURGE_REGISTRATION_REQUESTS,
    account_tasks.PURGE_PASSWORD_RESET_REQUESTS,
    account_tasks.PURGE_EMAIL_CHANGE_REQUESTS,
    account_tasks.RECLAIM_AVATAR_FILES,
)


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    """The platform's Celery app on the same test database; its pool must end empty."""
    database = make_test_database_settings(tmp_path)
    app = create_celery_app(
        WorkerSettings(
            database_url=database.database_url,
            sqlite_path=database.sqlite_path,
            upload_storage_root=tmp_path / "uploads",
            redis_url="redis://127.0.0.1:1",
            resend_api_key=None,
            mail_from=None,
            resend_api_base_url=None,
            celery_task_always_eager=False,
            log_level="INFO",
        )
    )
    app.conf.session_reference_sources = ("tests.support.retention:NothingReferenced",)
    try:
        yield app
        db = database_of(app)
        assert db is not None
        if db.engine is not None:
            assert db.engine.pool.checkedout() == 0  # type: ignore[attr-defined]
    finally:
        db = database_of(app)
        assert db is not None
        db.dispose()


async def _ended_session(db: AsyncSession, user: User, ended: datetime) -> uuid.UUID:
    row = AccountSession(
        id=uuid.uuid4(),
        user_id=user.id,
        started_at=ended - timedelta(days=1),
        last_seen_at=ended - timedelta(days=1),
        revoked_at=ended,
        source_info=SOURCE,
    )
    db.add(row)
    await db.flush()
    db.add(
        AccountRefreshToken(
            id=uuid.uuid4(),
            session_id=row.id,
            token_hash=secrets.token_hex(32),
            issued_at=row.started_at,
            expires_at=row.started_at + timedelta(days=7),
        )
    )
    await db.commit()
    return row.id


async def _exists(db: AsyncSession, session_id: uuid.UUID) -> bool:
    result = await db.execute(select(AccountSession.id).where(AccountSession.id == session_id))
    return result.scalar_one_or_none() is not None


async def test_a_session_ended_exactly_thirteen_months_ago_goes_in_one_run(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """[01-05-S44] A session ended exactly thirteen months ago goes in one run."""

    user = await add_user(account_db)
    session_id = await _ended_session(account_db, user, months_before(datetime.now(UTC), 13))

    worker.tasks[account_tasks.PURGE_LOGIN_SESSIONS].apply(throw=True)

    assert not await _exists(account_db, session_id)


async def test_the_run_log_holds_counts_only(
    worker: LabelSuiteCelery, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    user = await add_user(account_db)
    ended = months_before(datetime.now(UTC), 14)
    ids = [await _ended_session(account_db, user, ended) for _ in range(2)]
    caplog.set_level(logging.INFO, logger=account_tasks.__name__)

    worker.tasks[account_tasks.PURGE_LOGIN_SESSIONS].apply(throw=True)

    lines = [r.getMessage() for r in caplog.records if r.name == account_tasks.__name__]
    assert lines == ["accountRetention=login_sessions removed=2 scrubbed=0 batches=1 complete=true"]
    for leaked in (*map(str, ids), *(i.hex for i in ids), str(user.id), user.email, ADDRESS):
        assert leaked not in caplog.text
    assert not any([await _exists(account_db, i) for i in ids])


async def test_the_email_change_purge_logs_counts_only(
    worker: LabelSuiteCelery, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """Spec ``account-retention``: the run line names the kind and counts, no Email or ID."""
    user = await add_user(account_db, email="amy@example.com")
    sent = datetime.now(UTC) - timedelta(hours=2)
    raw = await add_pending(account_db, user.id, "amy.new@example.com", sent_at=sent)
    caplog.set_level(logging.INFO, logger=account_tasks.__name__)

    worker.tasks[account_tasks.PURGE_EMAIL_CHANGE_REQUESTS].apply(throw=True)

    lines = [r.getMessage() for r in caplog.records if r.name == account_tasks.__name__]
    assert lines == [
        "accountRetention=email_change_requests removed=1 scrubbed=0 batches=1 complete=true"
    ]
    for leaked in (str(user.id), user.id.hex, user.email, "amy.new@example.com", raw):
        assert leaked not in caplog.text


async def test_avatar_reclaim_task_uses_worker_storage_and_logs_fixed_counts(
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    user = await add_user(account_db, email="avatar-reclaim@example.test")
    user_id = user.id
    storage = UploadStorage(tmp_path / "uploads")
    batch = storage.begin(avatar_scope(user.id))
    saved = batch.stage(BytesIO(png()), "avatar.png", AVATAR_POLICY)
    batch.publish()
    batch.retain()
    reference = AvatarReference.from_upload(saved)
    now = datetime.now(UTC)
    account_db.add(
        AccountAvatarReclaimCandidate(
            user_id=user.id,
            object_key=reference.object_key,
            detached_at=now - timedelta(days=2),
            eligible_at=now - timedelta(days=1),
        )
    )
    await account_db.commit()
    caplog.set_level(logging.INFO, logger=account_tasks.__name__)

    worker.tasks[account_tasks.RECLAIM_AVATAR_FILES].apply(throw=True)

    lines = [r.getMessage() for r in caplog.records if r.name == account_tasks.__name__]
    assert lines == [
        "avatarReclaim processed=1 deleted=1 missing=0 still_referenced=0 "
        "failed=0 batches=1 complete=true scanProcessed=0 scanReferenced=0 scanConfirmed=0 "
        "scanUnknownOwner=0 scanPages=0 scanFailed=0 scanComplete=true"
    ]
    account_db.expire_all()
    assert (
        await account_db.get(AccountAvatarReclaimCandidate, (user_id, reference.object_key)) is None
    )
    with pytest.raises(UploadNotFoundError):
        storage.open(avatar_scope(user_id), reference.object_key)
    for leaked in (str(user_id), user_id.hex, reference.object_key, str(tmp_path), png().hex()):
        assert leaked not in caplog.text


def _publish(storage: UploadStorage, owner: str, content: bytes) -> str:
    batch = storage.begin(UploadScope("profile-avatar", owner))
    saved = batch.stage(BytesIO(content), "avatar.png", AVATAR_POLICY)
    batch.publish()
    batch.retain()
    return saved.object_key


async def test_each_scan_count_lands_in_its_own_field_without_identifiers(
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    user = await add_user(account_db, email="avatar-scan@example.test")
    storage = UploadStorage(tmp_path / "uploads")
    current = _publish(storage, user.id.hex, png(1))
    orphans = [_publish(storage, user.id.hex, png(width)) for width in (2, 3)]
    legacy = _publish(storage, "legacy-owner", png(4))
    user.avatar_url = AvatarReference("png", current).encode()
    user_id = user.id
    await account_db.commit()
    caplog.set_level(logging.INFO, logger=account_tasks.__name__)

    worker.tasks[account_tasks.RECLAIM_AVATAR_FILES].apply(throw=True)

    lines = [r.getMessage() for r in caplog.records if r.name == account_tasks.__name__]
    assert lines == [
        "avatarReclaim processed=0 deleted=0 missing=0 still_referenced=0 "
        "failed=0 batches=0 complete=true scanProcessed=4 scanReferenced=1 scanConfirmed=2 "
        "scanUnknownOwner=1 scanPages=1 scanFailed=0 scanComplete=true"
    ]
    rows = await account_db.execute(select(AccountAvatarReclaimCandidate.object_key))
    assert sorted(rows.scalars()) == sorted(orphans)
    for leaked in (
        str(user_id),
        user_id.hex,
        "legacy-owner",
        current,
        legacy,
        *orphans,
        str(tmp_path),
        png(1).hex(),
    ):
        assert leaked not in caplog.text


@pytest.mark.parametrize("name", TASKS)
def test_each_purge_is_a_registered_task_that_keeps_no_result(
    worker: LabelSuiteCelery, name: str
) -> None:
    task = worker.tasks[name]

    task.apply(throw=True)

    assert task.ignore_result is True
    assert task.max_retries == 0
