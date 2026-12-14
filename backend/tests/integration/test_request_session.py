"""Integration test for the session ``get_db`` hands an API request.

Spec ``worker-database`` "API 請求的 session 確切是非同步資料庫 session 型別": the app comes
from ``create_app`` (the assembly the harness and production share, through the ``app``
fixture), its lifespan runs so ``app.state.sessionmaker`` is the production one, and the
session is taken from the ``get_db`` dependency itself, on the selected test database.
"""

import pytest
from fastapi import FastAPI, Request

from app.core.db import get_db, is_core_session

pytestmark = pytest.mark.integration


async def test_a_request_session_is_core_s_request_session(app: FastAPI) -> None:
    """Core declares the request session as exactly ``AsyncSession``."""
    async with app.router.lifespan_context(app):
        request = Request({"type": "http", "app": app})
        dependency = get_db(request)
        session = await anext(dependency)
        try:
            assert is_core_session(session, "request") is True
            assert is_core_session(session, "worker") is False
        finally:
            await dependency.aclose()
