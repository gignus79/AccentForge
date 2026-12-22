"""Conversation scenarios (PRD §5.3), loaded from config/scenarios.toml."""

from __future__ import annotations

import tomllib
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, ConfigDict

from engine.core.config import ENGINE_ROOT, Accent
from engine.core.drill_sentences import Level

DEFAULT_SCENARIOS_FILE = ENGINE_ROOT / "config" / "scenarios.toml"


class _Frozen(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class Scenario(_Frozen):
    id: str
    title_it: str
    description_it: str
    partner_it: str
    level: Level
    icon: str
    persona: str
    goal: str
    opening: dict[Accent, str]


class CustomScenario(_Frozen):
    title_it: str
    level: Level
    persona: str
    goal: str


class ScenarioCatalog(_Frozen):
    scenario: list[Scenario]
    custom: CustomScenario

    def get(self, scenario_id: str) -> Scenario | None:
        return next((s for s in self.scenario if s.id == scenario_id), None)


class ScenarioInfo(BaseModel):
    """What the UI needs to list a scenario (the prompt parts stay in the engine)."""

    id: str
    title_it: str
    description_it: str
    partner_it: str
    level: Level
    icon: str


def load_scenarios(path: Path | None = None) -> ScenarioCatalog:
    with (path or DEFAULT_SCENARIOS_FILE).open("rb") as f:
        return ScenarioCatalog.model_validate(tomllib.load(f))


@lru_cache(maxsize=1)
def default_scenarios() -> ScenarioCatalog:
    return load_scenarios()


def scenario_info(s: Scenario) -> ScenarioInfo:
    return ScenarioInfo(
        id=s.id,
        title_it=s.title_it,
        description_it=s.description_it,
        partner_it=s.partner_it,
        level=s.level,
        icon=s.icon,
    )
