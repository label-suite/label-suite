"""The architecture check that every write to an account goes through the gate (issue #1017).

``tests.support.account_write_gate_check`` parses the account module with ``ast``. Four
counter-examples, the code before #942 and #868 were fixed, kept as ``.py.txt`` because
CI clones without history, must each fail with the rule and line system-design lists.
Every bypass that review found is a sample here (agent-rules R8), and two calls that
share a name with a database write must not be reported. The real account module has
no violation.
"""

from pathlib import Path

import pytest

from tests.support.account_write_gate_check import (
    EXEMPTIONS,
    SUFFIX,
    Layer,
    check,
    scanned_files,
)

FIXTURES = Path(__file__).parent / "fixtures" / "account_write_gate"

REPOSITORY_HEADER = """\
import uuid

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.account.repository.locked_account import LockedAccount, ensure_held
"""

SERVICE_HEADER = """\
import uuid
from datetime import datetime

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.account.repository import LockedAccount
from app.modules.account.service.session import SessionService
"""


def _check_source(tmp_path: Path, layer: Layer, source: str) -> list[tuple[str, int]]:
    """Write ``source`` as one file of ``layer`` and return (rule, line) of each violation."""
    path = tmp_path / layer / "sample.py"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(source)
    violations = check([path])
    assert all(v.message.endswith(SUFFIX) for v in violations)
    return [(v.rule, v.line) for v in violations]


@pytest.mark.parametrize(
    ("fixture", "expected"),
    [
        ("pre_942_profile.py.txt", {("G2", 229), ("G2", 232)}),
        ("pre_942_sign_in.py.txt", {("G3", 90)}),
        ("pre_868_email_change_submit.py.txt", {("G3", 308)}),
        ("pre_868_email_change_verification.py.txt", {("G3", 138)}),
    ],
)
def test_each_counter_example_fails_at_the_line_that_bypassed_the_gate(
    fixture: str, expected: set[tuple[str, int]]
) -> None:
    violations = check([FIXTURES / fixture], layer="service")

    assert violations
    assert expected <= {(v.rule, v.line) for v in violations}
    assert all("AccountWriteGate.enter" in v.message for v in violations)


def test_each_counter_example_names_its_source_commit() -> None:
    commits = {
        "pre_942_profile.py.txt": "1417ded8^",
        "pre_942_sign_in.py.txt": "b1b5d066^",
        "pre_868_email_change_submit.py.txt": "1826e0c2^",
        "pre_868_email_change_verification.py.txt": "675e1673^",
    }
    for name, commit in commits.items():
        header = (FIXTURES / name).read_text().splitlines()[:2]
        assert any(commit in line for line in header), name


