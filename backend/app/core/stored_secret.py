"""Where a deployment secret comes from: its variable, or a file on the Lite tier.

Shared by every secret the API resolves once at start-up. A configured value is used on both
tiers. Without one, the production tier (``DATABASE_URL`` set) refuses to start, and the
Lite tier reads, or on first start generates, a file next to the SQLite file, which in a
container is the named data volume. The secret is never logged: a log line names only the
variable and the path, never the value, its length or a hash of it (Hard Rule 8,
security-agent-rules S9).
"""

import contextlib
import logging
import os
import secrets
import stat
from dataclasses import dataclass, field
from pathlib import Path

from pydantic import SecretStr

from app.core.config import ConfigError, Settings

__all__ = ["StoredSecretSpec", "resolve_stored_secret"]

_FILE_MODE = 0o600
_GENERATED_BYTES = 48  # token_urlsafe(48) is 64 characters


@dataclass(frozen=True)
class StoredSecretSpec:
    """Which secret to resolve.

    Attributes:
        variable: The environment variable's name, for messages.
        file_name: The Lite-tier file, in the directory of ``SQLITE_PATH``.
        min_length: The fewest characters accepted.
        configured: The variable's value, or ``None`` when it is unset or empty.
        logger: The calling module's logger, so each secret logs under its own name.
    """

    variable: str
    file_name: str
    min_length: int
    configured: SecretStr | None = field(repr=False)
    logger: logging.Logger


def resolve_stored_secret(settings: Settings, spec: StoredSecretSpec) -> SecretStr:
    """Return the secret ``spec`` describes; call it once, while the process starts.

    Args:
        settings: The loaded settings; they name the tier and ``SQLITE_PATH``.
        spec: The secret to resolve.

    Returns:
        ``spec.configured`` when it is set. Otherwise, on the Lite tier, the content of
        ``<directory of SQLITE_PATH>/<file_name>``.

    Side effects:
        Lite tier without a configured value only: creates the directory of
        ``SQLITE_PATH`` when missing; creates the file with mode ``0600`` when missing
        (several processes starting together still end up with one secret, because the file
        is put in place with ``os.link``, which never overwrites); tightens a stored file
        whose mode is wider than ``0600`` and logs a WARNING; logs one INFO line naming the
        source and the path.

    Raises:
        ConfigError: The configured or stored value is shorter than ``min_length``, or the
            production tier has no value. The message names the variable and never contains
            the secret.
    """
    if spec.configured is not None:
        if len(spec.configured.get_secret_value()) < spec.min_length:
            raise ConfigError(f"{spec.variable}: must be at least {spec.min_length} characters")
        return spec.configured
    if not settings.is_lite():
        raise ConfigError(f"{spec.variable}: required when DATABASE_URL is set")

    path = settings.sqlite_path.parent / spec.file_name
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists() and _create(path):
        spec.logger.info("%s not set; generated a new secret at %s", spec.variable, path)
    else:
        spec.logger.info("%s not set; using the secret stored at %s", spec.variable, path)
    return _read(path, spec)


def _create(path: Path) -> bool:
    """Write a new secret to ``path`` unless another process got there first.

    Returns:
        ``True`` when this call created ``path``; ``False`` when it already existed.
    """
    temp = path.with_name(f".{path.name}.{secrets.token_hex(8)}.tmp")
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, _FILE_MODE)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(secrets.token_urlsafe(_GENERATED_BYTES))
            handle.flush()
            os.fsync(handle.fileno())
        os.chmod(temp, _FILE_MODE)  # the umask may have removed bits; never adds any
        try:
            os.link(temp, path)
        except FileExistsError:
            return False
        return True
    finally:
        with contextlib.suppress(FileNotFoundError):
            temp.unlink()


def _read(path: Path, spec: StoredSecretSpec) -> SecretStr:
    """Return the secret stored at ``path``, tightening its mode to ``0600`` first."""
    mode = stat.S_IMODE(path.stat().st_mode)
    if mode & ~_FILE_MODE:
        path.chmod(_FILE_MODE)
        spec.logger.warning(
            "%s file %s was readable by others; its mode was changed to 0600", spec.variable, path
        )
    value = path.read_text(encoding="utf-8").strip()
    if len(value) < spec.min_length:
        raise ConfigError(
            f"{spec.variable}: the secret stored at {path} is not valid; "
            f"delete the file to generate a new one, or set {spec.variable}"
        )
    return SecretStr(value)
