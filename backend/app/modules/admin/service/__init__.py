"""Business logic of the admin module (service layer).

A package rather than one file so each file stays within the 400-line limit (B11);
import-linter still treats ``app.modules.admin.service`` as one layer. Callers import
from here, not from the submodules (role-settings design D8).
"""

from app.modules.admin.service.errors import (
    RoleMatrixConflictError,
    RoleMatrixInvalidError,
    RoleMatrixStoredInvalidError,
)
from app.modules.admin.service.matrix_provider import AdminPermissionMatrixProvider
from app.modules.admin.service.operation_log import (
    RoleMatrixLogService,
    get_role_matrix_log_service,
)
from app.modules.admin.service.role_settings import RoleSettingsService, get_role_settings_service

__all__ = [
    "AdminPermissionMatrixProvider",
    "RoleMatrixConflictError",
    "RoleMatrixInvalidError",
    "RoleMatrixLogService",
    "RoleMatrixStoredInvalidError",
    "RoleSettingsService",
    "get_role_matrix_log_service",
    "get_role_settings_service",
]
