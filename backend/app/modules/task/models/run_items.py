"""ORM model of a public item placed in a run (``task_run_item``)."""

import uuid

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base

__all__ = ["TaskRunItem"]


class TaskRunItem(Base):
    """One public dataset item of a run, in list order.

    ``task_run_cycle_id`` repeats the run's cycle on purpose: with it, the unique key
    ``(task_run_cycle_id, dataset_item_id)`` keeps a dry run and the official run of one
    cycle from selecting the same item, which no constraint across two tables can do. The
    composite foreign key to ``task_run(id, task_run_cycle_id)`` keeps that copy equal to
    the run's cycle. Deleting a run deletes its items; an item that is in a run cannot be
    deleted from its dataset. The foreign key to ``dataset_item`` uses ``use_alter`` for the
    reason given at ``Task.dataset_version_id``.
    """

    __tablename__ = "task_run_item"
    __table_args__ = (
        UniqueConstraint(
            "task_run_cycle_id",
            "dataset_item_id",
            name="uq_task_run_item_cycle_id_dataset_item_id",
        ),
        UniqueConstraint(
            "task_run_id", "list_position", name="uq_task_run_item_run_id_list_position"
        ),
        ForeignKeyConstraint(
            ["task_run_id", "task_run_cycle_id"],
            ["task_run.id", "task_run.task_run_cycle_id"],
            name="fk_task_run_item_task_run_cycle",
            ondelete="CASCADE",
        ),
        CheckConstraint("list_position >= 1", name="list_position_positive"),
        # Deleting an item of a dataset looks for the runs that hold it.
        Index("ix_task_run_item_dataset_item_id", "dataset_item_id"),
        {"comment": "Public dataset items of a run, in order; one item per cycle at most."},
    )

    task_run_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("task_run.id", ondelete="CASCADE", name="fk_task_run_item_task_run_id_task_run"),
        primary_key=True,
        comment="Run the item belongs to.",
    )
    dataset_item_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "dataset_item.id",
            ondelete="RESTRICT",
            name="fk_task_run_item_dataset_item_id_dataset_item",
            use_alter=True,
        ),
        primary_key=True,
        comment="Public dataset item placed in the run.",
    )
    task_run_cycle_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        comment="Cycle of the parent run, repeated so one cycle never selects an item twice.",
    )
    list_position: Mapped[int] = mapped_column(
        Integer, comment="Position of the item in the run's list; starts at 1."
    )
