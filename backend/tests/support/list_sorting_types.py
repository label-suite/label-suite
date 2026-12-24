"""What mypy has to refuse about sorting (#1370, D4); nothing runs this.

``mypy --strict app tests/support`` fails when one of the errors is not there any more, because
its comment is unused then.
"""

from app.core.list_sorting import SortColumn, SortKey
from app.core.text_order import exact_key, sample_id_key, text_key

name = SortColumn[str](text_key)
sample = SortColumn[str](sample_id_key)
exact = SortKey[str](exact_key)
plain_column = SortColumn[str](lambda row: row)  # type: ignore[arg-type,return-value]
plain_tie = SortKey[str](str.casefold)  # type: ignore[arg-type]
