"""Data access of the dashboard module (B1, B5).

This module has no data access of its own and no tables. The permission matrix is read by
the ``admin`` module and reaches ``Authorizer`` through ``PermissionMatrixProvider`` in
``app.core``, so there is nothing to put here. The file exists because the ``Module layers``
contract in ``backend/pyproject.toml`` lists the repository as a required layer of every
module (design D10); the first dashboard feature that reads its own data adds its classes here.
"""

__all__: list[str] = []
