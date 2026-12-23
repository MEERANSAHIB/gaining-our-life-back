"""Create urge_events table with RLS and add detox_laps.client_event_id (P0 §2.2)."""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_urge_events"
down_revision: str | None = "0003_user_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()

    op.create_table(
        "urge_events",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("at_ms", sa.BigInteger(), nullable=False),
        sa.Column("source", sa.String(length=20), nullable=False, server_default="manual"),
        sa.Column("outcome", sa.String(length=20), nullable=False, server_default="defeated"),
        sa.Column("package", sa.String(length=120), nullable=True),
        sa.Column("client_event_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint("client_event_id", name="uq_urge_events_client_event_id"),
    )
    op.create_index("ix_urge_events_user_id", "urge_events", ["user_id"])
    op.create_index("ix_urge_events_user_at_ms", "urge_events", ["user_id", "at_ms"])

    with op.batch_alter_table("detox_laps") as batch_op:
        batch_op.add_column(sa.Column("client_event_id", sa.Uuid(as_uuid=True), nullable=True))
        batch_op.create_unique_constraint(
            "uq_detox_laps_user_client_event_id",
            ["user_id", "client_event_id"],
        )

    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE urge_events ENABLE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE urge_events FORCE ROW LEVEL SECURITY;")
        op.execute("DROP POLICY IF EXISTS urge_events_owner_policy ON urge_events;")
        op.execute(
            """
            CREATE POLICY urge_events_owner_policy ON urge_events
            USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
            WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP POLICY IF EXISTS urge_events_owner_policy ON urge_events;")
        op.execute("ALTER TABLE urge_events NO FORCE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE urge_events DISABLE ROW LEVEL SECURITY;")

    with op.batch_alter_table("detox_laps") as batch_op:
        batch_op.drop_constraint("uq_detox_laps_user_client_event_id", type_="unique")
        batch_op.drop_column("client_event_id")

    op.drop_index("ix_urge_events_user_at_ms", table_name="urge_events")
    op.drop_index("ix_urge_events_user_id", table_name="urge_events")
    op.drop_table("urge_events")
