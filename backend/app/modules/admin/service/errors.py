"""Errors of role settings (api-contract §共用約定「新錯誤碼的訊息」).

Each maps to one error envelope through ``app.core.errors``; the message keys live in
``app/i18n/{en,zh-TW}/messages.json``.
"""

from app.core.errors import AppError

__all__ = [
    "RoleMatrixConflictError",
    "RoleMatrixInvalidError",
    "RoleMatrixStoredInvalidError",
]


class RoleMatrixInvalidError(AppError):
    """``400``: a submitted matrix breaks the five rejection conditions.

    Raised with ``errors``: one ``ErrorDetail`` per refused cell, in display order.
    """

    status_code = 400
    code = "ADMIN_ROLE_MATRIX_INVALID"
    message_key = "admin.role_matrix_invalid"


class RoleMatrixConflictError(AppError):
    """``409``: the submitted version is not the current one, or another save holds the lock."""

    status_code = 409
    code = "ADMIN_ROLE_MATRIX_CONFLICT"
    message_key = "admin.role_matrix_conflict"


class RoleMatrixStoredInvalidError(AppError):
    """``409``: the stored matrix cannot be trusted, so none of it is shown or changed."""

    status_code = 409
    code = "ADMIN_ROLE_MATRIX_STORED_INVALID"
    message_key = "admin.role_matrix_stored_invalid"
