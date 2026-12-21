"""Persistence of user settings: one row per changed key in the `settings` table."""

from __future__ import annotations

import json

from sqlmodel import select

from engine.core.app_config import UserDefaults, UserLimits
from engine.core.user_settings import UserSettings, UserSettingsUpdate, defaults, validate
from engine.db.database import Database
from engine.db.models import Setting


def load_settings(db: Database, d: UserDefaults) -> UserSettings:
    data = defaults(d).model_dump()
    with db.session() as s:
        for row in s.exec(select(Setting)):
            if row.key in data:
                data[row.key] = json.loads(row.value_json)
    return UserSettings.model_validate(data)


def update_settings(
    db: Database, update: UserSettingsUpdate, d: UserDefaults, limits: UserLimits
) -> UserSettings:
    changes = update.model_dump(exclude_unset=True)
    merged = UserSettings.model_validate({**load_settings(db, d).model_dump(), **changes})
    if "tts_voice" in changes:  # a partial voice map updates only the accents it names
        merged.tts_voice = {**load_settings(db, d).tts_voice, **(update.tts_voice or {})}
    validate(merged, limits)
    with db.session() as s:
        for key in changes:
            value = json.dumps(getattr(merged, key))
            row = s.get(Setting, key)
            if row is None:
                s.add(Setting(key=key, value_json=value))
            else:
                row.value_json = value
                s.add(row)
        s.commit()
    return merged
