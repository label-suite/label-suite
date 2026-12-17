"""Validation-error paths that name only declared places (router helper; design D8).

A request body's validation error carries Pydantic's ``loc``, which can hold a name the
caller made up: an undeclared field, or a key of a map such as ``fieldRoles`` or
``config``. Echoing it would return user content in ``errors[].field`` (Hard Rule 6), so
the task module's routes cut each ``loc`` with ``declared_loc`` before reporting it.
Task creation and the task settings both use it.
"""

from collections.abc import Sequence
from types import UnionType
from typing import Annotated, Union, get_args, get_origin

from pydantic import BaseModel

__all__ = ["declared_loc"]


def _declared(annotation: object) -> object:
    """Return ``annotation`` without ``Annotated`` metadata and without ``None`` in a union."""
    while get_origin(annotation) is Annotated:
        annotation = get_args(annotation)[0]
    if get_origin(annotation) in (Union, UnionType):
        rest = [arg for arg in get_args(annotation) if arg is not type(None)]
        if len(rest) == 1:
            return _declared(rest[0])
    return annotation


def declared_loc(model: type[BaseModel], loc: Sequence[int | str]) -> tuple[int | str, ...]:
    """Return the part of a validation error's ``loc`` that names only declared places.

    The path follows ``model``'s declared fields (by alias), nested models and list
    indices, and stops at the first step that is not one of them: an undeclared field, or
    a key of a map such as ``fieldRoles`` or ``config``. A name the caller made up is
    therefore never echoed; the error names the declared container instead (design D8).
    """
    kept: list[int | str] = []
    current: object = model
    for step in loc:
        if isinstance(current, type) and issubclass(current, BaseModel):
            fields = {f.alias or name: f for name, f in current.model_fields.items()}
            if not isinstance(step, str) or step not in fields:
                break
            current = _declared(fields[step].annotation)
        elif get_origin(current) is list and isinstance(step, int):
            current = _declared(get_args(current)[0])
        else:
            break
        kept.append(step)
    return tuple(kept)
