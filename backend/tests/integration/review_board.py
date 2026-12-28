"""A task with rounds, submissions and reviewers as the revision below the reviews has them.

The migration of the review tables looks at whole tasks, so its tests need more than one row of
each table. ``write_board`` writes a task with an open cycle, and the methods of ``Board`` add what
happened in it. Everything goes through ``write_rows``, so it fits any later revision too.
"""

import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import Uuid, column, select, table, update
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from app.modules.account.models import User
from app.modules.task.models import TaskRunCycle
from tests.integration.annotation_work_rows import (
    WHEN,
    TaskScope,
    assignment_row,
    cycle_row,
    record_row,
    run_row,
    snapshot_row,
    trial_round_row,
    write_scope,
)
from tests.integration.dataset_rows import (
    batch_row,
    dataset_row,
    item_row,
    version_row,
    write_user,
)
from tests.integration.revision_rows import write_rows

ITEMS = 12
"""How many items the dataset of a board has."""

_TASKS = table("task", column("id", Uuid), column("current_run_cycle_id", Uuid))


async def _point(conn: AsyncConnection, task_id: uuid.UUID, cycle_id: uuid.UUID) -> None:
    """Make the cycle the task's current one."""
    await conn.execute(
        update(_TASKS).where(_TASKS.c.id == task_id).values(current_run_cycle_id=cycle_id)
    )


