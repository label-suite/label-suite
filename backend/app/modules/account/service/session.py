"""Login sessions: start, refresh, logout, revoke, and the principal loader (design D2).

Every state change of a session and its refresh tokens is decided here
(system-design §登入狀態與 refresh token 的狀態, backend-agent-rules B1). The limits live
in ``SessionPolicy``. ``SessionService.start`` leaves the commit to the sign-in service
that owns the transaction; ``refresh`` and ``logout`` own theirs and commit.
"""

import uuid
from collections.abc import Callable
from datetime import datetime
from typing import Annotated, Protocol, final, get_args

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import AuthenticationRequiredError, Principal, SystemRole
from app.core.clock import utc_now
from app.core.db import get_db
from app.core.tokens import (
    AccessClaims,
    AccessTokenCodec,
    csrf_value_for,
    hash_token,
    new_opaque_token,
)
from app.modules.account.models import AccountRefreshToken, AccountSession, User
from app.modules.account.repository import (
    AccountSessionRepository,
    LockedAccount,
    RefreshTokenRepository,
    UserRepository,
)
from app.modules.account.schemas import SessionData, SessionUserData
from app.modules.account.service.account_gate import (
    AccountGateRefused,
    AccountRequirement,
    AccountWriteGate,
    AsyncLockPause,
    may_sign_in,
    sealed_service,
)
from app.modules.account.service.avatar import avatar_url
from app.modules.account.service.errors import (
    RefreshConflictError,
    SessionExpiredError,
    SessionInvalidError,
)
from app.modules.account.service.session_values import IssuedSession, SessionPolicy, SourceInfo

__all__ = [
    "AccountPrincipalLoader",
    "GoogleSignInSessions",
    "IssuedSession",
    "SessionPolicy",
    "SessionRevocation",
    "SessionService",
    "SourceInfo",
    "get_session_service",
    "session_data",
]


class SessionRevocation(Protocol):
    """Ends an account's sessions inside the caller's transaction.

    A service that only revokes sessions declares its collaborator with this protocol;
    production always passes ``SessionService``. The methods have no default body, so a
    class that names this protocol as a base must define both itself.
    """

    async def revoke_all(self, account: LockedAccount, now: datetime) -> int:
        """End every active session of the locked account; stage only, never commit."""
        ...

    async def revoke_others(
        self, account: LockedAccount, keep_session_id: uuid.UUID, now: datetime
    ) -> int:
        """End every active session of the locked account but one; stage only, never commit."""
        ...


class GoogleSignInSessions(SessionRevocation, Protocol):
    """Starts a session and ends an account's sessions, for Google sign-in.

    Production always passes ``SessionService``. Like ``SessionRevocation``, the methods
    have no default body.
    """

    async def start(
        self, account: LockedAccount, source: SourceInfo, now: datetime
    ) -> IssuedSession:
        """Begin a new session for the locked account; stage only, never commit."""
        ...


