"""Create push_devices and scheduled_notifications with owner + system RLS policies (F4)."""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0007_push"
down_revision: str | None = "0005_screen_time"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    json_type = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")
    bind = op.get_bind()

    op.create_table(
        "push_devices",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("platform", sa.String(length=10), nullable=False),
        sa.Column("token", sa.Text(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column(
            "last_seen_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint("user_id", "token", name="uq_push_devices_user_token"),
    )
    op.create_index("ix_push_devices_user_id", "push_devices", ["user_id"])
    op.create_index("ix_push_devices_user_enabled", "push_devices", ["user_id", "enabled"])

    op.create_table(
        "scheduled_notifications",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(length=30), nullable=False),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("payload", json_type, nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("error", sa.String(length=200), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.create_index("ix_scheduled_notifications_user_id", "scheduled_notifications", ["user_id"])
    op.create_index(
        "ix_scheduled_notifications_user_sent", "scheduled_notifications", ["user_id", "sent_at"]
    )
    if bind.dialect.name == "postgresql":
        op.execute(
            "CREATE INDEX ix_scheduled_notifications_due_unsent "
            "ON scheduled_notifications (due_at) WHERE sent_at IS NULL;"
        )
        for table in ("push_devices", "scheduled_notifications"):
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
            op.execute(f"DROP POLICY IF EXISTS {table}_system_policy ON {table};")
            op.execute(
                f"""
                CREATE POLICY {table}_system_policy ON {table}
                USING (current_setting('app.system_task', true) = 'on')
                WITH CHECK (current_setting('app.system_task', true) = 'on');
                """
            )
    else:
        op.create_index(
            "ix_scheduled_notifications_due_unsent", "scheduled_notifications", ["due_at"]
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        for table in ("scheduled_notifications", "push_devices"):
            op.execute(f"DROP POLICY IF EXISTS {table}_system_policy ON {table};")
            op.execute(f"DROP POLICY IF EXISTS {table}_owner_policy ON {table};")
            op.execute(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY;")
            op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY;")

    op.drop_table("scheduled_notifications")
    op.drop_table("push_devices")
