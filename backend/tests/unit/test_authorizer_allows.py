"""Unit tests for ``Authorizer.allows_system_role`` and ``get_authorizer``.

``allows_system_role`` answers whether one system role's cell is on, with the same rules
as step 3, but a closed or missing cell is ``False`` instead of ``PermissionDeniedError``.
A failure of the matrix provider is not a closed cell and goes up unchanged.
"""

from types import SimpleNamespace
from typing import Any, cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import Authorizer, MatrixLookup, PermissionDeniedError, get_authorizer
from app.core.permissions import PermissionKey, PermissionLayer
from tests.support.authz import FakePermissionMatrixProvider

DB = cast(AsyncSession, object())
EDIT = PermissionKey.ACCOUNT_PROFILE_EDIT


@pytest.mark.parametrize("role", ["user", "super_admin"])
async def test_an_open_cell_is_true(role: str) -> None:
    matrix = FakePermissionMatrixProvider()

    allowed = await Authorizer(matrix).allows_system_role(EDIT, role, DB)

    assert allowed is True
    assert matrix.calls == [("system", "account.profile.edit", frozenset({role}))]


async def test_a_closed_cell_is_false() -> None:
    matrix = FakePermissionMatrixProvider()
    matrix.set("system", "user", "account.profile.edit", False)

    assert await Authorizer(matrix).allows_system_role(EDIT, "user", DB) is False
    assert await Authorizer(matrix).allows_system_role(EDIT, "super_admin", DB) is True


async def test_a_missing_cell_row_is_false() -> None:
    matrix = FakePermissionMatrixProvider()
    matrix.remove("system", "user", "account.profile.edit")

    assert await Authorizer(matrix).allows_system_role(EDIT, "user", DB) is False


async def test_a_missing_matrix_version_row_is_false() -> None:
    matrix = FakePermissionMatrixProvider(version=None)

    assert await Authorizer(matrix).allows_system_role(EDIT, "user", DB) is False


async def test_a_key_outside_the_whitelist_is_false() -> None:
    matrix = FakePermissionMatrixProvider()

    allowed = await Authorizer(matrix).allows_system_role(
        cast(PermissionKey, "not.a.key"), "user", DB
    )

    assert allowed is False
    assert matrix.calls == []


async def test_a_task_layer_key_is_false() -> None:
    matrix = FakePermissionMatrixProvider()

    allowed = await Authorizer(matrix).allows_system_role(
        PermissionKey.TASK_DETAIL_VIEW, "user", DB
    )

    assert allowed is False
    assert matrix.calls == []


async def test_a_role_that_is_not_a_system_role_is_false() -> None:
    matrix = FakePermissionMatrixProvider()

    assert await Authorizer(matrix).allows_system_role(EDIT, "annotator", DB) is False
    assert matrix.calls == []


class _FailingProvider:
    async def lookup(
        self,
        db: AsyncSession,
        layer: PermissionLayer,
        key: PermissionKey,
        role_keys: frozenset[str],
    ) -> MatrixLookup:
        raise ConnectionError("database is down")


async def test_a_provider_failure_goes_up_instead_of_being_false() -> None:
    with pytest.raises(ConnectionError):
        await Authorizer(_FailingProvider()).allows_system_role(EDIT, "user", DB)


class _DenyingProvider:
    async def lookup(
        self,
        db: AsyncSession,
        layer: PermissionLayer,
        key: PermissionKey,
        role_keys: frozenset[str],
    ) -> MatrixLookup:
        raise PermissionDeniedError


async def test_a_permission_denied_raised_by_the_provider_goes_up_instead_of_being_false() -> None:
    with pytest.raises(PermissionDeniedError):
        await Authorizer(_DenyingProvider()).allows_system_role(EDIT, "user", DB)


def _request(**state: Any) -> Any:
    return SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(**state)))


async def test_get_authorizer_builds_one_from_app_state() -> None:
    matrix = FakePermissionMatrixProvider()

    authorizer = get_authorizer(_request(permission_matrix_provider=matrix))

    assert isinstance(authorizer, Authorizer)
    assert await authorizer.allows_system_role(EDIT, "user", DB) is True
    assert matrix.calls


def test_get_authorizer_without_a_provider_is_a_wiring_error() -> None:
    with pytest.raises(RuntimeError, match="permission_matrix_provider"):
        get_authorizer(_request())


def test_get_authorizer_passes_the_membership_reader_through() -> None:
    reader = object()
    authorizer = get_authorizer(
        _request(
            permission_matrix_provider=FakePermissionMatrixProvider(), task_membership_reader=reader
        )
    )

    assert authorizer._memberships is reader  # noqa: SLF001 - wiring check
