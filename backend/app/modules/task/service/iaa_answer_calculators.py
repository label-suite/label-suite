"""The five measures of agreement over the answers of a round (iaa-computing design §元件).

Each one reads the valid answers page by page, turns them into what its accumulator takes and
adds them up. What an entry looks like, which labels and dimensions there are and when two entries
are the same is asked of the modules that check answers, so no rule is written twice. Which output
type takes which measure stands in ``output_types.json`` alone (Hard Rule 5).

Only the answers, the frozen settings and the lengths of public texts are read. A failure is a
code and nothing is logged here (Hard Rule 6).
"""

from collections import defaultdict
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Literal, Protocol

from sqlalchemy.orm import Session

from app.modules.task.answer_formats import Presentation
from app.modules.task.answer_settings import answer_rules
from app.modules.task.answer_values import answer_entries, dimension_names, merge_key
from app.modules.task.iaa_calculation import (
    IaaCalculator,
    IaaOutcome,
    IaaRequest,
    IaaTarget,
    PermanentIaaError,
)
from app.modules.task.iaa_measures import (
    MAX_CELLS,
    DimensionIcc,
    EntryF1,
    LabelSetAlpha,
    MeasureResult,
    NominalAlpha,
    TargetResult,
    UnitizingAlpha,
    settle,
    stored,
)
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OutputTypeCatalog
from app.modules.task.service.iaa_answer_source import AnswerPage, RoundAnswers
from app.modules.task.service.iaa_text_lengths import IaaTextLengths
from app.modules.task.task_settings_rules import StoredSettings
from app.modules.task.workspace_settings import WorkspaceOutput

__all__ = ["ANSWER_OUT_OF_TEXT", "answer_calculators"]

ANSWER_OUT_OF_TEXT = "answer_out_of_text"
"""The failure code of a round with a stored place that its text does not have."""


class _Reading(Protocol):
    """One measure being fed with the answers of a round."""

    def add(self, page: AnswerPage) -> None:
        """Add the valid values of some items."""

    def result(self) -> MeasureResult:
        """Return what they add up to."""


type _Start = Callable[[Session, IaaRequest, int], _Reading]


class _Entries:
    """A measure that takes something made from the entries of each value.

    Args:
        measure: The accumulator.
        presentation: The shape of the values.
        made: Makes what the accumulator takes from the entries of one value.
    """

    def __init__(
        self,
        measure: NominalAlpha | LabelSetAlpha | DimensionIcc | EntryF1,
        presentation: Presentation,
        made: Callable[[list[Any]], Any],
    ) -> None:
        self._measure = measure
        self._presentation = presentation
        self._made = made

    def add(self, page: AnswerPage) -> None:
        for _, answers in page.answers:
            self._measure.add(
                {
                    person: self._made(answer_entries(self._presentation, value))
                    for person, value in answers.items()
                }
            )

    def result(self) -> MeasureResult:
        return self._measure.result()


class _Sequences:
    """The unitizing Alpha: every input and every turn of a dialogue is a text of its own.

    The texts of an item nobody marked are added as one, which changes no value: what is not
    marked only counts by its length. A dialogue may have very many turns.
    """

    def __init__(self, db: Session, request: IaaRequest, limit: int) -> None:
        self._measure = UnitizingAlpha(limit=limit)
        self._lengths = IaaTextLengths(db, _settings(request.config))

    def add(self, page: AnswerPage) -> None:
        lengths = self._lengths.of(page.item_ids)
        for item, answers in page.answers:
            marked = {
                person: _by_text(answer_entries("spans", value), lengths[item])
                for person, value in answers.items()
            }
            rest = sum(lengths[item])
            for index in sorted(set().union(*marked.values())):
                length = lengths[item][index]
                rest -= length
                self._measure.add(length, {who: own.get(index, ()) for who, own in marked.items()})
            self._measure.add(rest, dict.fromkeys(marked, ()))

    def result(self) -> MeasureResult:
        return self._measure.result()


def _by_text(
    entries: Sequence[Mapping[str, Any]], lengths: Sequence[int]
) -> dict[int, list[tuple[int, int, str]]]:
    """Return the spans of one annotator in order, by the place of their text from 0.

    Raises:
        PermanentIaaError: A span is outside the texts. Nothing is left out for it: an answer
            that does not fit its item means that either was changed.
    """
    texts: defaultdict[int, list[tuple[int, int, str]]] = defaultdict(list)
    for span in entries:
        # A segment is counted from 0 and an utterance from 1 (``answer_values``).
        index = span["utterance"] - 1 if "utterance" in span else span.get("segment", 0)
        if index >= len(lengths) or span["end"] > lengths[index]:
            raise PermanentIaaError(ANSWER_OUT_OF_TEXT)
        texts[index].append((span["start"], span["end"], span["label"]))
    return {index: sorted(spans) for index, spans in texts.items()}


