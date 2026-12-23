"""Add users.timezone, user_settings table with RLS, and backfill IST buckets (P0 §2.1)."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003_user_settings"
down_revision: str | None = "0002_security_rls"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _ist_bucket(epoch_ms: int) -> str:
    dt = datetime.fromtimestamp(epoch_ms / 1000.0, tz=ZoneInfo("Asia/Kolkata"))
    hour = dt.hour
    if 6 <= hour < 12:
        return "Morning"
    if 12 <= hour < 17:
        return "Afternoon"
    if 17 <= hour < 22:
        return "Evening"
    return "Late Night"


def upgrade() -> None:
    json_type = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")
    bind = op.get_bind()

    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(
            sa.Column(
                "timezone",
                sa.String(length=64),
                nullable=False,
                server_default="Asia/Kolkata",
            )
        )

    op.create_table(
        "user_settings",
        sa.Column(
            "user_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("prefs", json_type, nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )

    # Retroactively recompute existing laps using Asia/Kolkata (fixes old UTC bucketing).
    laps_table = sa.table(
        "detox_laps",
        sa.column("id", sa.Uuid(as_uuid=True)),
        sa.column("relapsed_at_ms", sa.BigInteger()),
        sa.column("time_of_day_bucket", sa.String(length=20)),
    )
    rows = bind.execute(sa.select(laps_table.c.id, laps_table.c.relapsed_at_ms)).fetchall()
    for row_id, relapsed_at_ms in rows:
        if relapsed_at_ms is not None:
            bind.execute(
                laps_table.update()
                .where(laps_table.c.id == row_id)
                .values(time_of_day_bucket=_ist_bucket(int(relapsed_at_ms)))
            )

    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE user_settings ENABLE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE user_settings FORCE ROW LEVEL SECURITY;")
        op.execute("DROP POLICY IF EXISTS user_settings_owner_policy ON user_settings;")
        op.execute(
            """
            CREATE POLICY user_settings_owner_policy ON user_settings
            USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
            WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP POLICY IF EXISTS user_settings_owner_policy ON user_settings;")
        op.execute("ALTER TABLE user_settings NO FORCE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE user_settings DISABLE ROW LEVEL SECURITY;")

    op.drop_table("user_settings")
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("timezone")
