"""Create risk_profiles table with RLS owner + system policies (F5)."""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0011_risk"
down_revision: str | None = "0010_journal"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    json_type = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")
    bind = op.get_bind()

    op.create_table(
        "risk_profiles",
        sa.Column(
            "user_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("model_version", sa.String(length=10), nullable=False, server_default="v1"),
        sa.Column("heatmap", json_type, nullable=False),
        sa.Column("top_windows", json_type, nullable=False),
        sa.Column("metrics", json_type, nullable=False),
        sa.Column("computed_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE risk_profiles ENABLE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE risk_profiles FORCE ROW LEVEL SECURITY;")
        op.execute("DROP POLICY IF EXISTS risk_profiles_owner_policy ON risk_profiles;")
        op.execute(
            """
            CREATE POLICY risk_profiles_owner_policy ON risk_profiles
            USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
            WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
            """
        )
        op.execute("DROP POLICY IF EXISTS risk_profiles_system_policy ON risk_profiles;")
        op.execute(
            """
            CREATE POLICY risk_profiles_system_policy ON risk_profiles
            USING (current_setting('app.system_task', true) = 'on')
            WITH CHECK (current_setting('app.system_task', true) = 'on');
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP POLICY IF EXISTS risk_profiles_system_policy ON risk_profiles;")
        op.execute("DROP POLICY IF EXISTS risk_profiles_owner_policy ON risk_profiles;")
        op.execute("ALTER TABLE risk_profiles NO FORCE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE risk_profiles DISABLE ROW LEVEL SECURITY;")

    op.drop_table("risk_profiles")
