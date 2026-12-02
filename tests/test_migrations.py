from pathlib import Path

from alembic.config import Config
from sqlalchemy import create_engine, inspect

from alembic import command


def test_alembic_upgrade_and_downgrade(tmp_path: Path) -> None:
    db_file = tmp_path / "migrations_test.db"
    db_url = f"sqlite:///{db_file}"

    cfg = Config("alembic.ini")
    cfg.set_main_option("sqlalchemy.url", db_url)

    command.upgrade(cfg, "head")
    engine = create_engine(db_url)
    tables_after_upgrade = inspect(engine).get_table_names()
    assert "items" in tables_after_upgrade

    indexes = {idx["name"] for idx in inspect(engine).get_indexes("items")}
    assert {"ix_items_device_id", "ix_items_item_type"}.issubset(indexes)

    command.downgrade(cfg, "base")
    tables_after_downgrade = inspect(engine).get_table_names()
    assert "items" not in tables_after_downgrade
