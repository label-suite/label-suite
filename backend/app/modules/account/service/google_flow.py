"""The Google OIDC flow shared by sign-in, linking and changing the linked account.

The flow state (``state``, ``nonce``, PKCE verifier, expiry, the intent and, for a link
or a change, the account and session it was started for) travels in a signed,
``HttpOnly`` cookie, so the server keeps nothing between the two requests. A cookie read
for another intent is no flow at all; a cookie from before intents existed reads as a
sign-in. A link's ``state`` starts with ``link.`` and a change's with ``change.`` so the
callback page can tell the three apart; the prefix is not a secret, because the whole
``state`` must match the signed cookie.
"""

import hmac
import json
import uuid
from dataclasses import dataclass
from typing import Any, Literal, get_args

from fastapi import Request

from app.core.clock import Clock, utc_now
from app.core.config import Settings
from app.core.cookies import OIDC_FLOW_MAX_AGE
from app.core.email_identity import EmailTooLongError, fold_email, normalize_email
from app.core.tokens import new_opaque_token, sign_payload, verify_payload
from app.modules.account.service.errors import GoogleFlowInvalidError, GoogleUnavailableError
from app.oidc.google import GoogleIdentity, GoogleOidcClient, GoogleOidcError

__all__ = [
    "CHANGE_STATE_PREFIX",
    "LINK_STATE_PREFIX",
    "MAX_RECORDED_EMAIL_LENGTH",
    "GoogleAuthorization",
    "GoogleFlowBinding",
    "GoogleFlowIntent",
    "GoogleFlowResult",
    "GoogleOidcFlow",
    "ReadFlow",
    "display_email",
    "get_google_oidc_flow",
    "recorded_email",
]

GoogleFlowIntent = Literal["login", "link", "change"]
"""What a flow is for: signing in, linking the signed-in caller's account, or changing
the Google account it is linked to."""

_INTENTS: frozenset[str] = frozenset(get_args(GoogleFlowIntent))

LINK_STATE_PREFIX = "link."
"""The start of a link's ``state``; ``new_opaque_token`` never contains a ``.``."""

CHANGE_STATE_PREFIX = "change."
"""The start of a change's ``state``; ``new_opaque_token`` never contains a ``.``."""

MAX_RECORDED_EMAIL_LENGTH = 1024
"""The longest Email kept for the audit record and the notice (the audit field's limit)."""

_STATE_PREFIXES: dict[str, str] = {
    "login": "",
    "link": LINK_STATE_PREFIX,
    "change": CHANGE_STATE_PREFIX,
}


@dataclass(frozen=True)
class GoogleAuthorization:
    """The start of a Google flow.

    Attributes:
        url: Google's authorisation URL for the browser.
        flow_cookie: The signed flow state for ``__Host-ls_oidc``.
    """

    url: str
    flow_cookie: str


@dataclass(frozen=True)
class GoogleFlowBinding:
    """The account and session a link or change flow was started for.

    Attributes:
        user_id: The caller's account.
        session_id: The caller's login session.
    """

    user_id: uuid.UUID
    session_id: uuid.UUID


@dataclass(frozen=True)
class ReadFlow:
    """A flow cookie that verified for the expected intent.

    Attributes:
        state: The ``state`` it was issued with.
        nonce: The ``nonce`` the ID token must carry.
        verifier: The PKCE verifier.
        binding: The account and session of a link or change flow; ``None`` for a
            sign-in.
    """

    state: str
    nonce: str
    verifier: str
    binding: GoogleFlowBinding | None


@dataclass(frozen=True)
class GoogleFlowResult:
    """What a completed flow established.

    Attributes:
        identity: The verified Google identity.
        binding: The account and session of a link or change flow; ``None`` for a
            sign-in.
        display_email: Google's Email, normalised; ``None`` when longer than 254
            characters once normalised. Only this is stored in ``users.google_email``.
        recorded_email: Google's Email as the audit record and the change notice keep
            it; never empty unless Google reported an empty Email (``recorded_email``).
    """

    identity: GoogleIdentity
    binding: GoogleFlowBinding | None
    display_email: str | None
    recorded_email: str


def display_email(reported: str) -> str | None:
    """Return Google's Email as stored for display, or ``None`` when it cannot be stored."""
    try:
        normalised = normalize_email(reported)
    except EmailTooLongError:
        return None
    return normalised or None


def recorded_email(reported: str) -> str:
    """Return Google's Email as the audit record and the change notice keep it.

    The display value when there is one; otherwise the folded value (``fold_email``),
    or ``reported`` itself when folding leaves nothing; cut to 1024 characters.
    """
    shown = display_email(reported)
    if shown is not None:
        return shown
    folded = fold_email(reported) or reported
    return folded[:MAX_RECORDED_EMAIL_LENGTH]


