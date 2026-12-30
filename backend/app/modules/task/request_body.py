"""Validating a request body of the task module as its model (router helper).

JSON bodies and the ``payload`` part of a form are read the same way. A problem names declared
places only (``declared_loc``). After the shape, the texts that would be stored are searched for
what the database cannot hold (AGENTS Hard Rule 9): PostgreSQL refuses ``U+0000`` in
``jsonb``, ``text`` and ``varchar`` while SQLite would store it, so both tiers answer the same
``422`` and neither a server fault. A lone surrogate, which neither can encode, never gets
that far: the JSON parser refuses the request. A column without a role is not stored in the
task's configuration, so its name may hold anything the dataset may.
"""

from collections.abc import Iterable, Iterator, Mapping

from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError

from app.core.schemas import RequestModel
from app.modules.task.request_paths import declared_loc

__all__ = ["invalid_places", "validated_body"]

type _Path = tuple[str | int, ...]

_FIELDS = {
    "name",
    "config",
    "list_title",
    "thread_fields",
    "row_source",
    "annotator_guideline_text",
    "reviewer_guideline_text",
    "outputs",
    "decisions",
    "items",
    "custom_answer",
}
"""The request fields that become part of a task, next to the names in ``field_roles``, of an
annotator's answer, of a reviewer's decisions, of a ruling or of a project leader's own answer; the
reason of the latter is looked at by its model, and other texts have their own rules."""


def _unstorable(value: object, path: _Path) -> Iterator[_Path]:
    """Yield where in ``value`` a text cannot be stored, the names in its objects included."""
    if isinstance(value, str):
        if "\x00" in value:
            yield path
    elif isinstance(value, Mapping):
        for key, child in value.items():
            if isinstance(key, str) and "\x00" in key:
                yield (*path, key)
            yield from _unstorable(child, (*path, key))
    elif isinstance(value, list | tuple):
        for index, child in enumerate(value):
            yield from _unstorable(child, (*path, index))


def _unstorable_columns(roles: Mapping[str, str]) -> Iterator[_Path]:
    """Yield the position of each column with a role whose name cannot be stored."""
    for index, (name, role) in enumerate(roles.items()):
        if role != "unused" and "\x00" in name:
            yield ("fieldRoles", index)


def _unstorable_places(request: RequestModel) -> list[_Path]:
    sent = request.model_dump(by_alias=True, include=_FIELDS)
    # A key inside the configuration may be the caller's own, so its place ends at ``config``.
    found = [declared_loc(type(request), path) for path in _unstorable(sent, ())]
    found += _unstorable_columns(getattr(request, "field_roles", {}))
    return list(dict.fromkeys(found))


def invalid_places(problems: Iterable[tuple[_Path, str, str]]) -> RequestValidationError:
    """Return the ``422`` for places of the body, each with a code and a fixed message.

    The caller names declared places only and nothing that was sent.
    """
    return RequestValidationError(
        [
            {"loc": ("body", *place), "type": code, "msg": message}
            for place, code, message in problems
        ]
    )


def validated_body[M: RequestModel](model: type[M], text: str | bytes, *prefix: str) -> M:
    """Return ``text`` as ``model``.

    Args:
        model: The route's request model.
        text: The JSON sent.
        prefix: Where it is inside the body, e.g. ``"payload"``.

    Raises:
        fastapi.exceptions.RequestValidationError: The text is not JSON, does not match
            ``model``, or has a text the task would store and the database cannot
            (``invalid_characters``). The problems name declared places and codes, a column by
            its position, and never a value sent.
    """
    try:
        request = model.model_validate_json(text)
    except ValidationError as exc:
        problems = [
            (declared_loc(model, error["loc"]), error["type"], error["msg"])
            for error in exc.errors()
        ]
    else:
        problems = [
            (place, "invalid_characters", "Contains control characters")
            for place in _unstorable_places(request)
        ]
        if not problems:
            return request
    raise invalid_places([((*prefix, *place), code, message) for place, code, message in problems])