BYPASSES: list[tuple[str, Layer, str, str]] = [
    (
        "alias",
        "service",
        SERVICE_HEADER
        + """
class Sample:
    def __init__(self, sessions: SessionService) -> None:
        self._sessions = sessions

    async def run(self, user_id: uuid.UUID, now: datetime) -> None:
        acct = user_id
        await self._sessions.revoke_all(acct, now)
""",
        "G3",
    ),
    (
        "setattr",
        "service",
        SERVICE_HEADER
        + """
def rename(user: User) -> None:
    setattr(user, "email", "x@example.com")
""",
        "G2",
    ),
    (
        "service-update",
        "service",
        SERVICE_HEADER
        + """
async def deactivate(db: AsyncSession, user_id: uuid.UUID) -> None:
    await db.execute(update(User).where(User.id == user_id).values(is_active=False))
""",
        "G2",
    ),
    (
        "renamed-delete",
        "repository",
        """\
import uuid

from sqlalchemy import delete as remove
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import AccountSession


class SampleRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def clear(self, user_id: uuid.UUID) -> None:
        await self._session.execute(remove(AccountSession).where(AccountSession.user_id == user_id))
""",
        "G1",
    ),
    (
        "missing-parameter",
        "repository",
        REPOSITORY_HEADER
        + """

class SampleRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def rename(self, user_id: uuid.UUID, name: str) -> None:
        await self._session.execute(update(User).where(User.id == user_id).values(name=name))
""",
        "G1",
    ),
    (
        "no-ensure-held",
        "repository",
        REPOSITORY_HEADER
        + """

class SampleRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def rename(self, account: LockedAccount, name: str) -> None:
        await self._session.execute(update(User).where(User.id == account.id).values(name=name))
""",
        "G1",
    ),
    (
        "add-all",
        "repository",
        REPOSITORY_HEADER
        + """

class SampleRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def keep(self, rows: list[User]) -> None:
        self._session.add_all(rows)
""",
        "G1",
    ),
    (
        "module-attribute-update",
        "repository",
        """import uuid

import sqlalchemy as sa
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User


class SampleRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def rename(self, user_id: uuid.UUID) -> None:
        await self._session.execute(sa.update(User).where(User.id == user_id).values(name="x"))
""",
        "G1",
    ),
    (
        "module-level-helper",
        "repository",
        REPOSITORY_HEADER
        + """

def _deactivate(user_id: uuid.UUID) -> object:
    return update(User).where(User.id == user_id).values(is_active=False)


class SampleRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def deactivate(self, user_id: uuid.UUID) -> None:
        await self._session.execute(_deactivate(user_id))
""",
        "G1",
    ),
    (
        "table-update",
        "repository",
        REPOSITORY_HEADER
        + """

class SampleRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def deactivate(self, user_id: uuid.UUID) -> None:
        await self._session.execute(User.__table__.update().where(User.id == user_id))
""",
        "G1",
    ),
    (
        "sql-subpackage-import",
        "repository",
        """import uuid

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import update

from app.modules.account.models import User


class SampleRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def deactivate(self, user_id: uuid.UUID) -> None:
        await self._session.execute(update(User).where(User.id == user_id))
""",
        "G1",
    ),
    (
        "aliased-locked-account",
        "service",
        """from app.modules.account.models import User
from app.modules.account.repository import LockedAccount as Held


def forge(user: User, db: object) -> Held:
    return Held(user.id, user, db, None)
""",
        "G4",
    ),
    (
        "module-attribute-locked-account",
        "service",
        """from app.modules.account.models import User
from app.modules.account.repository import locked_account as la


def forge(user: User, db: object) -> la.LockedAccount:
    return la.LockedAccount(user.id, user, db, None)
""",
        "G4",
    ),
    (
        "nested-self-attribute",
        "service",
        SERVICE_HEADER
        + """
class Sample:
    def __init__(self, user: User) -> None:
        self.user = user

    def rename(self) -> None:
        self.user.name = "x"
""",
        "G2",
    ),
    (
        "local-alias-receiver",
        "service",
        SERVICE_HEADER
        + """
class Sample:
    def __init__(self, sessions: SessionService) -> None:
        self._sessions = sessions

    async def run(self, user_id: uuid.UUID, now: datetime) -> None:
        sessions = self._sessions
        await sessions.revoke_all(user_id, now)
""",
        "G3",
    ),
    (
        "built-locked-account",
        "service",
        SERVICE_HEADER
        + """
def forge(user: User, db: AsyncSession) -> LockedAccount:
    return LockedAccount(user.id, user, db, db.sync_session.get_transaction())
""",
        "G4",
    ),
]


@pytest.mark.parametrize(
    ("layer", "source", "rule"),
    [case[1:] for case in BYPASSES],
    ids=[case[0] for case in BYPASSES],
)
def test_every_bypass_is_reported(tmp_path: Path, layer: Layer, source: str, rule: str) -> None:
    found = _check_source(tmp_path, layer, source)

    assert rule in {r for r, _ in found}, found


def test_every_rule_is_triggered_by_some_bypass() -> None:
    assert {case[3] for case in BYPASSES} == {"G1", "G2", "G3", "G4"}


@pytest.mark.parametrize(
    ("layer", "source"),
    [
        (
            "repository",
            """\
class SampleStore:
    def __init__(self, client: object) -> None:
        self._client = client

    async def forget(self, key: str) -> None:
        await self._client.delete(key)
""",
        ),
        (
            "service",
            """\
from app.core.upload_storage import UploadStorage


class SampleCleaner:
    def __init__(self, storage: UploadStorage) -> None:
        self._storage = storage

    def drop(self, scope: object, key: str) -> None:
        self._storage.delete(scope, key)
""",
        ),
    ],
    ids=["redis-client-delete", "storage-delete"],
)
def test_a_call_that_only_shares_a_write_name_is_not_reported(
    tmp_path: Path, layer: Layer, source: str
) -> None:
    assert _check_source(tmp_path, layer, source) == []


def test_every_exemption_has_a_reason() -> None:
    assert EXEMPTIONS
    assert all(reason.strip() for reason in EXEMPTIONS.values())


def test_the_real_account_module_has_no_violation() -> None:
    files = scanned_files()

    assert files
    assert [str(v) for v in check(files)] == []
