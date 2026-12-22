"""Integration tests for the task-group revisions' structure (task-layer-authz design D6, D7).

Covers the ``database-migration`` scenarios "升到最新後有三張任務表且沒有資料", "三張任務表的
約束名稱在兩種資料庫相同" and "三張表在兩種資料庫都能升級也能還原", extended to the two tables
and four ``task`` columns of the task-creation revision ``be8c6af4c475`` (task-new-create
design D10) and to the two tables, two ``task`` columns and membership parent key of the
task-member revision ``5fc62f3609c4`` (task-members-settings), and checks that the models
and the migrations do not drift, the nine annotation work tables of revision
``4ae0a68be1b3`` (submission-tables) included, with their partial index predicates, and
the IAA result table of revision ``45b142204bb3`` and the ``task`` column of revision
``8d09a515c4bb`` and those of revisions ``e2c94b7d10a6`` and ``a7c3e5190b42``. The revision
chain and the task-creation round trip are checked in
``tests/integration/test_migrations.py``; the
annotation work tables' constraints in ``test_annotation_work_schema.py``.

PostgreSQL runs share one database: every test starts from base and leaves an empty head.
"""

import re
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import (
    Connection,
    DateTime,
    Uuid,
    column,
    func,
    insert,
    inspect,
    select,
    table,
    text,
)
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.db import Base
from app.modules.account.models import User
from app.modules.task.models import (
    Task,
    TaskConfigVersion,
    TaskCreationRequest,
    TaskGuidelineVersion,
    TaskMemberInvitation,
    TaskMembership,
    TaskReviewerRosterMember,
)
from tests.conftest import run_alembic
from tests.factories.accounts import add_user
from tests.integration.annotation_work_rows import ANNOTATION_WORK_TABLES
from tests.integration.conftest import clear_accounts
from tests.integration.dataset_rows import DATASET_TABLES

pytestmark = pytest.mark.integration

PRIOR_REVISION = "504d4e0682a9"
CEILING_FIX_REVISION = "62c090bfe99d"
FIRST_TASK_TABLES = frozenset({"task", "task_config_version", "task_membership"})
TASK_TABLES = FIRST_TASK_TABLES | {
    "task_guideline_version",
    "task_creation_request",
    "task_reviewer_roster_member",
    "task_member_invitation",
}
TASK_MODELS = (
    Task,
    TaskConfigVersion,
    TaskGuidelineVersion,
    TaskMembership,
    TaskCreationRequest,
    TaskReviewerRosterMember,
    TaskMemberInvitation,
)
PARTIAL_INDEXES = {
    "ix_task_membership_task_user_role_not_removed": "membership_status <> 'removed'",
    "ix_task_run_cycle_task_id_open": "closed_at IS NULL",
    "ix_task_run_task_id_official_publication_key": "run_type = 'official_run'",
    "ix_task_run_task_id_official": "run_type = 'official_run'",
    "ix_annotation_record_run_assignment_not_abandoned": "status <> 'abandoned'",
}
"""Every partial unique index of the task module and its predicate, as the models write it."""
DEFERRED_FK = "fk_task_id_task_config_version"
GUIDELINE_FK = "fk_task_id_task_guideline_version"
CYCLE_FK = "fk_task_current_run_cycle_id_task_run_cycle"
DEFERRED_FKS = (DEFERRED_FK, GUIDELINE_FK, CYCLE_FK)
NOT_REMOVED_INDEX = "ix_task_membership_task_user_role_not_removed"
TASK_COLUMNS = {
    "id",
    "created_by_user_id",
    "current_config_version_id",
    "name",
    "status",
    "archived_at",
    "archived_by_user_id",
    "created_at",
    "updated_at",
    "current_guideline_version_id",
    "sampling_value",
    "isolation_enabled",
    "force_guideline",
    "min_annotators",
    "reset_setting_keys",
    "target_agreement_overrides",
    "current_run_cycle_id",
    "dataset_version_id",
}
CONSTRAINT_NAMES = {
    "task": {
        "pk_task",
        "fk_task_created_by_user_id_users",
        "fk_task_archived_by_user_id_users",
        *DEFERRED_FKS,
        "fk_task_dataset_version_id_dataset_version",
        "ck_task_status_allowed",
        "ck_task_sampling_value_positive",
        "ck_task_min_annotators_minimum",
        "ck_task_name_length",
        "ck_task_archived_pair",
        "ix_task_updated_at_id",
        "uq_task_dataset_version_id",
    },
    "task_config_version": {
        "pk_task_config_version",
        "fk_task_config_version_task_id_task",
        "uq_task_config_version_task_id_version_no",
        "uq_task_config_version_task_id_id",
        "ck_task_config_version_version_no_positive",
    },
    "task_membership": {
        "pk_task_membership",
        "fk_task_membership_task_id_task",
        "fk_task_membership_user_id_users",
        "ck_task_membership_task_role_allowed",
        "ck_task_membership_membership_status_allowed",
        "ix_task_membership_user_status",
        "uq_task_membership_task_id_id",
        NOT_REMOVED_INDEX,
    },
    "task_guideline_version": {
        "pk_task_guideline_version",
        "fk_task_guideline_version_task_id_task",
        "uq_task_guideline_version_task_id_version_no",
        "uq_task_guideline_version_task_id_id",
        "ck_task_guideline_version_version_no_positive",
    },
    "task_creation_request": {
        "pk_task_creation_request",
        "fk_task_creation_request_user_id_users",
        "fk_task_creation_request_task_id_task",
        "uq_task_creation_request_user_id_idempotency_key",
        "uq_task_creation_request_task_id",
        "ck_task_creation_request_expires_after_created",
    },
    "task_reviewer_roster_member": {
        "pk_task_reviewer_roster_member",
        "fk_task_reviewer_roster_member_task_id_task",
        "fk_task_reviewer_roster_member_task_id_task_membership",
    },
    "task_member_invitation": {
        "pk_task_member_invitation",
        "fk_task_member_invitation_task_id_task",
        "fk_task_member_invitation_invited_by_user_id_users",
        "uq_task_member_invitation_task_id_email_task_role",
        "uq_task_member_invitation_token_hash",
        "ck_task_member_invitation_task_role_allowed",
    },
}


