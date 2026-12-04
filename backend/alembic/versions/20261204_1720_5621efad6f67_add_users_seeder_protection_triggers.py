"""add users seeder protection triggers

Adds the database layer of the Seeder admin's protection to ``users`` (main spec
``user-management`` "Seeder 管理員不能被停用、降級或移除保護"): a direct write may not
deactivate the Seeder row, give it a role other than ``super_admin``, change
``is_seeder`` on any row through ``UPDATE`` (either way; only the initialisation
command writes it, by ``INSERT``) or delete the Seeder row. Columns, indexes and rows
are untouched; the API layer refuses the same writes first, so the triggers are the
last line.

The triggers are raw DDL, the second exception of backend-agent-rules B5: neither tier
has a portable construct for them. PostgreSQL gets the plpgsql function
``users_protect_seeder_change()`` behind one ``BEFORE UPDATE OR DELETE FOR EACH ROW``
trigger, raising ``restrict_violation``. SQLite gets three ``BEFORE UPDATE`` and
``BEFORE DELETE`` triggers with ``WHEN`` clauses, plus a ``BEFORE INSERT`` trigger that
refuses an insert colliding with the Seeder row: ``INSERT OR REPLACE`` deletes the row
it collides with without firing ``DELETE`` triggers (SQLite's ``recursive_triggers`` is
off), so it would otherwise remove the Seeder row. A plain insert with such a collision
fails on the unique constraints anyway, so the extra trigger only changes the message.
PostgreSQL needs no counterpart: ``INSERT ... ON CONFLICT DO UPDATE`` fires the update
trigger, and ``TRUNCATE users`` cannot run without truncating ``audit_events``, whose
own trigger refuses it. All of them reach SQLAlchemy as ``IntegrityError``.

A later migration that rebuilds ``users`` in SQLite batch mode must recreate the four
SQLite triggers, because the rebuild drops them.

Data loss on downgrade: none; ``downgrade`` drops the triggers (and the function) only.

Revision ID: 5621efad6f67
Revises: bf7c320e6b58
Create Date: 2026-12-04 17:20:43.512954
"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "5621efad6f67"
down_revision: str | Sequence[str] | None = "bf7c320e6b58"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

POSTGRES_UPGRADE = (
    "CREATE FUNCTION users_protect_seeder_change() RETURNS trigger"
    " LANGUAGE plpgsql AS $$"
    " BEGIN"
    " IF TG_OP = 'DELETE' THEN"
    "  IF OLD.is_seeder THEN"
    "   RAISE EXCEPTION 'the Seeder admin cannot be deleted'"
    " USING ERRCODE = 'restrict_violation';"
    "  END IF;"
    "  RETURN OLD;"
    " END IF;"
    " IF NEW.is_seeder IS DISTINCT FROM OLD.is_seeder THEN"
    "  RAISE EXCEPTION 'users.is_seeder is written only on insert'"
    " USING ERRCODE = 'restrict_violation';"
    " END IF;"
    " IF OLD.is_seeder AND (NOT NEW.is_active OR NEW.role <> 'super_admin') THEN"
    "  RAISE EXCEPTION 'the Seeder admin cannot be deactivated or demoted'"
    " USING ERRCODE = 'restrict_violation';"
    " END IF;"
    " RETURN NEW;"
    " END;"
    " $$",
    "CREATE TRIGGER users_protect_seeder"
    " BEFORE UPDATE OR DELETE ON users"
    " FOR EACH ROW EXECUTE FUNCTION users_protect_seeder_change()",
)

POSTGRES_DOWNGRADE = (
    "DROP TRIGGER users_protect_seeder ON users",
    "DROP FUNCTION users_protect_seeder_change()",
)

SQLITE_UPGRADE = (
    "CREATE TRIGGER users_protect_seeder_update BEFORE UPDATE ON users"
    " WHEN OLD.is_seeder AND (NOT NEW.is_active OR NEW.role <> 'super_admin')"
    " BEGIN SELECT RAISE(ABORT, 'the Seeder admin cannot be deactivated or demoted'); END",
    "CREATE TRIGGER users_reject_seeder_flag_change BEFORE UPDATE ON users"
    " WHEN NEW.is_seeder IS NOT OLD.is_seeder"
    " BEGIN SELECT RAISE(ABORT, 'users.is_seeder is written only on insert'); END",
    "CREATE TRIGGER users_protect_seeder_delete BEFORE DELETE ON users"
    " WHEN OLD.is_seeder"
    " BEGIN SELECT RAISE(ABORT, 'the Seeder admin cannot be deleted'); END",
    "CREATE TRIGGER users_protect_seeder_replace BEFORE INSERT ON users"
    " WHEN EXISTS (SELECT 1 FROM users WHERE is_seeder AND (NEW.is_seeder"
    " OR id = NEW.id OR email = NEW.email OR google_subject = NEW.google_subject))"
    " BEGIN SELECT RAISE(ABORT, 'the Seeder admin cannot be replaced'); END",
)

SQLITE_DOWNGRADE = (
    "DROP TRIGGER users_protect_seeder_replace",
    "DROP TRIGGER users_protect_seeder_delete",
    "DROP TRIGGER users_reject_seeder_flag_change",
    "DROP TRIGGER users_protect_seeder_update",
)


def _dialect() -> str:
    """Return ``postgresql`` or ``sqlite``; works online and with ``--sql``."""
    name = op.get_context().dialect.name
    if name not in {"postgresql", "sqlite"}:
        raise NotImplementedError(f"users Seeder triggers are not written for {name}")
    return name


def upgrade() -> None:
    """Apply this revision: the Seeder protection triggers (and function) on ``users``."""
    for statement in POSTGRES_UPGRADE if _dialect() == "postgresql" else SQLITE_UPGRADE:
        op.execute(statement)


def downgrade() -> None:
    """Revert everything ``upgrade`` did: drop the triggers, then the function."""
    for statement in POSTGRES_DOWNGRADE if _dialect() == "postgresql" else SQLITE_DOWNGRADE:
        op.execute(statement)
