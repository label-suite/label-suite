"""Where ``AUTH_SECRET`` comes from (login-auth-guard system-design §AUTH_SECRET 的來源).

The rules are those of every deployment secret (``app.core.stored_secret``); this module
only names the variable, its Lite-tier file and its shortest length.
"""

import logging

from pydantic import SecretStr

from app.core.config import AUTH_SECRET_MIN_LENGTH, Settings
from app.core.stored_secret import StoredSecretSpec, resolve_stored_secret

__all__ = ["KEY_FILE_NAME", "resolve_auth_secret"]

KEY_FILE_NAME = "auth_secret"
"""The Lite-tier secret file, in the directory of ``SQLITE_PATH``."""

logger = logging.getLogger(__name__)


def resolve_auth_secret(settings: Settings) -> SecretStr:
    """Return the secret the API signs its tokens with.

    Args:
        settings: The loaded settings; ``settings.auth_secret`` is ``AUTH_SECRET``
            (already checked to be at least 32 characters) or ``None``.

    Returns:
        ``settings.auth_secret`` when it is set. Otherwise, on the Lite tier, the
        content of ``<directory of SQLITE_PATH>/auth_secret``, generated on first start.

    Side effects:
        Those of ``resolve_stored_secret``.

    Raises:
        ConfigError: When the production tier has no ``AUTH_SECRET``, or when the
            stored Lite-tier file holds fewer than 32 characters. The message names
            ``AUTH_SECRET`` and never contains the secret.
    """
    return resolve_stored_secret(
        settings,
        StoredSecretSpec(
            variable="AUTH_SECRET",
            file_name=KEY_FILE_NAME,
            min_length=AUTH_SECRET_MIN_LENGTH,
            configured=settings.auth_secret,
            logger=logger,
        ),
    )