@pytest.fixture
async def task_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database at an empty head and leave it at an empty head.

    The rows are deleted before the closing ``downgrade base``: the task-creation revision
    steps down only while ``task`` is empty.
    """
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", "head")
    try:
        yield db_engine
    finally:
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")


def _table_names(connection: Connection) -> set[str]:
    return set(inspect(connection).get_table_names())


def _row_counts(connection: Connection) -> dict[str, int]:
    counts: dict[str, int] = {}
    for model in TASK_MODELS:
        counts[model.__tablename__] = connection.execute(
            select(func.count()).select_from(model)
        ).scalar_one()
    return counts


def _constraint_names(connection: Connection, table: str) -> set[str]:
    inspector = inspect(connection)
    names: set[str | None] = {inspector.get_pk_constraint(table)["name"]}
    names |= {fk["name"] for fk in inspector.get_foreign_keys(table)}
    names |= {uq["name"] for uq in inspector.get_unique_constraints(table)}
    names |= {ck["name"] for ck in inspector.get_check_constraints(table)}
    names |= {ix["name"] for ix in inspector.get_indexes(table)}
    assert None not in names, f"{table} has an unnamed constraint or index"
    return {name for name in names if name is not None}


async def test_head_has_the_empty_task_tables(task_engine: AsyncEngine) -> None:
    """升到最新後有三張任務表且沒有資料, plus the two task-creation tables."""
    async with task_engine.connect() as conn:
        tables = await conn.run_sync(_table_names)
        counts = await conn.run_sync(_row_counts)
        columns = await conn.run_sync(
            lambda sync: {col["name"] for col in inspect(sync).get_columns("task")}
        )

    assert tables >= TASK_TABLES
    assert counts == dict.fromkeys(TASK_TABLES, 0)
    assert columns == TASK_COLUMNS


async def test_the_task_tables_carry_the_same_constraint_names_on_both_tiers(
    task_engine: AsyncEngine,
) -> None:
    """三張任務表的約束名稱在兩種資料庫相同.

    Each tier is compared with one fixed set, so passing on both means the sets are equal.
    """
    async with task_engine.connect() as conn:
        names = {table: await conn.run_sync(_constraint_names, table) for table in CONSTRAINT_NAMES}

    assert names == CONSTRAINT_NAMES


def _drift(connection: Connection) -> list[Any]:
    context = MigrationContext.configure(connection, opts={"compare_type": True})
    return list(compare_metadata(context, Base.metadata))


def _deferred_and_predicate(connection: Connection) -> dict[str, Any]:
    """Read what reflection cannot: the deferral of the ``task`` FKs and the index predicates.

    SQLite reflection does not report ``DEFERRABLE`` (design R1), so SQLite is read from the
    ``CREATE`` statements stored in ``sqlite_master`` and PostgreSQL from ``pg_constraint``
    (``condeferrable``, ``condeferred``) and ``pg_index``. The model side is read from the
    ORM table, so both sides of the comparison come from their own source.
    """
    if connection.dialect.name == "postgresql":
        deferral = {
            name: connection.execute(
                text("SELECT condeferrable, condeferred FROM pg_constraint WHERE conname = :name"),
                {"name": name},
            ).one()
            for name in DEFERRED_FKS
        }
        predicates = {
            name: connection.execute(
                text(
                    "SELECT pg_get_expr(indpred, indrelid) FROM pg_index WHERE indexrelid = "
                    "CAST(:name AS regclass)"
                ),
                {"name": name},
            ).scalar_one()
            for name in PARTIAL_INDEXES
        }
        return {
            **{name: (bool(row[0]), bool(row[1])) for name, row in deferral.items()},
            "predicates": {name: _pg_predicate(expr) for name, expr in predicates.items()},
        }
    task_ddl = connection.execute(
        text("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'task'")
    ).scalar_one()
    stored: dict[str, Any] = {}
    for name in DEFERRED_FKS:
        clause = task_ddl.split(f"CONSTRAINT {name}", 1)[1].split("CONSTRAINT", 1)[0]
        stored[name] = ("DEFERRABLE" in clause, "INITIALLY DEFERRED" in clause)
    stored["predicates"] = {
        name: connection.execute(
            text("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = :name"),
            {"name": name},
        )
        .scalar_one()
        .split(" WHERE ", 1)[1]
        for name in PARTIAL_INDEXES
    }
    return stored


def _pg_predicate(expr: str) -> str:
    """Undo PostgreSQL's rendering: ``((status)::text <> 'x'::text)`` is ``status <> 'x'``."""
    plain = re.sub(r"\((\w+)\)::text|::text", r"\1", expr)
    return plain[1:-1] if plain.startswith("(") and plain.endswith(")") else plain


