"""Initial schema for Gaining Our Life Back (L03)."""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001_initial_schema"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    triggers_type = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")
    json_type = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")

    op.create_table(
        "users",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=True),
        sa.Column("google_sub", sa.String(length=255), nullable=True),
        sa.Column("display_name", sa.String(length=120), nullable=False),
        sa.Column("avatar_url", sa.String(length=500), nullable=True),
        sa.Column("plan", sa.String(length=20), nullable=False, server_default="free"),
        sa.Column("role", sa.String(length=20), nullable=False, server_default="user"),
        sa.Column("theme_mode", sa.String(length=10), nullable=False, server_default="auto"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("email", name="uq_users_email"),
        sa.UniqueConstraint("google_sub", name="uq_users_google_sub"),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)

    op.create_table(
        "refresh_tokens",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column("user_id", sa.Uuid(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("token_hash", sa.String(length=128), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("token_hash", name="uq_refresh_tokens_token_hash"),
    )
    op.create_index("ix_refresh_tokens_user_id", "refresh_tokens", ["user_id"])
    op.create_index("ix_refresh_tokens_user_expires", "refresh_tokens", ["user_id", "expires_at"])

    op.create_table(
        "detox_timers",
        sa.Column("user_id", sa.Uuid(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("is_running", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("current_lap_start_ms", sa.BigInteger(), nullable=True),
        sa.Column("accumulated_ms", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("streak_initial_start_ms", sa.BigInteger(), nullable=True),
        sa.Column("urges_defeated", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )

    op.create_table(
        "detox_laps",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column("user_id", sa.Uuid(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("duration_ms", sa.BigInteger(), nullable=False),
        sa.Column("hours_avoided", sa.Numeric(precision=10, scale=2), nullable=False),
        sa.Column("started_at_ms", sa.BigInteger(), nullable=False),
        sa.Column("relapsed_at_ms", sa.BigInteger(), nullable=False),
        sa.Column("time_of_day_bucket", sa.String(length=20), nullable=False),
        sa.Column("platform", sa.String(length=60), nullable=False),
        sa.Column("triggers", triggers_type, nullable=False),
        sa.Column("what_happened_before", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("feeling_before", sa.String(length=40), nullable=False),
        sa.Column("feeling_before_note", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("feeling_after", sa.String(length=40), nullable=False),
        sa.Column("feeling_after_note", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("relapse_duration", sa.String(length=20), nullable=False, server_default=""),
        sa.Column("next_time_plan", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("duration_ms >= 0", name="ck_detox_laps_duration_nonneg"),
        sa.CheckConstraint("hours_avoided >= 0", name="ck_detox_laps_hours_nonneg"),
        sa.UniqueConstraint("user_id", "relapsed_at_ms", name="uq_detox_laps_user_relapsed_ms"),
    )
    op.create_index("ix_detox_laps_user_id", "detox_laps", ["user_id"])
    op.create_index("ix_detox_laps_user_relapsed", "detox_laps", ["user_id", "relapsed_at_ms"])
    op.create_index("ix_detox_laps_user_bucket", "detox_laps", ["user_id", "time_of_day_bucket"])

    op.create_table(
        "ai_coach_reports",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column("user_id", sa.Uuid(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("feature", sa.String(length=40), nullable=False),
        sa.Column("prompt_version", sa.String(length=20), nullable=False),
        sa.Column("model", sa.String(length=60), nullable=False),
        sa.Column("summary_md", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_ai_coach_reports_user_id", "ai_coach_reports", ["user_id"])
    op.create_index("ix_ai_coach_reports_user_created", "ai_coach_reports", ["user_id", "created_at"])

    op.create_table(
        "usage_events",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column("user_id", sa.Uuid(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("feature", sa.String(length=40), nullable=False),
        sa.Column("model", sa.String(length=60), nullable=False),
        sa.Column("input_tokens", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("output_tokens", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("cost_inr", sa.Numeric(precision=10, scale=4), nullable=False, server_default="0"),
        sa.Column("cached", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_usage_events_user_id", "usage_events", ["user_id"])
    op.create_index("ix_usage_events_user_created", "usage_events", ["user_id", "created_at"])

    op.create_table(
        "background_jobs",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column("user_id", sa.Uuid(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("job_type", sa.String(length=50), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="queued"),
        sa.Column("result_json", json_type, nullable=True),
        sa.Column("error_message", sa.String(length=300), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_background_jobs_user_id", "background_jobs", ["user_id"])
    op.create_index("ix_background_jobs_user_created", "background_jobs", ["user_id", "created_at"])

    op.create_table(
        "cache_entries",
        sa.Column("cache_key", sa.String(length=255), primary_key=True),
        sa.Column("value_text", sa.Text(), nullable=False),
        sa.Column("model", sa.String(length=60), nullable=False, server_default=""),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    op.create_index("ix_cache_entries_expires", "cache_entries", ["expires_at"])

    op.create_table(
        "rate_limit_windows",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True),
        sa.Column("bucket_key", sa.String(length=180), nullable=False),
        sa.Column("window_start_epoch", sa.Integer(), nullable=False),
        sa.Column("count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("bucket_key", "window_start_epoch", name="uq_rate_limit_bucket_window"),
    )
    op.create_index("ix_rate_limit_windows_expires", "rate_limit_windows", ["expires_at"])


def downgrade() -> None:
    op.drop_table("rate_limit_windows")
    op.drop_table("cache_entries")
    op.drop_table("background_jobs")
    op.drop_table("usage_events")
    op.drop_table("ai_coach_reports")
    op.drop_table("detox_laps")
    op.drop_table("detox_timers")
    op.drop_table("refresh_tokens")
    op.drop_table("users")
