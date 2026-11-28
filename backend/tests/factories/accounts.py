"""Shared helpers for the account tests: create accounts and read back persisted state.

Accounts are written through the ORM with a real argon2id hash, the same way the
Seeder command writes one; nothing here bypasses a security check of the API.
"""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.passwords import PasswordHasher
from app.core.tokens import hash_token, new_opaque_token
from app.modules.account.models import (
    AccountPasswordToken,
    AccountRefreshToken,
    AccountSession,
    User,
)
from app.modules.account.schemas import PasswordLinkPurpose

PLAIN = "Correct-Horse-7"
"""The password every test account gets unless a test says otherwise."""


async def add_user(
    db: AsyncSession,
    *,
    email: str = "user@example.com",
    name: str = "王小明",
    plain: str | None = PLAIN,
    role: str = "user",
    is_active: bool = True,
    anonymized: bool = False,
    google_subject: str | None = None,
    is_seeder: bool = False,
) -> User:
    """Insert and commit an account; ``plain=None`` leaves it without a local password."""
    user = User(
        id=uuid.uuid4(),
        email=email,
        name=name,
        hashed_password=None if plain is None else await PasswordHasher().hash(plain),
        role=role,
        is_active=is_active,
        anonymized_at=datetime.now(UTC) if anonymized else None,
        google_subject=google_subject,
        is_seeder=is_seeder,
    )
    db.add(user)
    await db.commit()
    return user


async def add_password_link(
    db: AsyncSession,
    user: User,
    *,
    purpose: PasswordLinkPurpose = "reset",
    created_at: datetime | None = None,
    lifetime: timedelta | None = None,
    used: bool = False,
    invalidated: bool = False,
) -> str:
    """Insert and commit a one-time password link of ``user`` and return its raw value.

    The row is written directly, the way #728 will write an invitee's link; only the
    hash is stored. ``lifetime`` defaults to 30 minutes for ``reset`` and 24 hours for
    ``invite``; ``created_at`` defaults to now.
    """
    created = created_at or datetime.now(UTC)
    default = timedelta(minutes=30) if purpose == "reset" else timedelta(hours=24)
    raw = new_opaque_token()
    db.add(
        AccountPasswordToken(
            id=uuid.uuid4(),
            user_id=user.id,
            purpose=purpose,
            token_hash=hash_token(raw),
            expires_at=created + (lifetime or default),
            used_at=created if used else None,
            invalidated_at=created if invalidated else None,
            created_at=created,
        )
    )
    await db.commit()
    return raw


async def sessions_of(db: AsyncSession, user_id: uuid.UUID) -> list[AccountSession]:
    """Return the account's login sessions, freshly read, oldest first."""
    result = await db.execute(
        select(AccountSession)
        .where(AccountSession.user_id == user_id)
        .order_by(AccountSession.started_at)
        .execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def tokens_of(db: AsyncSession, session_id: uuid.UUID) -> list[AccountRefreshToken]:
    """Return the session's refresh tokens, freshly read, oldest first."""
    result = await db.execute(
        select(AccountRefreshToken)
        .where(AccountRefreshToken.session_id == session_id)
        .order_by(AccountRefreshToken.issued_at)
        .execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def reload_user(db: AsyncSession, user_id: uuid.UUID) -> User:
    """Return the account, freshly read."""
    result = await db.execute(
        select(User).where(User.id == user_id).execution_options(populate_existing=True)
    )
    return result.scalar_one()
