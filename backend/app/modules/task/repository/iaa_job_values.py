"""What ``iaa_jobs.py`` is given and returns: plain values, no ORM object."""

import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from app.modules.task.iaa_calculation import IaaRound

__all__ = ["IaaJobContext", "IaaJobValues", "IaaResultValues", "IaaRunRow"]


@dataclass(frozen=True)
class IaaRunRow:
    """A trial round with the dry run and the config version it was published with.

    Attributes:
        round: The identifiers of the four.
        ended_at: When the round ended; ``None`` while it is still being annotated.
    """

    round: IaaRound
    ended_at: datetime | None


@dataclass(frozen=True)
class IaaJobValues:
    """A new waiting job.

    Attributes:
        round: The round to compute.
        membership_id: The member whose action triggered it.
        idempotency_key: ``attempt_key`` of this attempt; unique within the run.
        request_digest: Hex SHA-256 of the request; holds no answer.
        created_at: When it was requested.
    """

    round: IaaRound
    membership_id: uuid.UUID
    idempotency_key: str
    request_digest: str
    created_at: datetime


@dataclass(frozen=True)
class IaaJobContext:
    """What one job computes; plain values, still readable after a rollback.

    Attributes:
        submission_id: The job.
        round: The round and the run and config version it was published with.
        config_payload: The config version frozen by the round's publish cycle.
    """

    submission_id: uuid.UUID
    round: IaaRound
    config_payload: Mapping[str, Any]


@dataclass(frozen=True)
class IaaResultValues:
    """The result row of one round, without its key and time.

    Attributes:
        result_schema_version: The format version of ``result_payload``.
        algorithm_version: The identifiers of the algorithms used.
        input_digest: Hex SHA-256 of what the result was computed from; holds no answer.
        result_payload: One entry per computed output type.
    """

    result_schema_version: int
    algorithm_version: str
    input_digest: str
    result_payload: dict[str, Any]
