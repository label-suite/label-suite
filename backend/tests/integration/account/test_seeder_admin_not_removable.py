"""The Seeder admin cannot be demoted, deactivated or deleted (spec user-management "Seeder
管理員不能被停用、降級或移除保護"; spec 06-02 §Seeder 管理員).

One system administrator sends the three removals in turn through the real routes: each
is ``409 ACCOUNT_SEEDER_PROTECTED``, and afterwards the account is still an active
system administrator marked as the Seeder admin, with no audit record written.
"""

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.accounts import add_user, reload_user
from tests.support.profile import assert_error
from tests.support.users import admin, audit_rows, user_path

pytestmark = pytest.mark.integration


async def test_the_seeder_admin_survives_demotion_deactivation_and_deletion(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-02-S64] Demoting, deactivating and deleting the Seeder admin are all refused."""
    browser, _ = await admin(audit_client, audit_db)
    seeder = await add_user(
        audit_db, email="seeder@example.com", name="Seed", role="super_admin", is_seeder=True
    )
    demote = {"name": "Seed", "email": "seeder@example.com", "role": "user"}

    responses = [
        await browser.request("PUT", user_path(seeder.id), json=demote, csrf=True),
        await browser.request(
            "PUT", user_path(seeder.id, "/account-status"), json={"status": "inactive"}, csrf=True
        ),
        await browser.request("DELETE", user_path(seeder.id), csrf=True),
    ]

    for response in responses:
        assert_error(response, 409, "ACCOUNT_SEEDER_PROTECTED")
    stored = await reload_user(audit_db, seeder.id)
    assert (stored.role, stored.is_active, stored.is_seeder) == ("super_admin", True, True)
    assert stored.anonymized_code is None
    assert await audit_rows(audit_db, seeder.id) == []
