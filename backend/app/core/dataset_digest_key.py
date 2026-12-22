"""Where ``DATASET_DIGEST_KEY`` comes from (dataset-import system-design §摘要的密鑰).

The key every digest of dataset content is computed with, by the rules of every deployment
secret (``app.core.stored_secret``). Only the API needs it. Changing or losing it breaks no
data, but the digests of existing versions can no longer be checked, so a backup includes it.
"""

import logging

from pydantic import SecretStr

from app.core.config import SECRET_MIN_LENGTH, Settings
from app.core.stored_secret import StoredSecretSpec, resolve_stored_secret

__all__ = ["KEY_FILE_NAME", "resolve_dataset_digest_key"]

KEY_FILE_NAME = "dataset_digest_key"
"""The Lite-tier key file, in the directory of ``SQLITE_PATH``."""

logger = logging.getLogger(__name__)


def resolve_dataset_digest_key(settings: Settings) -> SecretStr:
    """Return the platform's digest key.

    Args:
        settings: The loaded settings.

    Returns:
        ``settings.dataset_digest_key`` when it is set. Otherwise, on the Lite tier, the
        content of ``<directory of SQLITE_PATH>/dataset_digest_key``, generated on first
        start.

    Side effects:
        Those of ``resolve_stored_secret``.

    Raises:
        ConfigError: The production tier has no ``DATASET_DIGEST_KEY``, or a value is
            shorter than 32 characters. The message never contains the key.
    """
    return resolve_stored_secret(
        settings,
        StoredSecretSpec(
            variable="DATASET_DIGEST_KEY",
            file_name=KEY_FILE_NAME,
            min_length=SECRET_MIN_LENGTH,
            configured=settings.dataset_digest_key,
            logger=logger,
        ),
    )