def _settings(config: Mapping[str, Any]) -> StoredSettings:
    """Return frozen settings; only their payload says what an item looks like."""
    return StoredSettings.from_payload(
        name="",
        sampling_value=0,
        payload=config,
        agreement_overrides={},
        reset_setting_keys=(),
    )


def _one_label(_: Session, __: IaaRequest, limit: int) -> _Reading:
    return _Entries(NominalAlpha(limit=limit), "labels", lambda entries: tuple(entries[0]))


def _dimensions(_: Session, request: IaaRequest, limit: int) -> _Reading:
    own = {
        "outputs": [request.output_key],
        "output_configs": {request.output_key: request.output_config},
    }
    measure = DimensionIcc(dimension_names(own)[request.output_key], limit=limit)
    return _Entries(
        measure, "scores", lambda entries: {each["dimension"]: each["value"] for each in entries}
    )


def _label_set(types: OutputTypeCatalog) -> _Start:
    def start(_: Session, request: IaaRequest, limit: int) -> _Reading:
        key = request.output_key
        declared = WorkspaceOutput(
            entry=OUTPUT_SETTINGS_CATALOG.declaration(key),
            settings=request.output_config,
            allows_bypass=False,
        )
        options = answer_rules([declared], types, OUTPUT_SETTINGS_CATALOG).outputs[key].options
        measure = LabelSetAlpha(options, limit=limit)
        return _Entries(measure, "labels", lambda entries: frozenset(map(tuple, entries)))

    return start


def _merged_entries(types: OutputTypeCatalog) -> _Start:
    def start(_: Session, request: IaaRequest, limit: int) -> _Reading:
        shape = types.answer_format(request.output_key).presentation
        return _Entries(
            EntryF1(limit=limit),
            shape,
            lambda entries: {merge_key(shape, entry) for entry in entries},
        )

    return start


@dataclass
class _AnswerCalculator:
    """One measure as the computation of a round uses it."""

    algorithm_version: str
    start: _Start
    limit: int

    def calculate(self, db: Session, request: IaaRequest) -> IaaOutcome:
        """Compute one output type of one round from the answers that were submitted.

        Raises:
            PermanentIaaError: The pairs of annotators need too much memory, or a stored answer
                does not fit its item.
            sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
        """
        source = RoundAnswers(
            db,
            request.round.task_run_id,
            output_key=request.output_key,
            config_version_id=request.round.config_version_id,
            algorithm_version=self.algorithm_version,
        )
        reading = self.start(db, request, self.limit)
        for page in source.pages():
            reading.add(page)
        result = settle(
            reading.result(),
            annotator_count=source.annotator_count,
            item_count=source.item_count,
            shared_items=source.shared_items,
        )
        return IaaOutcome(
            value=None if result.value is None else stored(result.value),
            uncomputable_reason=result.reason,
            input_digest=source.digest(),
            std=result.std,
            annotator_count=source.annotator_count,
            item_count=source.item_count,
            targets=tuple(_target(each) for each in result.targets),
        )


def _target(result: TargetResult) -> IaaTarget:
    value = None if result.value is None else stored(result.value)
    label = result.target if isinstance(result.target, tuple) else None
    missing: Literal["excluded", "uncomputable"] = "excluded" if result.excluded else "uncomputable"
    return IaaTarget(
        status=missing if value is None else "computed",
        value=value,
        uncomputable_reason=result.reason,
        path=label,
        dimension=None if label is not None else str(result.target),
        positive_count=result.positive_count,
    )


def answer_calculators(
    types: OutputTypeCatalog, *, limit: int = MAX_CELLS
) -> Mapping[str, IaaCalculator]:
    """Return the implementations by the name ``output_types.json`` uses.

    Args:
        types: The registered output types, for the shape of their answers.
        limit: The most counts of pairs one measure may need.
    """
    starts: Mapping[str, tuple[str, _Start]] = {
        "nominal_alpha": ("nominal-alpha/1", _one_label),
        "label_set_alpha": ("label-set-alpha/1", _label_set(types)),
        "dimension_icc": ("icc-2-1-henderson/1", _dimensions),
        "entry_f1": ("pairwise-entry-f1/1", _merged_entries(types)),
        "unitizing_alpha": ("u-alpha/1", _Sequences),
    }
    return {
        name: _AnswerCalculator(version, start, limit) for name, (version, start) in starts.items()
    }
