"""Routes of the signed-in caller's own profile settings (spec 01-04).

Every operation here authorizes with ``require_permission`` and takes the account only
from ``grant.principal``: no path, query or body carries an account identifier, so there
is no way to read or change another account.
"""

from fastapi import APIRouter

__all__ = ["router"]

router = APIRouter()