@final
@sealed_service
class SessionService:
    """Starts, refreshes and ends login sessions.

    Args:
        db: The request's session.
        codec: Issues the access JWT.
        csrf_key: ``TokenKeys.csrf``.
        policy: The limits; the defaults are the spec's.
        pause: A test hook the real row lock calls at its fixed points
            (testing-agent-rules T6); never passed in production.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        codec: AccessTokenCodec,
        csrf_key: bytes,
        policy: SessionPolicy | None = None,
        pause: AsyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._gate = AccountWriteGate(db, pause=pause)
        self._sessions = AccountSessionRepository(db)
        self._tokens = RefreshTokenRepository(db)
        self._codec = codec
        self._csrf_key = csrf_key
        self._policy = policy or SessionPolicy()

    async def start(
        self, account: LockedAccount, source: SourceInfo, now: datetime
    ) -> IssuedSession:
        """Begin a new session for the locked account with its first refresh token.

        Side effects:
            Stages one ``account_session`` and one ``account_refresh_token`` row and
            flushes; does not commit (the caller owns the transaction).

        Raises:
            StaleAccountLockError: ``account`` is not held by this session's open
                transaction.
        """
        row = AccountSession(
            id=uuid.uuid4(),
            user_id=account.id,
            started_at=now,
            last_seen_at=now,
            source_info=source.serialise(),
        )
        self._sessions.add(account, row)
        # No ORM relationship orders the inserts, so the session row goes in first.
        await self._db.flush()
        return await self._issue(account.user, row, now, account=account)

    async def refresh(self, raw_refresh: str, now: datetime) -> IssuedSession:
        """Extend the session that ``raw_refresh`` belongs to and rotate the token.

        The order matters: an ended session never gets a grace period, and only an
        active one is checked for reuse (system-design §安全撤銷的登入狀態沒有寬限資格).
        A session that had expired when it was ended answers "expired" every time, so
        two tabs that find the expiry one after the other hear the same.

        Side effects:
            Commits. On success: consumes the token (or counts a grace reissue), adds
            the next token and moves ``last_seen_at``. On expiry: ends the session
            without recording a logout. On reuse outside the grace period: ends every
            session of the account; this is committed before raising, because the
            request session rolls back on an exception.

        Raises:
            SessionInvalidError: Unknown token, session ended before its limit, inactive
                or anonymised account (also when that became true after the lookup; the
                account row is locked and re-read before anything is written), or reuse
                outside the grace period.
            SessionExpiredError: The 90-day or 7-day limit has been reached, or had been
                when the session was ended, or this unused token is past its own expiry
                while a newer one keeps the session going; the last two write nothing.
            RefreshConflictError: A third use within the grace period; nothing changes.
        """
        found = await self._tokens.get_with_session(hash_token(raw_refresh))
        if found is None:
            raise SessionInvalidError
        token, session, user = found
        if not may_sign_in(user):
            raise SessionInvalidError
        if session.revoked_at is not None:
            raise self._ended(session, session.revoked_at)
        account, session = await self._enter_for_refresh(user, session)
        user = account.user
        if self._policy.is_expired(session.started_at, session.last_seen_at, now):
            await self._sessions.revoke(account, session.id, now, logged_out=False)
            await self._db.commit()
            raise SessionExpiredError
        if now >= token.expires_at and await self._tokens.consumed_at(token.id) is None:
            # The newest token ends with the session, so this one has a newer sibling.
            await self._db.rollback()
            raise SessionExpiredError
        if not await self._tokens.consume_if_unused(account, token.id, now):
            await self._second_use(token, account, now)
        await self._sessions.touch(account, session.id, now)
        issued = await self._issue(user, session, now, account=account)
        await self._db.commit()
        return issued

    async def _enter_for_refresh(
        self, user: User, session: AccountSession
    ) -> tuple[LockedAccount, AccountSession]:
        """Enter the gate and re-read the session; roll back and refuse if either ended.

        Raises:
            SessionInvalidError: The account may no longer sign in, or the session is
                gone or was ended before its limit.
            SessionExpiredError: The session had expired when it was ended.
        """
        try:
            account = await self._gate.enter(user.id, AccountRequirement(state="may_sign_in"))
        except AccountGateRefused:
            await self._db.rollback()
            raise SessionInvalidError from None
        current = await self._sessions.get(session.id, fresh=True)
        if current is None:
            await self._db.rollback()
            raise SessionInvalidError
        if current.revoked_at is not None:
            # Decided before the rollback, which expires the row.
            refusal = self._ended(current, current.revoked_at)
            await self._db.rollback()
            raise refusal
        return account, current

    def _ended(
        self, session: AccountSession, revoked_at: datetime
    ) -> SessionExpiredError | SessionInvalidError:
        """Return why a session ended at ``revoked_at`` refuses a refresh."""
        if self._policy.is_expired(session.started_at, session.last_seen_at, revoked_at):
            return SessionExpiredError()
        return SessionInvalidError()

    async def _second_use(
        self, token: AccountRefreshToken, account: LockedAccount, now: datetime
    ) -> None:
        consumed_at = await self._tokens.consumed_at(token.id)
        if consumed_at is not None and self._policy.within_grace(consumed_at, now):
            if await self._tokens.reissue_if_below(
                account, token.id, self._policy.max_grace_reissue
            ):
                return
            raise RefreshConflictError
        await self._sessions.revoke_all_for_user(account, now)
        # Committed here because get_db rolls back when the error propagates.
        await self._db.commit()
        raise SessionInvalidError

    async def logout(self, raw_refresh: str | None, now: datetime) -> None:
        """End the session ``raw_refresh`` belongs to and record the logout.

        Does nothing, and records nothing, when the token is absent or unknown, or its
        session has already ended or expired: only a verifiable logout of an active
        session is a logout (spec 01-05 §登出紀錄只記真正的登出).

        Side effects:
            Commits when a session was ended.
        """
        if not raw_refresh:
            return
        found = await self._tokens.get_with_session(hash_token(raw_refresh))
        if found is None:
            return
        _, session, _ = found
        if session.revoked_at is not None:
            return
        if self._policy.is_expired(session.started_at, session.last_seen_at, now):
            return
        if await self._sessions.log_out(session.id, now):
            await self._db.commit()

    async def end_on_this_device(self, raw_refresh: str, now: datetime) -> None:
        """End the active session ``raw_refresh`` belongs to, without recording a logout.

        Used when a new account created on this device replaces the session it had
        (spec 01-02 Q15): the session ends, but this is not a logout (spec 01-05
        §登出紀錄只記真正的登出). Does nothing when the token is empty or unknown, or its
        session has already ended or expired.

        Side effects:
            Stages ``revoked_at`` on that session; never writes ``logged_out_at`` and
            does not commit (the caller owns the transaction).
        """
        if not raw_refresh:
            return
        found = await self._tokens.get_with_session(hash_token(raw_refresh))
        if found is None:
            return
        _, session, _ = found
        if session.revoked_at is not None:
            return
        if self._policy.is_expired(session.started_at, session.last_seen_at, now):
            return
        await self._sessions.end_without_logout(session.id, now)

    async def current(self, principal: Principal) -> SessionData:
        """Return the four response fields of the caller ``get_current_principal`` found.

        Raises:
            AuthenticationRequiredError: The account vanished, was deactivated or was
                deleted in between; re-read, so no stale name or Email is answered.
        """
        user = await UserRepository(self._db).get_by_id(principal.user_id, fresh=True)
        if user is None or not may_sign_in(user):
            raise AuthenticationRequiredError
        return session_data(user, role=principal.role)

    async def revoke_all(self, account: LockedAccount, now: datetime) -> int:
        """End every active session of the locked account without recording a logout.

        Side effects:
            Stages the update; does not commit.

        Returns:
            How many sessions were ended.
        """
        return await self._sessions.revoke_all_for_user(account, now)

    async def erase_source_info(self, account: LockedAccount) -> int:
        """Clear the sign-in source of every session of the locked, deleted account.

        Side effects:
            Stages the update; the sessions stay, and nothing is committed.

        Returns:
            How many sessions were cleared.
        """
        return await self._sessions.clear_source_info_for_user(account)

    async def revoke_others(
        self, account: LockedAccount, keep_session_id: uuid.UUID, now: datetime
    ) -> int:
        """End every active session of the locked account except ``keep_session_id``.

        Side effects:
            Stages the update; never writes ``logged_out_at`` and does not commit.

        Returns:
            How many sessions were ended.
        """
        return await self._sessions.revoke_all_except(account, keep_session_id, now)

    async def _issue(
        self,
        user: User,
        session: AccountSession,
        now: datetime,
        *,
        account: LockedAccount,
    ) -> IssuedSession:
        raw = new_opaque_token()
        expires_at = self._policy.refresh_expiry(session.started_at, now)
        token = AccountRefreshToken(
            id=uuid.uuid4(),
            session_id=session.id,
            token_hash=hash_token(raw),
            issued_at=now,
            expires_at=expires_at,
        )
        await self._tokens.add(account, token)
        await self._db.flush()
        access = self._codec.issue(
            user_id=user.id,
            session_id=session.id,
            credential_version=user.credential_version,
            role=user.role,
            issued_at=now,
            expires_at=self._policy.access_expiry(session.started_at, now),
        )
        return IssuedSession(
            session_id=session.id,
            access_token=access,
            refresh_token=raw,
            csrf_token=csrf_value_for(self._csrf_key, session.id),
            expires_at=expires_at,
            user=user,
        )


_ROLES: frozenset[str] = frozenset(get_args(SystemRole))


def _system_role(stored: str) -> SystemRole:
    if stored not in _ROLES:
        raise AuthenticationRequiredError
    return "super_admin" if stored == "super_admin" else "user"


def session_data(user: User, *, role: SystemRole | None = None) -> SessionData:
    """Return the response ``data`` for ``user``: the account identity, role and current avatar URL.

    Args:
        user: The account.
        role: The role this request authorised with; read from ``user`` when omitted.

    Raises:
        AuthenticationRequiredError: When the stored role is not a ``SystemRole``.
    """
    return SessionData(
        user=SessionUserData(
            id=str(user.id),
            avatar_url=avatar_url(user.id, user.avatar_url),
            name=user.name,
            email=user.email,
            role=role if role is not None else _system_role(user.role),
        )
    )


def get_session_service(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> SessionService:
    """FastAPI dependency: a ``SessionService`` over the request's session.

    Reads the codec and the CSRF key ``create_app`` put in ``app.state``.
    """
    return SessionService(
        db, codec=request.app.state.access_codec, csrf_key=request.app.state.token_keys.csrf
    )


class AccountPrincipalLoader:
    """Implements ``app.core.auth.PrincipalLoader`` for the account tables.

    One query reads the session and its account; nothing is written (system-design T3,
    T10). Every reason to refuse raises the same ``AuthenticationRequiredError``.

    Args:
        policy: The session limits.
        clock: Returns the current time; replaced in tests.
    """

    def __init__(
        self,
        *,
        policy: SessionPolicy | None = None,
        clock: Callable[[], datetime] | None = None,
    ) -> None:
        self._policy = policy or SessionPolicy()
        self._clock = clock or utc_now

    async def load(self, claims: AccessClaims, db: AsyncSession) -> Principal:
        """Return the caller when the session and the account still allow access.

        Raises:
            AuthenticationRequiredError: Session missing, of another account, ended or
                expired; account inactive or anonymised; credential version changed;
                stored role not a ``SystemRole``.
        """
        found = await AccountSessionRepository(db).get_with_user(claims.session_id)
        if found is None:
            raise AuthenticationRequiredError
        session, user = found
        now = self._clock()
        if (
            session.user_id != claims.user_id
            or session.revoked_at is not None
            or self._policy.is_expired(session.started_at, session.last_seen_at, now)
            or not may_sign_in(user)
            or user.credential_version != claims.credential_version
        ):
            raise AuthenticationRequiredError
        return Principal(user_id=user.id, session_id=session.id, role=_system_role(user.role))
