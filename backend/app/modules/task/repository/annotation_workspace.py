"""What the annotation workspace reads on its own (repository layer; B1, B5).

The instructions of a run, and of those only the ones for annotators: the reviewers' and the list
of files are columns of the same row and are never selected here.
"""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

__all__ = ["AnnotationWorkspaceRepository"]


class AnnotationWorkspaceRepository:
    """Reads for the workspace; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def annotator_guideline(self, run_id: uuid.UUID) -> str:
        """Return the instructions for annotators the run was published with."""
        raise NotImplementedError
