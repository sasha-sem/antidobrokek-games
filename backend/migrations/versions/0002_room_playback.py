"""Add room playback options and track per-question reaction submissions."""

import sqlalchemy as sa
from alembic import op

revision = "0002_room_playback"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("rooms", sa.Column("reveal_seconds", sa.Integer(), nullable=True))
    op.add_column(
        "rooms", sa.Column("local_pack_required", sa.Boolean(), nullable=False, server_default="0")
    )
    op.add_column("question_runs", sa.Column("next_question_at", sa.DateTime(), nullable=True))
    op.create_table(
        "question_reactions",
        sa.Column(
            "question_run_id", sa.String(36),
            sa.ForeignKey("question_runs.id", ondelete="CASCADE"), primary_key=True,
        ),
        sa.Column(
            "player_id", sa.String(36),
            sa.ForeignKey("players.id", ondelete="CASCADE"), primary_key=True,
        ),
    )


def downgrade() -> None:
    op.drop_table("question_reactions")
    with op.batch_alter_table("question_runs") as runs:
        runs.drop_column("next_question_at")
    with op.batch_alter_table("rooms") as rooms:
        rooms.drop_column("local_pack_required")
        rooms.drop_column("reveal_seconds")
