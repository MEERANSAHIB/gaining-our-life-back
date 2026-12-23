"""Create share_links table with RLS owner policy (F11)."""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0009_share_links"
down_revision: str | None = "0008_squads"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    json_type = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")
    bind = op.get_bind()

    op.create_table(
        "share_links",
        sa.Column("token", sa.String(length=12), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("snapshot", json_type, nullable=False),
        sa.Column("png", sa.LargeBinary(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_share_links_user_id", "share_links", ["user_id"])

    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE share_links ENABLE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE share_links FORCE ROW LEVEL SECURITY;")
        op.execute("DROP POLICY IF EXISTS share_links_owner_policy ON share_links;")
        op.execute(
            """
            CREATE POLICY share_links_owner_policy ON share_links
            USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
            WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
            """
        )
        op.execute("DROP POLICY IF EXISTS share_links_system_policy ON share_links;")
        op.execute(
            """
            CREATE POLICY share_links_system_policy ON share_links
            USING (current_setting('app.system_task', true) = 'on')
            WITH CHECK (current_setting('app.system_task', true) = 'on');
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP POLICY IF EXISTS share_links_system_policy ON share_links;")
        op.execute("DROP POLICY IF EXISTS share_links_owner_policy ON share_links;")
        op.execute("ALTER TABLE share_links NO FORCE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE share_links DISABLE ROW LEVEL SECURITY;")

    op.drop_table("share_links")