async def test_the_task_models_and_the_migration_do_not_drift(task_engine: AsyncEngine) -> None:
    """``compare_metadata`` finds no difference; deferral and the predicate are read directly.

    ``compare_metadata`` covers tables, columns, types, nullability, indexes, unique and
    foreign keys. It does not see ``DEFERRABLE INITIALLY DEFERRED`` on SQLite nor the partial
    index predicate, so those are compared against the model separately (design R1).
    """
    async with task_engine.connect() as conn:
        drift = await conn.run_sync(_drift)
        stored = await conn.run_sync(_deferred_and_predicate)

    task_table = Base.metadata.tables["task"]
    fks = {fk.name: fk for fk in task_table.foreign_key_constraints if fk.name in DEFERRED_FKS}
    indexes = {
        str(ix.name): ix
        for table in Base.metadata.tables.values()
        for ix in table.indexes
        if ix.dialect_options["postgresql"]["where"] is not None
        or ix.dialect_options["sqlite"]["where"] is not None
    }
    assert drift == []
    assert set(fks) == set(DEFERRED_FKS)
    for fk in fks.values():
        assert fk.use_alter
        assert (fk.deferrable, fk.initially) == (True, "DEFERRED")
    assert set(indexes) >= set(PARTIAL_INDEXES)
    for name, predicate in PARTIAL_INDEXES.items():
        for dialect in ("postgresql", "sqlite"):
            assert str(indexes[name].dialect_options[dialect]["where"]) == predicate
    assert stored == {
        **dict.fromkeys(DEFERRED_FKS, (True, True)),
        "predicates": PARTIAL_INDEXES,
    }