@dataclass
class Board:
    """One task with its open cycle.

    Attributes:
        engine: The database.
        scope: The account, the task and its annotator.
        version_id: Its dataset version.
        items: The items of its dataset, in order.
        cycle_id: The cycle the task points at.
        slots: The slot of every submission or draft, by the position of its item, its slot
            number and its run.
    """

    engine: AsyncEngine
    scope: TaskScope
    version_id: uuid.UUID
    items: list[uuid.UUID]
    cycle_id: uuid.UUID
    slots: dict[uuid.UUID, tuple[int, int]] = field(default_factory=dict)

    async def _write(self, name: str, row: dict[str, Any]) -> None:
        async with self.engine.begin() as conn:
            await write_rows(conn, name, [row])

    async def round(self, number: int, *, ended: bool = False) -> uuid.UUID:
        """Publish round ``number`` and return its run."""
        values = {"round_no": number, "completed_at": WHEN if ended else None}
        if number > 1:
            values |= {"prior_round_findings": "made up", "no_change_reason": "made up"}
        trial_round = trial_round_row(
            self.scope, self.cycle_id, iaa_computation_status="pending", **values
        )
        await self._write("task_trial_round", trial_round)
        return await self._run(trial_round["id"])

    async def next_cycle(self) -> None:
        """Close the cycle, as going back to draft does, and open the next one."""
        closed = {"closed_at": WHEN, "close_reason": "rejected"}
        cycle = cycle_row(
            self.scope, cycle_no=2, dataset_version_id=self.version_id, rejection_reason=""
        )
        async with self.engine.begin() as conn:
            await conn.execute(
                update(TaskRunCycle).where(TaskRunCycle.id == self.cycle_id).values(**closed)
            )
            await write_rows(conn, "task_run_cycle", [cycle])
            await _point(conn, self.scope.task_id, cycle["id"])
        self.cycle_id = cycle["id"]

    async def official(self) -> uuid.UUID:
        """Start the official run and return it."""
        return await self._run(None, run_type="official_run")

    async def _run(self, round_id: uuid.UUID | None, **values: Any) -> uuid.UUID:
        snapshot = snapshot_row(self.scope, self.cycle_id)
        await self._write("task_sample_snapshot", snapshot)
        run = run_row(self.scope, self.cycle_id, round_id, snapshot["id"], **values)
        await self._write("task_run", run)
        return uuid.UUID(str(run["id"]))

    async def work(
        self, run_id: uuid.UUID, position: int, slot_no: int = 1, *, minute: int | None = None
    ) -> uuid.UUID:
        """Submit a slot of the item at ``position``, ``minute`` minutes in; a draft without it."""
        item = {
            "task_run_id": run_id,
            "dataset_item_id": self.items[position],
            "task_run_cycle_id": self.cycle_id,
            "list_position": position + 1,
        }
        if slot_no == 1:
            await self._write("task_run_item", item)
        slot = assignment_row(self.scope, run_id, self.items[position], slot_no=slot_no)
        await self._write("task_annotation_assignment", slot)
        sent = None if minute is None else WHEN + timedelta(minutes=minute)
        values = {} if sent is None else {"status": "submitted", "submitted_at": sent}
        await self._write("annotation_record", record_row(self.scope, run_id, slot["id"], **values))
        self.slots[slot["id"]] = (position, slot_no)
        return uuid.UUID(str(slot["id"]))

    async def submit_all(self, run_id: uuid.UUID, *, slots: int = 1) -> None:
        """Submit ``slots`` slots of every item, a second apart, the last item first."""
        items, assigned, records = [], [], []
        for position, item_id in enumerate(self.items):
            items.append(
                {
                    "task_run_id": run_id,
                    "dataset_item_id": item_id,
                    "task_run_cycle_id": self.cycle_id,
                    "list_position": position + 1,
                }
            )
            for slot_no in range(1, slots + 1):
                slot = assignment_row(self.scope, run_id, item_id, slot_no=slot_no)
                sent = WHEN + timedelta(seconds=len(self.items) - position, minutes=60 * slot_no)
                assigned.append(slot)
                records.append(
                    record_row(
                        self.scope, run_id, slot["id"], status="submitted", submitted_at=sent
                    )
                )
                self.slots[slot["id"]] = (position, slot_no)
        async with self.engine.begin() as conn:
            await write_rows(conn, "task_run_item", items)
            await write_rows(conn, "task_annotation_assignment", assigned)
            await write_rows(conn, "annotation_record", records)

    async def reviewer(
        self,
        *,
        order: int | None,
        arbiter: bool = False,
        status: str = "active",
        joined: datetime = WHEN - timedelta(days=1),
        **account: Any,
    ) -> uuid.UUID:
        """Add a reviewer, on the roster at ``order`` or, with ``None``, not on it."""
        user_id = await write_user(self.engine, f"reviewer-{uuid.uuid4().hex}@example.test")
        if account:
            async with self.engine.begin() as conn:
                await conn.execute(update(User).where(User.id == user_id).values(**account))
        membership = {
            "id": uuid.uuid4(),
            "task_id": self.scope.task_id,
            "user_id": user_id,
            "task_role": "reviewer",
            "membership_status": status,
            "created_at": joined,
            "updated_at": joined,
        }
        await self._write("task_membership", membership)
        if order is not None:
            entry = {
                "task_id": self.scope.task_id,
                "reviewer_membership_id": membership["id"],
                "can_arbitrate": arbiter,
                "sort_order": order,
            }
            await self._write("task_reviewer_roster_member", entry)
        return uuid.UUID(str(membership["id"]))

    async def units(self) -> dict[tuple[int, int], uuid.UUID | None]:
        """Return whose each unit of the task is, by the position of its item and its slot."""
        units = table(
            "annotation_review_unit",
            column("assignment_id", Uuid),
            column("task_id", Uuid),
            column("reviewer_membership_id", Uuid),
        )
        query = select(units.c.assignment_id, units.c.reviewer_membership_id)
        async with self.engine.connect() as conn:
            rows = await conn.execute(query.where(units.c.task_id == self.scope.task_id))
            return {self.slots[slot]: reviewer for slot, reviewer in rows}

    async def roster(self) -> list[tuple[uuid.UUID, bool]]:
        """Return the reviewers on the roster in order, with whether they arbitrate."""
        entries = table(
            "task_reviewer_roster_member",
            column("task_id", Uuid),
            column("reviewer_membership_id", Uuid),
            column("can_arbitrate"),
            column("sort_order"),
        )
        query = (
            select(entries.c.reviewer_membership_id, entries.c.can_arbitrate)
            .where(entries.c.task_id == self.scope.task_id)
            .order_by(entries.c.sort_order)
        )
        async with self.engine.connect() as conn:
            return [(member, bool(arbiter)) for member, arbiter in await conn.execute(query)]


async def write_board(
    engine: AsyncEngine, name: str, *, status: str, published: bool = True, items: int = ITEMS
) -> Board:
    """Write a task in ``status`` with a dataset of ``items`` and, once published, a cycle."""
    scope = await write_scope(engine, f"{name}@example.test", status=status)
    dataset = dataset_row(scope.user_id)
    version = version_row(dataset["id"], scope.user_id)
    batch = batch_row(version["id"], scope.user_id, item_count=items)
    rows = [item_row(batch["id"], source_row_no=number + 1) for number in range(items)]
    cycle = cycle_row(scope, dataset_version_id=version["id"], rejection_reason="")
    async with engine.begin() as conn:
        await write_rows(conn, "dataset", [dataset])
        await write_rows(conn, "dataset_version", [version])
        await write_rows(conn, "dataset_import_batch", [batch])
        await write_rows(conn, "dataset_item", rows)
        if published:
            await write_rows(conn, "task_run_cycle", [cycle])
            await _point(conn, scope.task_id, cycle["id"])
    return Board(engine, scope, version["id"], [row["id"] for row in rows], cycle["id"])
