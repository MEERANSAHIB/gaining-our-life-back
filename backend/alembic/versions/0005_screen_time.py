"""Add screen_time_daily table with RLS and detox_laps.source column (F1)."""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005_screen_time"
down_revision: str | None = "0004_urge_events"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()

    op.create_table(
        "screen_time_daily",
        sa.Column(
            "user_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("package", sa.String(length=120), primary_key=True),
        sa.Column("foreground_ms", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("opens", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint("foreground_ms >= 0", name="ck_screen_time_daily_fg_nonneg"),
        sa.CheckConstraint("opens >= 0", name="ck_screen_time_daily_opens_nonneg"),
    )

    with op.batch_alter_table("detox_laps") as batch_op:
        batch_op.add_column(
            sa.Column(
                "source",
                sa.String(length=20),
                nullable=False,
                server_default="manual",
            )
        )

    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE screen_time_daily ENABLE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE screen_time_daily FORCE ROW LEVEL SECURITY;")
        op.execute("DROP POLICY IF EXISTS screen_time_daily_owner_policy ON screen_time_daily;")
        op.execute(
            """
            CREATE POLICY screen_time_daily_owner_policy ON screen_time_daily
            USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
            WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP POLICY IF EXISTS screen_time_daily_owner_policy ON screen_time_daily;")
        op.execute("ALTER TABLE screen_time_daily NO FORCE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE screen_time_daily DISABLE ROW LEVEL SECURITY;")

    with op.batch_alter_table("detox_laps") as batch_op:
        batch_op.drop_column("source")

    op.drop_table("screen_time_daily")
