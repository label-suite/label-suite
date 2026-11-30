"""Shape checks for setting values, used by ``app.core.config`` (backend-agent-rules B10).

Each function answers one yes-or-no question about a raw environment value, or rewrites an
already-validated one. None of them raises or returns the value in a message; the
validators in ``config`` turn a ``False`` into a ``ConfigError`` line that names the
variable only (security-agent-rules S9).
"""

import ipaddress
import re
from urllib.parse import urlsplit, urlunsplit

__all__ = [
    "is_plain_base_url",
    "is_plain_origin",
    "is_plain_redis_url",
    "is_plain_utc_time",
    "is_trusted_proxy_entry",
    "with_redis_database",
]

_ORIGIN_SCHEMES = frozenset({"http", "https"})
_REDIS_SCHEMES = frozenset({"redis", "rediss"})
_UTC_TIME = re.compile(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", re.ASCII)


def is_trusted_proxy_entry(item: str) -> bool:
    """Return whether ``item`` is a single IP address or a strict, non-zero-prefix network."""
    try:
        if "/" not in item:
            ipaddress.ip_address(item)
            return True
        return ipaddress.ip_network(item, strict=True).prefixlen > 0
    except ValueError:
        return False


def is_plain_redis_url(url: str) -> bool:
    """Return whether ``url`` is ``redis(s)://[credentials@]host[:port][/][?query]``."""
    try:
        parts = urlsplit(url)
        _ = parts.port  # raises ValueError for a non-numeric or out-of-range port
    except ValueError:
        return False
    return (
        parts.scheme in _REDIS_SCHEMES
        and bool(parts.hostname)
        and parts.path in ("", "/")
        and parts.fragment == ""
        and "#" not in url
    )


def is_plain_utc_time(value: str) -> bool:
    """Return whether ``value`` is exactly ``HH:MM`` on a 24-hour clock (``00:00`` to ``23:59``).

    No seconds, time-zone suffix, single-digit hour, surrounding whitespace or line break.
    """
    return _UTC_TIME.fullmatch(value) is not None


def is_plain_base_url(url: str, *, allow_path: bool) -> bool:
    """Return whether ``url`` is ``http(s)://host[:port]`` plus, when allowed, a path.

    No credentials, query string, fragment, CR, LF or other whitespace. Without
    ``allow_path`` only an empty path or ``/`` is accepted.
    """
    if any(char.isspace() for char in url) or "?" in url or "#" in url:
        return False
    try:
        parts = urlsplit(url)
        _ = parts.port  # raises ValueError for a non-numeric or out-of-range port
    except ValueError:
        return False
    return (
        parts.scheme in _ORIGIN_SCHEMES
        and bool(parts.hostname)
        and "@" not in parts.netloc
        and (allow_path or parts.path in ("", "/"))
    )


def with_redis_database(url: str, database: int) -> str:
    """Return the validated ``REDIS_URL`` with path ``/<database>`` and its query kept."""
    parts = urlsplit(url)
    return urlunsplit((parts.scheme, parts.netloc, f"/{database}", parts.query, ""))


def is_plain_origin(origin: str) -> bool:
    """Return whether ``origin`` is ``http(s)://host[:port]`` with nothing else."""
    try:
        parts = urlsplit(origin)
        _ = parts.port  # raises ValueError for a non-numeric or out-of-range port
    except ValueError:
        return False
    return (
        parts.scheme in _ORIGIN_SCHEMES
        and bool(parts.hostname)
        and parts.username is None
        and parts.password is None
        and parts.path == ""
        and parts.query == ""
        and parts.fragment == ""
        and not origin.endswith(("?", "#"))
    )
