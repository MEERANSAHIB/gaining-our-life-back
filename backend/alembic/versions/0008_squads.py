"""Create squads, squad_members, and squad_events tables with RLS policies (F3)."""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0008_squads"
down_revision: str | None = "0007_push"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    json_type = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")
    bind = op.get_bind()

    op.create_table(
        "squads",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column("name", sa.String(length=40), nullable=False),
        sa.Column("invite_code", sa.String(length=6), nullable=False),
        sa.Column(
            "created_by",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("timezone", sa.String(length=64), nullable=False, server_default="Asia/Kolkata"),
        sa.Column("streak_days", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("streak_updated_on", sa.Date(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint("invite_code", name="uq_squads_invite_code"),
    )
    op.create_index("ix_squads_invite_code", "squads", ["invite_code"], unique=True)

    op.create_table(
        "squad_members",
        sa.Column(
            "squad_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("squads.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "user_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("role", sa.String(length=10), nullable=False, server_default="member"),
        sa.Column("share_level", sa.String(length=20), nullable=False, server_default="time"),
        sa.Column(
            "joined_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("muted_until", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_squad_members_user_id", "squad_members", ["user_id"])

    op.create_table(
        "squad_events",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "squad_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("squads.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "actor_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "target_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("payload", json_type, nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.create_index("ix_squad_events_squad_id", "squad_events", ["squad_id"])
    op.create_index("ix_squad_events_squad_created", "squad_events", ["squad_id", "created_at"])

    if bind.dialect.name == "postgresql":
        for table in ("squads", "squad_members", "squad_events"):
            op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY;")
            op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY;")
            op.execute(f"DROP POLICY IF EXISTS {table}_system_policy ON {table};")
            op.execute(
                f"""
                CREATE POLICY {table}_system_policy ON {table}
                USING (current_setting('app.system_task', true) = 'on')
                WITH CHECK (current_setting('app.system_task', true) = 'on');
                """
            )
        op.execute("DROP POLICY IF EXISTS squad_members_owner_policy ON squad_members;")
        op.execute(
            """
            CREATE POLICY squad_members_owner_policy ON squad_members
            USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
            WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP POLICY IF EXISTS squad_members_owner_policy ON squad_members;")
        for table in ("squad_events", "squad_members", "squads"):
            op.execute(f"DROP POLICY IF EXISTS {table}_system_policy ON {table};")
            op.execute(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY;")
            op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY;")

    op.drop_table("squad_events")
    op.drop_table("squad_members")
    op.drop_table("squads")
