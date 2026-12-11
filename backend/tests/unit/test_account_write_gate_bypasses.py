"""Bypasses of the account write gate found in cross-model review (issue #1017).

Split from ``test_account_write_gate.py`` by topic (B11). Each sample is a way to get a
``LockedAccount`` without the gate's re-check, or to write before ``ensure_held`` ran;
the check must report every one (agent-rules R8).
"""

from pathlib import Path

import pytest

from tests.support.account_write_gate_check import SUFFIX, Layer, check

SERVICE = """\
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.repository import UserRepository
from app.modules.account.service.account_gate import AccountRowLock, AccountWriteGate


class Sample:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._users = UserRepository(db)
        self._gate = AccountWriteGate(db)
"""

REPOSITORY = """\
import uuid

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.account.repository.locked_account import LockedAccount, ensure_held


class SampleRepository:
    def __init__(self, session: AsyncSession, other: AsyncSession) -> None:
        self._session = session
        self._other = other
"""

CASES: list[tuple[str, Layer, str, set[str]]] = [
    (
        "row-lock-through-the-gate-module",
        "service",
        SERVICE
        + """
    async def rename(self, user_id: uuid.UUID) -> None:
        account = await AccountRowLock(self._db).acquire(user_id)
        await self._users.set_profile(account, "x", "")
""",
        {"G3", "G5"},
    ),
    (
        "gate-private-lock",
        "service",
        SERVICE.replace("AccountRowLock, ", "")
        + """
    async def rename(self, user_id: uuid.UUID) -> None:
        account = await self._gate._lock.acquire(user_id)
        await self._users.set_profile(account, "x", "")
""",
        {"G3"},
    ),
    (
        "lock-injected-into-the-gate",
        "service",
        SERVICE
        + """
    def with_lock(self) -> AccountWriteGate:
        return AccountWriteGate(self._db, lock=AccountRowLock(self._db))
""",
        {"G5"},
    ),
    (
        "write-before-check",
        "repository",
        REPOSITORY
        + """
    async def rename(self, account: LockedAccount, name: str) -> None:
        await self._session.execute(update(User).where(User.id == account.id).values(name=name))
        ensure_held(account, self._session)
""",
        {"G1"},
    ),
    (
        "check-on-another-session",
        "repository",
        REPOSITORY
        + """
    async def rename(self, account: LockedAccount, name: str) -> None:
        ensure_held(account, self._other)
        await self._session.execute(update(User).where(User.id == account.id).values(name=name))
""",
        {"G1"},
    ),
]


@pytest.mark.parametrize(
    ("layer", "source", "rules"),
    [case[1:] for case in CASES],
    ids=[case[0] for case in CASES],
)
def test_every_review_bypass_is_reported(
    tmp_path: Path, layer: Layer, source: str, rules: set[str]
) -> None:
    path = tmp_path / layer / "sample.py"
    path.parent.mkdir(parents=True)
    path.write_text(source)

    violations = check([path])

    assert rules <= {v.rule for v in violations}, [str(v) for v in violations]
    assert all(v.message.endswith(SUFFIX) for v in violations)


def test_a_check_first_on_the_own_session_passes(tmp_path: Path) -> None:
    path = tmp_path / "repository" / "sample.py"
    path.parent.mkdir(parents=True)
    path.write_text(
        REPOSITORY
        + '''
    async def rename(self, account: LockedAccount, name: str) -> None:
        """Rename the locked account."""
        ensure_held(account, self._session)
        await self._session.execute(update(User).where(User.id == account.id).values(name=name))
'''
    )

    assert [str(v) for v in check([path])] == []
