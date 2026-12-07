"""Routes of the account module (``api-contract.md`` §端點總覽).

A package rather than one file so each file stays within the 400-line limit (B11). The
sign-in, session, registration and password-link handlers live in ``auth``; the
signed-in caller's own profile settings live in ``profile``, except linking a Google
account and changing the linked one, which live in ``google_link``; user management
(spec 06-01) lives in ``users``. ``app.main`` imports only the single ``router``
assembled here.
"""

from fastapi import APIRouter

from app.modules.account.router.auth import router as auth_router
from app.modules.account.router.google_link import router as google_link_router
from app.modules.account.router.profile import router as profile_router
from app.modules.account.router.users import router as users_router

__all__ = ["router"]

router = APIRouter()
router.include_router(auth_router)
router.include_router(profile_router)
router.include_router(google_link_router)
router.include_router(users_router)
