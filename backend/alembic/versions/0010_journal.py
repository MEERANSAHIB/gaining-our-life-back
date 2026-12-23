"""Create journal_entries table with RLS owner policy (F7)."""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0010_journal"
down_revision: str | None = "0009_share_links"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    json_type = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")
    bind = op.get_bind()

    op.create_table(
        "journal_entries",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("mood", sa.SmallInteger(), nullable=False),
        sa.Column("energy", sa.SmallInteger(), nullable=True),
        sa.Column("sleep_hours", sa.Numeric(precision=3, scale=1), nullable=True),
        sa.Column("tags", json_type, nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("note_ciphertext", sa.Text(), nullable=True),
        sa.Column("sentiment", sa.Numeric(precision=3, scale=2), nullable=True),
        sa.Column("emotions", json_type, nullable=True),
        sa.Column("analysed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("user_id", "day", name="uq_journal_entries_user_day"),
        sa.CheckConstraint("mood >= 1 AND mood <= 5", name="ck_journal_mood_range"),
        sa.CheckConstraint(
            "energy IS NULL OR (energy >= 1 AND energy <= 5)", name="ck_journal_energy_range"
        ),
    )
    op.create_index("ix_journal_entries_user_id", "journal_entries", ["user_id"])

    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE journal_entries FORCE ROW LEVEL SECURITY;")
        op.execute("DROP POLICY IF EXISTS journal_entries_owner_policy ON journal_entries;")
        op.execute(
            """
            CREATE POLICY journal_entries_owner_policy ON journal_entries
            USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
            WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP POLICY IF EXISTS journal_entries_owner_policy ON journal_entries;")
        op.execute("ALTER TABLE journal_entries NO FORCE ROW LEVEL SECURITY;")
        op.execute("ALTER TABLE journal_entries DISABLE ROW LEVEL SECURITY;")

    op.drop_table("journal_entries")
