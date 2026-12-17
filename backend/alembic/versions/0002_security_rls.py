"""Enable PostgreSQL Row-Level Security (RLS) on all user-owned tables (L08)."""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0002_security_rls"
down_revision: str | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OWNED_TABLES = [
    "detox_timers",
    "detox_laps",
    "ai_coach_reports",
    "usage_events",
    "background_jobs",
]


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    for table in OWNED_TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY;")
        op.execute(f"DROP POLICY IF EXISTS {table}_owner_policy ON {table};")
        op.execute(
            f"""
            CREATE POLICY {table}_owner_policy ON {table}
            USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
            WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    for table in OWNED_TABLES:
        op.execute(f"DROP POLICY IF EXISTS {table}_owner_policy ON {table};")
        op.execute(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY;")
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY;")
