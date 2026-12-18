"""Store optional assisted-chat payload separately from the assistant reply.

Revision ID: 0067_chat_assistance
Revises: 0066_marketing_email_consent
"""

import sqlalchemy as sa

from alembic import op

revision = "0067_chat_assistance"
down_revision = "0066_marketing_email_consent"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("chat_history", sa.Column("assistance", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("chat_history", "assistance")
