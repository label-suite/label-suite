"""Writing the next version of a changed draft's dataset: the kept files, then the new (#1200)."""

from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.import_plan import KeptFiles
from app.modules.dataset.prepared_import import PreparedImport
from app.modules.dataset.service.drafts import DatasetDraftService
from app.modules.dataset.service.importing import DatasetImportService, ImportContext
from app.modules.dataset.service.sealing import DatasetSealingService, SealedVersion
from app.modules.dataset.stored_files import StoredFiles

__all__ = ["DatasetReplacementService"]


class DatasetReplacementService:
    """Writes the successor of a version, or a first version, in the caller's transaction.

    Args:
        imports: Reads, stores and writes the new files; the one of the process, so that
            creating tasks and replacing files share its places.
        digest_key: The platform's digest key.
    """

    def __init__(self, imports: DatasetImportService, digest_key: SecretStr) -> None:
        self.imports = imports
        self._drafts = DatasetDraftService(imports, digest_key)
        self._sealing = DatasetSealingService(digest_key)

    async def replace_files(
        self,
        db: AsyncSession,
        kept: KeptFiles,
        prepared: PreparedImport | None,
        stored: StoredFiles | None,
        context: ImportContext,
    ) -> SealedVersion:
        """Write and seal the version made of the kept files and then the new ones.

        Nothing of the version they come from changes. Commits nothing and leaves no draft: a
        failure is the end of the caller's transaction. Kept files are copied with one
        statement each, so do not call it inside ``bulk_write`` when there are any.

        Args:
            db: The caller's session.
            kept: The files that stay; without a version the dataset is new.
            prepared: The new files that passed, or ``None`` when files only go.
            stored: The stored new files; given exactly when ``prepared`` is.
            context: Who does it, for which task and when.

        Returns:
            The sealed version, ready to be bound to the task.

        Raises:
            ValueError: There is neither a version to come from nor a new file.
            DatasetDraftError: The version cannot have a successor, a bug in the caller.
            DatasetNotSealableError: The written rows do not add up.
            sqlalchemy.exc.SQLAlchemyError: Writing failed. The caller rolls back each time.
        """
        if kept.version_id is None:
            if prepared is None or stored is None:
                raise ValueError("a dataset needs a source file")
            return await self.imports.write(db, prepared, stored, kept.dataset_id, context)
        version_id = await self._drafts.open_successor(
            db, kept.version_id, kept.ordinals, prepared, stored, context
        )
        return await self._sealing.seal(db, version_id, context.for_sealing())
