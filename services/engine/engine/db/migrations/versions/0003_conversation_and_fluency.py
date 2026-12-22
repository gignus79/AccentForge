"""conversation state, turn analyses and fluency details

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-21 23:40:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import sqlmodel


# revision identifiers, used by Alembic.
revision: str = '0003'
down_revision: Union[str, Sequence[str], None] = '0002'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('attempts', sa.Column('fluency_json', sqlmodel.sql.sqltypes.AutoString(), nullable=True))
    op.add_column('sessions', sa.Column('title', sqlmodel.sql.sqltypes.AutoString(), nullable=True))
    op.add_column('sessions', sa.Column('history_summary', sqlmodel.sql.sqltypes.AutoString(), nullable=True))
    op.add_column('sessions', sa.Column('history_summary_upto', sa.Integer(), nullable=True))
    op.add_column('sessions', sa.Column('summary_json', sqlmodel.sql.sqltypes.AutoString(), nullable=True))
    op.create_table('turn_analyses',
    sa.Column('turn_id', sa.Integer(), nullable=False),
    sa.Column('model', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('analysis_json', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
    sa.Column('created_at', sqlmodel.sql.sqltypes.UTCDateTime(), nullable=False),
    sa.ForeignKeyConstraint(['turn_id'], ['conversation_turns.id'], ),
    sa.PrimaryKeyConstraint('turn_id')
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('turn_analyses')
    with op.batch_alter_table('sessions') as batch:
        batch.drop_column('summary_json')
        batch.drop_column('history_summary_upto')
        batch.drop_column('history_summary')
        batch.drop_column('title')
    with op.batch_alter_table('attempts') as batch:
        batch.drop_column('fluency_json')
