"""Unit tests for registering request models as OpenAPI components (design D11).

An endpoint that reads its own body declares no ``Body`` parameter, so FastAPI never
collects its model; ``register_component_models`` adds such models to the components.
"""

import pytest
from fastapi import FastAPI

from app.core.openapi import (
    ComponentNameCollisionError,
    install_openapi,
    register_component_models,
)
from app.core.schemas import ApiResponse, RequestModel, ResponseModel


class Task(ResponseModel):
    """A test-only resource."""

    task_name: str


class ComponentInner(RequestModel):
    """A test-only nested request model."""

    inner_value: str


class ComponentOuter(RequestModel):
    """A test-only request model an endpoint reads itself."""

    outer_name: str
    inner_part: ComponentInner | None


def _probe_app() -> FastAPI:
    app = FastAPI()

    @app.get("/component-probes")
    def probe() -> ApiResponse[Task]: ...

    install_openapi(app)
    return app


def test_registered_models_become_camel_case_components_with_nested_refs() -> None:
    app = _probe_app()
    register_component_models(app, [ComponentOuter])

    components = app.openapi()["components"]["schemas"]

    outer = components["ComponentOuter"]
    assert set(outer["properties"]) == {"outerName", "innerPart"}
    assert outer["additionalProperties"] is False
    assert {"$ref": "#/components/schemas/ComponentInner"} in outer["properties"]["innerPart"][
        "anyOf"
    ]
    assert set(components["ComponentInner"]["properties"]) == {"innerValue"}
    assert "$defs" not in outer


def test_a_registered_name_clash_raises_and_an_equal_one_is_skipped() -> None:
    class Task(RequestModel):  # same name as the response component, other content
        """A clashing stand-in."""

        other: int

    clashing = _probe_app()
    register_component_models(clashing, [Task])
    with pytest.raises(ComponentNameCollisionError) as caught:
        clashing.openapi()
    assert "Task" in str(caught.value)
    assert clashing.openapi_schema is None

    twice = _probe_app()
    register_component_models(twice, [ComponentOuter])
    register_component_models(twice, [ComponentOuter, ComponentInner])
    assert set(twice.openapi()["components"]["schemas"]) >= {"ComponentOuter", "ComponentInner"}


def test_registering_nothing_leaves_the_document_unchanged() -> None:
    plain = _probe_app()
    empty = _probe_app()
    register_component_models(empty, [])

    assert empty.openapi() == plain.openapi()
