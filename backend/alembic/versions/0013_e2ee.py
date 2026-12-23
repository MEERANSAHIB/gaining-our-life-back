"""Create user_keys table with RLS owner policy for E2EE journal notes (F10)."""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0013_e2ee"
down_revision: str | None = "0012_coach_memory"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    json_type = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")
    bind = op.get_bind()

    op.create_table(
        "user_keys",
        sa.Column(
            "user_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("wrapped_dek", sa.Text(), nullable=False),
        sa.Column("salt", sa.String(length=128), nullable=False),
        sa.Column("kdf", sa.String(length=32), nullable=False, server_default="PBKDF2-SHA256"),
        sa.Column("kdf_params", json_type, nullable=False),
        sa.Column("recovery_wrapped_dek", sa.Text(), nullable=False),
        sa.Column("check_blob", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("rotated_at", sa.DateTime(timezone=True), nullable=True),
    )

    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE user_keys ENABLE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE user_keys FORCE ROW LEVEL SECURITY;")
        op.execute("DROP POLICY IF EXISTS user_keys_owner_policy ON user_keys;")
        op.execute(
            """
            CREATE POLICY user_keys_owner_policy ON user_keys
            USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
            WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP POLICY IF EXISTS user_keys_owner_policy ON user_keys;")
        op.execute("ALTER TABLE user_keys NO FORCE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE user_keys DISABLE ROW LEVEL SECURITY;")

    op.drop_table("user_keys")
