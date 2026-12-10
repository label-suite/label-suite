"""The list's page-size ceiling fits one batch read of task roles (system-design T9).

``listTasks`` reads the effective roles of a whole page with one
``TaskRoleReader.active_roles_by_task`` call, which refuses more than ``MAX_TASK_IDS``
tasks. The two limits must not drift apart.
"""

from app.modules.task.schemas import MAX_TASK_LIST_LIMIT
from app.modules.task.service import MAX_TASK_IDS


def test_the_list_page_size_ceiling_is_within_one_role_read() -> None:
    assert MAX_TASK_LIST_LIMIT <= MAX_TASK_IDS