# Rows at the ceiling-fix revision, written without the models: those now carry the
# task-creation columns, which that revision does not have.
_TASKS = table(
    "task",
    column("id", Uuid),
    column("created_by_user_id", Uuid),
    column("current_config_version_id", Uuid),
    column("name"),
    column("status"),
    column("created_at", DateTime(timezone=True)),
    column("updated_at", DateTime(timezone=True)),
)
_CONFIGS = table(
    "task_config_version",
    column("id", Uuid),
    column("task_id", Uuid),
    column("version_no"),
    column("config_payload", TaskConfigVersion.__table__.c.config_payload.type),
    column("content_digest"),
    column("created_at", DateTime(timezone=True)),
)
_MEMBERS = table(
    "task_membership",
    column("id", Uuid),
    column("task_id", Uuid),
    column("user_id", Uuid),
    column("task_role"),
    column("membership_status"),
    column("created_at", DateTime(timezone=True)),
    column("updated_at", DateTime(timezone=True)),
)


async def test_downgrade_with_rows_drops_only_the_task_tables_and_upgrade_restores_them(
    task_engine: AsyncEngine,
) -> None:
    """三張表在兩種資料庫都能升級也能還原.

    The first three tables are stepped down with rows in them, from the ceiling-fix
    revision: the task-creation revision above it steps down only while ``task`` is empty.
    """
    async with async_sessionmaker(task_engine, expire_on_commit=False)() as db:
        user = await add_user(db, email="task-schema@example.test", plain=None)
    await run_alembic(task_engine, "downgrade", CEILING_FIX_REVISION)
    now = datetime.now(UTC)
    task_id, version_id = uuid.uuid4(), uuid.uuid4()
    async with task_engine.begin() as conn:
        await conn.execute(
            insert(_TASKS),
            [
                {
                    "id": task_id,
                    "created_by_user_id": user.id,
                    "current_config_version_id": version_id,
                    "name": "Made-up task",
                    "status": "draft",
                    "created_at": now,
                    "updated_at": now,
                }
            ],
        )
        await conn.execute(
            insert(_CONFIGS),
            [
                {
                    "id": version_id,
                    "task_id": task_id,
                    "version_no": 1,
                    "config_payload": {"outputs": ["single_label"]},
                    "content_digest": "0" * 64,
                    "created_at": now,
                }
            ],
        )
        await conn.execute(
            insert(_MEMBERS),
            [
                {
                    "id": uuid.uuid4(),
                    "task_id": task_id,
                    "user_id": user.id,
                    "task_role": "reviewer",
                    "membership_status": "active",
                    "created_at": now,
                    "updated_at": now,
                }
            ],
        )
    async with task_engine.connect() as conn:
        before = await conn.run_sync(_table_names)
        counts = {
            name: (await conn.execute(select(func.count()).select_from(table(name)))).scalar_one()
            for name in sorted(FIRST_TASK_TABLES)
        }
    assert counts == dict.fromkeys(FIRST_TASK_TABLES, 1)

    await run_alembic(task_engine, "downgrade", PRIOR_REVISION)
    async with task_engine.connect() as conn:
        downgraded = await conn.run_sync(_table_names)
        kept = (await conn.execute(select(User.id).where(User.id == user.id))).all()

    await run_alembic(task_engine, "upgrade", "head")
    async with task_engine.connect() as conn:
        again = await conn.run_sync(_table_names)
        counts_again = await conn.run_sync(_row_counts)

    assert downgraded == before - FIRST_TASK_TABLES
    assert kept == [(user.id,)]
    later_tables = ANNOTATION_WORK_TABLES | {"task_trial_iaa_result"} | DATASET_TABLES
    assert again == before | TASK_TABLES | later_tables
    assert counts_again == dict.fromkeys(TASK_TABLES, 0)
