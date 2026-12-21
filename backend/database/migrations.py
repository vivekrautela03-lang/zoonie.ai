from __future__ import annotations

import json
from sqlalchemy import text
from backend.database.engine import engine, init_db, SessionLocal
from backend.database.models import AppSetting, SchemaMigration

MIGRATIONS: list[tuple[str, str, str | None]] = [
    ("001_initial_schema", "Create all 14 core ZOONIE tables with UUIDs, indexes, and foreign keys", None),
    ("002_default_app_settings", "Seed offline-first default application settings", None),
]


def run_migrations() -> list[str]:
    init_db()
    applied_now: list[str] = []
    with SessionLocal() as db:
        existing = {row.version for row in db.query(SchemaMigration).all()}
        for version, desc, sql in MIGRATIONS:
            if version in existing:
                continue
            if sql:
                db.execute(text(sql))
            if version == "002_default_app_settings":
                defaults = {
                    "network": {"offline_mode": True, "allow_model_downloads": True, "allow_external": False},
                    "app": {"version": "1.0.0", "name": "ZOONIE", "tagline": "YOUR OFFLINE AI ASSISTANT"},
                }
                for key, val in defaults.items():
                    if not db.query(AppSetting).filter_by(key=key).first():
                        db.add(AppSetting(key=key, value_json=json.dumps(val)))
            db.add(SchemaMigration(version=version, description=desc))
            applied_now.append(version)
        db.commit()
    return applied_now