class GoogleOidcFlow:
    """Issues, reads and completes the Google flow for sign-in, linking and changing.

    Args:
        settings: The running app's settings.
        flow_key: ``TokenKeys.oidc_flow``.
        clock: Returns the current UTC time for the flow's expiry; tests pass a fixed
            one. The expiry is compared in whole seconds.
    """

    def __init__(self, settings: Settings, flow_key: bytes, *, clock: Clock = utc_now) -> None:
        self._settings = settings
        self._flow_key = flow_key
        self._clock = clock

    @property
    def enabled(self) -> bool:
        """Whether this deployment has all three Google settings."""
        settings = self._settings
        return (
            settings.google_client_id is not None
            and settings.google_client_secret is not None
            and settings.google_redirect_uri is not None
        )

    def _client(self) -> GoogleOidcClient:
        settings = self._settings
        if (
            settings.google_client_id is None
            or settings.google_client_secret is None
            or settings.google_redirect_uri is None
        ):
            raise GoogleUnavailableError
        return GoogleOidcClient(
            client_id=settings.google_client_id,
            client_secret=settings.google_client_secret.get_secret_value(),
            redirect_uri=settings.google_redirect_uri,
        )

    async def begin(
        self, intent: GoogleFlowIntent, binding: GoogleFlowBinding | None = None
    ) -> GoogleAuthorization:
        """Create a fresh flow for ``intent`` and Google's authorisation URL for it.

        Args:
            intent: ``login``, ``link`` or ``change``.
            binding: The caller's account and session; required for ``link`` and
                ``change``, absent for ``login``.

        Raises:
            GoogleUnavailableError: This deployment has no Google sign-in.
            ValueError: ``link`` or ``change`` without a binding, or a binding for
                ``login``.
        """
        if (intent != "login") != (binding is not None):
            raise ValueError("a link or change flow needs a binding and a sign-in flow has none")
        client = self._client()
        state = _STATE_PREFIXES[intent] + new_opaque_token()
        nonce, verifier = new_opaque_token(), new_opaque_token()
        payload: dict[str, Any] = {
            "state": state,
            "nonce": nonce,
            "verifier": verifier,
            "exp": int(self._clock().timestamp()) + OIDC_FLOW_MAX_AGE,
            "intent": intent,
        }
        if binding is not None:
            payload["userId"] = str(binding.user_id)
            payload["sessionId"] = str(binding.session_id)
        url = await client.authorization_url(state=state, nonce=nonce, code_verifier=verifier)
        return GoogleAuthorization(
            url=url, flow_cookie=sign_payload(self._flow_key, json.dumps(payload))
        )

    def read(self, flow_cookie: str | None, state: str, intent: GoogleFlowIntent) -> ReadFlow:
        """Verify the flow cookie for ``intent`` against ``state``; contact nobody.

        Raises:
            GoogleFlowInvalidError: The cookie is missing, forged, malformed or expired,
                ``state`` differs, or it was issued for another intent (a cookie without
                an intent counts as ``login``; a link or change cookie must carry its
                binding).
        """
        payload = None if flow_cookie is None else verify_payload(self._flow_key, flow_cookie)
        if payload is None:
            raise GoogleFlowInvalidError
        try:
            data: dict[str, Any] = json.loads(payload)
            read = ReadFlow(
                state=data["state"],
                nonce=data["nonce"],
                verifier=data["verifier"],
                binding=_binding(data),
            )
            expired = int(data["exp"]) <= int(self._clock().timestamp())
            issued_for = data.get("intent", "login")
        except (ValueError, KeyError, TypeError):
            raise GoogleFlowInvalidError from None
        if (
            expired
            or issued_for not in _INTENTS
            or issued_for != intent
            or (intent != "login") != (read.binding is not None)
            or not hmac.compare_digest(read.state.encode(), state.encode())
        ):
            raise GoogleFlowInvalidError
        return read

    async def identify(
        self,
        code: str,
        state: str,
        flow_cookie: str | None,
        intent: GoogleFlowIntent,
        *,
        binding: GoogleFlowBinding | None = None,
    ) -> GoogleFlowResult:
        """Verify the flow, then exchange ``code`` with Google for a verified identity.

        Args:
            code: Google's authorisation code, as received.
            state: The ``state`` Google echoed.
            flow_cookie: The ``__Host-ls_oidc`` value, or ``None``.
            intent: The intent the flow must have been issued for.
            binding: When given, the flow's binding must equal it; checked before
                Google is contacted.

        Side effects:
            Two calls to Google, made only after the cookie verified.

        Raises:
            GoogleUnavailableError: This deployment has no Google sign-in.
            GoogleFlowInvalidError: The cookie does not verify for ``intent`` and
                ``binding``, or Google's answer does not verify.
        """
        client = self._client()
        flow = self.read(flow_cookie, state, intent)
        if binding is not None and flow.binding != binding:
            raise GoogleFlowInvalidError
        try:
            identity = await client.exchange(
                code=code, code_verifier=flow.verifier, nonce=flow.nonce
            )
        except GoogleOidcError:
            raise GoogleFlowInvalidError from None
        return GoogleFlowResult(
            identity=identity,
            binding=flow.binding,
            display_email=display_email(identity.email),
            recorded_email=recorded_email(identity.email),
        )


def _binding(data: dict[str, Any]) -> GoogleFlowBinding | None:
    user_id, session_id = data.get("userId"), data.get("sessionId")
    if user_id is None and session_id is None:
        return None
    return GoogleFlowBinding(user_id=uuid.UUID(user_id), session_id=uuid.UUID(session_id))


def get_google_oidc_flow(request: Request) -> GoogleOidcFlow:
    """FastAPI dependency: the flow over ``app.state``'s settings and ``TokenKeys.oidc_flow``."""
    state = request.app.state
    return GoogleOidcFlow(state.settings, state.token_keys.oidc_flow)
