"""The keyed digests of a dataset (system-design §摘要的密鑰).

Every digest of content is an HMAC-SHA-256 under the platform's own key, because a plain one of
a file whose answers take three values is as good as the answers. The two digests a project
leader can read, of a source file and of a version, take a random salt as well: any member can
create a dataset, so without it the platform itself would compute the digest of a guess.

Every input starts with the name of its use and every variable part carries its length, so no
two uses and no two different contents can produce the same input.
"""

import hashlib
import hmac
import json
import secrets
import uuid
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field

from pydantic import SecretStr

from app.modules.dataset.classification import ItemParts

__all__ = [
    "BatchFacts",
    "ContentDigester",
    "PartDigester",
    "columns_digest",
    "new_salt",
    "request_digest",
    "source_digest",
    "version_digest",
]

_SALT_BYTES = 32


def new_salt() -> str:
    """Return a new random salt in hex; it must never be returned, logged or audited."""
    return secrets.token_bytes(_SALT_BYTES).hex()


def _keyed(key: SecretStr, use: str) -> hmac.HMAC:
    keyed = hmac.new(key.get_secret_value().encode("utf-8"), digestmod=hashlib.sha256)
    _add(keyed, f"label-suite/dataset/{use}/1".encode())
    return keyed


def _add(keyed: hmac.HMAC, part: bytes | None) -> None:
    keyed.update(b"-:" if part is None else b"%d:" % len(part))
    if part is not None:
        keyed.update(part)


def _canonical(value: object) -> bytes:
    """Return ``value`` as ASCII JSON with sorted keys, so only its content counts."""
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()


class PartDigester:
    """The digest of one stored part over all rows of a batch, fed in row order.

    Args:
        key: The platform's digest key.
        part: The part's name; the same text under another name gives another digest.
    """

    def __init__(self, key: SecretStr, part: str) -> None:
        self._keyed = _keyed(key, f"content-{part}")

    def add(self, row_no: int, *texts: str | None) -> None:
        """Add one row's stored text or texts; ``None`` differs from every text."""
        self._keyed.update(b"%d;" % row_no)
        for text in texts:
            _add(self._keyed, None if text is None else text.encode("utf-8"))

    def digest(self) -> str:
        """Return the digest of the rows so far, 64 lower-case hex digits."""
        return self._keyed.hexdigest()


class ContentDigester:
    """The three content digests of a batch: public, protected (split and answer) and other.

    They are taken while the file is read, so that sealing can cover every value without
    reading one again. Three and not one per column, because a file may have 1,000 columns;
    three and not one, because reclassifying a draft column recomputes only the public one.

    Args:
        key: The platform's digest key.
    """

    def __init__(self, key: SecretStr) -> None:
        self._public = PartDigester(key, "public")
        self._protected = PartDigester(key, "protected")
        self._other = PartDigester(key, "other")

    def add(self, parts: ItemParts) -> None:
        """Add one record, in row order."""
        self._public.add(parts.row_no, parts.public)
        self._protected.add(parts.row_no, parts.split, parts.answer)
        self._other.add(parts.row_no, parts.other)

    def digests(self) -> dict[str, str]:
        """Return the digests by name, as ``content_digests`` stores them."""
        return {
            "public": self._public.digest(),
            "protected": self._protected.digest(),
            "other": self._other.digest(),
        }


def source_digest(key: SecretStr, salt: str, file_sha256: str) -> str:
    """Return the digest of a source file that a project leader may read.

    Args:
        key: The platform's digest key.
        salt: The batch's own salt.
        file_sha256: The file's plain SHA-256 in hex, taken while it was received. It must
            not leave the process: it is what the key and the salt protect.
    """
    keyed = _keyed(key, "source")
    _add(keyed, salt.encode())
    _add(keyed, file_sha256.encode())
    return keyed.hexdigest()


@dataclass(frozen=True)
class BatchFacts:
    """What the version digest covers of one batch; the content only through its digests."""

    source_ordinal: int
    source_digest: str
    record_path: str
    preprocessing_version: str
    item_count: int
    classification_manifest: Mapping[str, object] = field(repr=False)
    content_digests: Mapping[str, object] = field(repr=False)


def version_digest(key: SecretStr, salt: str, batches: Sequence[BatchFacts]) -> str:
    """Return the digest of a whole version.

    Args:
        key: The platform's digest key.
        salt: The version's own salt.
        batches: Every batch in source order.
    """
    keyed = _keyed(key, "version")
    _add(keyed, salt.encode())
    for batch in batches:
        _add(
            keyed,
            _canonical(
                [
                    batch.source_ordinal,
                    batch.source_digest,
                    batch.record_path,
                    batch.preprocessing_version,
                    batch.item_count,
                    dict(batch.classification_manifest),
                    dict(batch.content_digests),
                ]
            ),
        )
    return keyed.hexdigest()


def columns_digest(names: Collection[str]) -> str:
    """Return the digest of a file's column names, whatever kind each is.

    Sealing compares it with the stored classification, so that a column cannot go missing
    from the classification without anyone reading the protected content. It takes no key:
    the names themselves are in the same row, and a batch kept in a later version must still
    seal after the platform's key was replaced.
    """
    return hashlib.sha256(_canonical(sorted(names))).hexdigest()


def request_digest(key: SecretStr, account_id: uuid.UUID, request_key: str, content: object) -> str:
    """Return what tells a repeated create request from another one with the same key.

    Args:
        key: The platform's digest key.
        account_id: The account that sent the request.
        request_key: Its ``Idempotency-Key``.
        content: The request as JSON-compatible data, the files by name, size and SHA-256.

    Raises:
        TypeError: ``content`` holds something JSON cannot encode.
    """
    keyed = _keyed(key, "request")
    _add(keyed, account_id.bytes)
    _add(keyed, request_key.encode("utf-8"))
    _add(keyed, _canonical(content))
    return keyed.hexdigest()
